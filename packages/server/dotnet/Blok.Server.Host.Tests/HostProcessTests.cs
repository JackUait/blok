using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using Blok.Server.AspNetCore;
using Blok.Server.Host;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Xunit;

namespace Blok.Server.Host.Tests;

public sealed class HostProcessTests
{
  private const string ValidSecret = "a-secret-value-with-at-least-32-characters";

  private const string ValidDocEndpoint = "https://app.example.test/api/blok-docs";

  // Never created on disk: the refusal is lexical, so the paths only need
  // to be unique and stable across the two flags of one test case.
  private static readonly string CollabDataDirectory = Path.Combine(
      Path.GetTempPath(),
      $"blok-host-collab-{Guid.NewGuid():N}");

  [Fact]
  public async Task StartsWithDefaultsAndReportsTheDevelopmentVersion()
  {
    await using var host = await StartHostAsync(["--listen", HostProcess.AllocateListenAddress()]);

    using var health = await host.Client.GetAsync("/health");
    Assert.Equal(HttpStatusCode.OK, health.StatusCode);
    Assert.Equal("application/json", health.Content.Headers.ContentType?.ToString());
    Assert.Equal("{\"status\":\"ok\",\"version\":\"dev\"}\n", await health.Content.ReadAsStringAsync());

    using var unfurl = await host.Client.GetAsync("/unfurl");
    Assert.Equal(HttpStatusCode.BadRequest, unfurl.StatusCode);
    Assert.Equal("{\"success\":0}\n", await unfurl.Content.ReadAsStringAsync());

    using var upload = await host.Client.PostAsync("/upload", new StringContent(""));
    Assert.Equal(HttpStatusCode.BadRequest, upload.StatusCode);
    Assert.Equal("malformed upload\n", await upload.Content.ReadAsStringAsync());

    using var uploadByUrl = await host.Client.PostAsync(
        "/upload-by-url",
        new StringContent("", Encoding.UTF8, "application/json"));
    Assert.Equal(HttpStatusCode.BadRequest, uploadByUrl.StatusCode);
    Assert.Equal(
        "expected {\"url\": \"...\"}\n",
        await uploadByUrl.Content.ReadAsStringAsync());
  }

  // Kestrel takes a bare LF in a chunked trailer by default though every
  // other chunk line needs CRLF, so a front proxy that reads the trailer
  // otherwise can be desynced from the host. The host turns on
  // Microsoft.AspNetCore.Server.Kestrel.DisableHttp1LineFeedTerminators.
  [Theory]
  [InlineData("0\r\nX-T: 1\n\r\n")]
  [InlineData("0\r\n\n")]
  [InlineData("0\r\nX-T: 1\r\n\n")]
  public async Task RefusesABareLineFeedInAChunkedTrailer(string trailer)
  {
    await using var host = await StartHostAsync(["--listen", HostProcess.AllocateListenAddress()]);
    var authority = host.Client.BaseAddress!;
    using var connection = new TcpClient();
    await connection.ConnectAsync(IPAddress.Loopback, authority.Port);
    await using var stream = connection.GetStream();
    await stream.WriteAsync(Encoding.ASCII.GetBytes(
        "POST /delete HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\n" +
        "Transfer-Encoding: chunked\r\n\r\n" + trailer +
        "GET /health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n"));
    using var reader = new StreamReader(stream, Encoding.ASCII);
    var answer = await reader.ReadToEndAsync();

    Assert.StartsWith("HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n", answer, StringComparison.Ordinal);
    Assert.DoesNotContain("HTTP/1.1 200", answer, StringComparison.Ordinal);
  }

  [Fact]
  public async Task PublishedHostReportsTheSuppliedBuildVersion()
  {
    var outputDirectory = Path.Combine(
        Path.GetTempPath(),
        $"blok-host-publish-version-{Guid.NewGuid():N}");
    Directory.CreateDirectory(outputDirectory);

    try
    {
      var projectPath = Path.GetFullPath(Path.Combine(
          AppContext.BaseDirectory,
          "..",
          "..",
          "..",
          "..",
          "Blok.Server.Host",
          "Blok.Server.Host.csproj"));
      var startInfo = new ProcessStartInfo("dotnet")
      {
        RedirectStandardError = true,
        RedirectStandardOutput = true,
        UseShellExecute = false,
      };

      // Reused MSBuild workers keep the redirected pipes open.
      startInfo.Environment["MSBUILDDISABLENODEREUSE"] = "1";

      foreach (var argument in new[]
      {
        "publish",
        projectPath,
        "--configuration",
        "Release",
        "--output",
        outputDirectory,
        "-p:AssemblyName=blok-server",
        "-p:BlokServerVersion=1.2.3",
      })
      {
        startInfo.ArgumentList.Add(argument);
      }

      using var publish = Process.Start(startInfo) ??
          throw new InvalidOperationException("Could not start dotnet publish");
      var standardOutput = publish.StandardOutput.ReadToEndAsync();
      var standardError = publish.StandardError.ReadToEndAsync();
      using var deadline = new CancellationTokenSource(TimeSpan.FromMinutes(2));

      try
      {
        await publish.WaitForExitAsync(deadline.Token);
      }
      catch (OperationCanceledException)
      {
        publish.Kill(entireProcessTree: true);
        await publish.WaitForExitAsync();
        throw new TimeoutException("dotnet publish did not exit within 2 minutes");
      }

      Assert.True(
          publish.ExitCode == 0,
          $"dotnet publish exited with {publish.ExitCode}:{Environment.NewLine}" +
          $"{await standardOutput}{Environment.NewLine}{await standardError}");

      // AssemblyName is a global property. A library built under it writes
      // its obj/ref as blok-server.dll and deletes Blok.Server.dll, which a
      // build running beside this publish still compiles against (CS0006).
      Assert.DoesNotMatch(
          @"Blok\.Server(\.AspNetCore)? -> \S*blok-server\.dll",
          await standardOutput);
      Assert.False(
          File.Exists(Path.Combine(outputDirectory, "blok-server.xml")),
          "the publish built a library under the host's assembly name");
      Assert.True(File.Exists(Path.Combine(outputDirectory, "Blok.Server.dll")));
      await using var host = await StartHostAsync(
          ["--listen", HostProcess.AllocateListenAddress()],
          assemblyPath: Path.Combine(outputDirectory, "blok-server.dll"));
      using var health = await host.Client.GetAsync("/health");

      Assert.Equal(HttpStatusCode.OK, health.StatusCode);
      Assert.Equal(
          "{\"status\":\"ok\",\"version\":\"1.2.3\"}\n",
          await health.Content.ReadAsStringAsync());
    }
    finally
    {
      if (Directory.Exists(outputDirectory))
      {
        Directory.Delete(outputDirectory, recursive: true);
      }
    }
  }

  [Fact]
  public async Task AcceptsAnUploadBetweenKestrelsDefaultAndTheConfiguredDefaultCap()
  {
    const int fileSize = 30_100_000;
    var directory = Path.Combine(
        Path.GetTempPath(),
        $"blok-host-large-upload-{Guid.NewGuid():N}");

    try
    {
      await using var host = await StartHostAsync(
      [
        "--listen", HostProcess.AllocateListenAddress(),
        "--storage-dir", directory,
      ]);
      using var client = new HttpClient
      {
        BaseAddress = host.Client.BaseAddress,
        Timeout = TimeSpan.FromSeconds(30),
      };
      using var multipart = new MultipartFormDataContent(
          "blok-host-large-upload-boundary");
      using var file = new ByteArrayContent(new byte[fileSize]);
      file.Headers.ContentType = new("application/octet-stream");
      multipart.Add(file, "file", "large.bin");

      using var response = await client.PostAsync("/upload", multipart);

      Assert.Equal(HttpStatusCode.OK, response.StatusCode);
      using var payload = JsonDocument.Parse(
          await response.Content.ReadAsStringAsync());
      Assert.Equal(
          fileSize,
          payload.RootElement.GetProperty("size").GetInt64());
    }
    finally
    {
      if (Directory.Exists(directory))
      {
        Directory.Delete(directory, recursive: true);
      }
    }
  }

  [Fact]
  public async Task RemovesTheEndpointSpoolAfterASuccessfulUpload()
  {
    var root = Path.Combine(
        Path.GetTempPath(),
        $"blok-host-upload-cleanup-{Guid.NewGuid():N}");
    var temporaryDirectory = Path.Combine(root, "temp");
    var storageDirectory = Path.Combine(root, "storage");
    Directory.CreateDirectory(temporaryDirectory);

    try
    {
      await using var host = await StartHostAsync(
      [
        "--listen", HostProcess.AllocateListenAddress(),
        "--storage-dir", storageDirectory,
      ],
      new Dictionary<string, string?>
      {
        ["TMPDIR"] = temporaryDirectory,
      });
      using var multipart = new MultipartFormDataContent(
          "blok-host-spool-cleanup-boundary");
      using var file = new ByteArrayContent("uploaded bytes"u8.ToArray());
      multipart.Add(file, "file", "upload.bin");

      using var response = await host.Client.PostAsync("/upload", multipart);

      Assert.Equal(HttpStatusCode.OK, response.StatusCode);
      Assert.Empty(
          Directory.GetFiles(temporaryDirectory, ".blok-upload-*"));
    }
    finally
    {
      if (Directory.Exists(root))
      {
        Directory.Delete(root, recursive: true);
      }
    }
  }

  [Fact]
  public async Task RemovesTheEndpointSpoolAfterMalformedTrailingData()
  {
    const string boundary = "blok-host-malformed-cleanup-boundary";
    var root = Path.Combine(
        Path.GetTempPath(),
        $"blok-host-malformed-cleanup-{Guid.NewGuid():N}");
    var temporaryDirectory = Path.Combine(root, "temp");
    var storageDirectory = Path.Combine(root, "storage");
    Directory.CreateDirectory(temporaryDirectory);

    try
    {
      await using var host = await StartHostAsync(
      [
        "--listen", HostProcess.AllocateListenAddress(),
        "--storage-dir", storageDirectory,
      ],
      new Dictionary<string, string?>
      {
        ["TMPDIR"] = temporaryDirectory,
      });
      var body = Encoding.UTF8.GetBytes(
          $"--{boundary}\r\n" +
          "Content-Disposition: form-data; name=\"file\"; filename=\"first.txt\"\r\n" +
          "Content-Type: text/plain\r\n\r\n" +
          "valid file\r\n" +
          $"--{boundary}\r\n" +
          "Content-Disposition: form-data; name=\"note\"\r\n" +
          "Content-Transfer-Encoding: quoted-printable\r\n\r\n" +
          "=\r\n" +
          $"--{boundary}--\r\n");
      using var content = new ByteArrayContent(body);
      content.Headers.TryAddWithoutValidation(
          "Content-Type",
          $"multipart/form-data; boundary={boundary}");

      using var response = await host.Client.PostAsync("/upload", content);

      Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
      Assert.Equal(
          "malformed upload\n",
          await response.Content.ReadAsStringAsync());
      Assert.Empty(
          Directory.GetFiles(temporaryDirectory, ".blok-upload-*"));
    }
    finally
    {
      if (Directory.Exists(root))
      {
        Directory.Delete(root, recursive: true);
      }
    }
  }

  [Fact]
  public async Task RemovesTheEndpointSpoolAfterStorageFailure()
  {
    var root = Path.Combine(
        Path.GetTempPath(),
        $"blok-host-storage-failure-cleanup-{Guid.NewGuid():N}");
    var temporaryDirectory = Path.Combine(root, "temp");
    var storagePath = Path.Combine(root, "storage-file");
    Directory.CreateDirectory(temporaryDirectory);
    await File.WriteAllTextAsync(storagePath, "occupied");

    try
    {
      await using var host = await StartHostAsync(
      [
        "--listen", HostProcess.AllocateListenAddress(),
        "--storage-dir", storagePath,
      ],
      new Dictionary<string, string?>
      {
        ["TMPDIR"] = temporaryDirectory,
      });
      using var multipart = new MultipartFormDataContent(
          "blok-host-storage-failure-cleanup-boundary");
      using var file = new ByteArrayContent("uploaded bytes"u8.ToArray());
      multipart.Add(file, "file", "upload.bin");

      using var response = await host.Client.PostAsync("/upload", multipart);

      Assert.Equal(HttpStatusCode.BadGateway, response.StatusCode);
      Assert.Equal(
          "upload failed\n",
          await response.Content.ReadAsStringAsync());
      Assert.Empty(
          Directory.GetFiles(temporaryDirectory, ".blok-upload-*"));
    }
    finally
    {
      if (Directory.Exists(root))
      {
        Directory.Delete(root, recursive: true);
      }
    }
  }

  [Fact]
  public async Task CancelsBlockedStorageWorkAtTheHostDeadline()
  {
    using var upstream = new TcpListener(IPAddress.Loopback, 0);
    upstream.Start();
    var upstreamEndpoint = Assert.IsType<IPEndPoint>(upstream.LocalEndpoint);
    var listen = HostProcess.AllocateListenAddress();
    var options = new BlokServerOptions
    {
      ListenAddress = listen,
      S3AccessKey = "access-key",
      S3Addressing = "path",
      S3Bucket = "media",
      S3BucketUrl = "https://uploads.example/media",
      S3Endpoint = $"http://127.0.0.1:{upstreamEndpoint.Port}",
      S3Region = "eu-test-1",
      S3SecretKey = "secret-key",
    };
    await using var host = await StartDeadlineHostAsync(
        listen,
        options,
        TimeSpan.FromSeconds(2));
    using var client = new HttpClient
    {
      BaseAddress = new Uri($"http://{listen}"),
      Timeout = TimeSpan.FromSeconds(5),
    };
    using var multipart = new MultipartFormDataContent(
        "blok-host-storage-deadline-boundary");
    using var file = new ByteArrayContent("uploaded bytes"u8.ToArray());
    multipart.Add(file, "file", "slow.bin");
    var responseTask = client.PostAsync("/upload", multipart);
    using var acceptDeadline =
        new CancellationTokenSource(TimeSpan.FromSeconds(5));
    using var upstreamConnection = await upstream.AcceptTcpClientAsync(
        acceptDeadline.Token);
    await using var upstreamStream = upstreamConnection.GetStream();
    using var request = new MemoryStream();
    var buffer = new byte[4096];
    var expectedLength = -1L;
    var headerLength = -1;

    while (headerLength < 0 || request.Length < headerLength + expectedLength)
    {
      var received = await upstreamStream.ReadAsync(
          buffer,
          acceptDeadline.Token);
      Assert.NotEqual(0, received);
      request.Write(buffer, 0, received);
      var requestText = Encoding.ASCII.GetString(request.ToArray());
      var headerEnd = requestText.IndexOf("\r\n\r\n", StringComparison.Ordinal);

      if (headerEnd >= 0 && headerLength < 0)
      {
        headerLength = headerEnd + 4;
        var contentLengthHeader = requestText[..headerEnd]
            .Split("\r\n", StringSplitOptions.None)
            .Single(line => line.StartsWith(
                "Content-Length:",
                StringComparison.OrdinalIgnoreCase));
        expectedLength = long.Parse(
            contentLengthHeader["Content-Length:".Length..],
            System.Globalization.CultureInfo.InvariantCulture);
      }
    }

    using var response = await responseTask;
    Assert.Equal(HttpStatusCode.GatewayTimeout, response.StatusCode);

    var cancellationObserved = false;
    using var cancellationDeadline =
        new CancellationTokenSource(TimeSpan.FromSeconds(5));

    try
    {
      cancellationObserved = await upstreamStream.ReadAsync(
          buffer,
          cancellationDeadline.Token) == 0;
    }
    catch (IOException)
    {
      cancellationObserved = true;
    }

    Assert.True(
        cancellationObserved,
        "The timed-out request did not cancel the blocked blob-store request.");
  }

  [Fact]
  public async Task CancelsAStalledRequestBodyAtTheHostDeadline()
  {
    const string boundary = "blok-host-deadline-boundary";
    var listen = HostProcess.AllocateListenAddress();
    var port = int.Parse(
        listen[(listen.LastIndexOf(':') + 1)..],
        System.Globalization.CultureInfo.InvariantCulture);
    var directory = Path.Combine(
        Path.GetTempPath(),
        $"blok-host-deadline-{Guid.NewGuid():N}");

    try
    {
      var options = new BlokServerOptions
      {
        ListenAddress = listen,
        PublicUrl = $"http://{listen}/files",
        StorageDirectory = directory,
      };
      await using var host = await StartDeadlineHostAsync(
          listen,
          options,
          TimeSpan.FromMilliseconds(500));
      using var connection = new TcpClient();
      await connection.ConnectAsync(IPAddress.Loopback, port);
      await using var stream = connection.GetStream();
      var request = Encoding.ASCII.GetBytes(
          "POST /upload HTTP/1.1\r\n" +
          $"Host: 127.0.0.1:{port}\r\n" +
          $"Content-Type: multipart/form-data; boundary={boundary}\r\n" +
          "Content-Length: 100000\r\n" +
          "Connection: close\r\n\r\n" +
          $"--{boundary}\r\n" +
          "Content-Disposition: form-data; name=\"file\"; filename=\"slow.bin\"\r\n" +
          "Content-Type: application/octet-stream\r\n\r\n" +
          "partial");
      await stream.WriteAsync(request);
      var response = new byte[4096];
      using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));
      var received = await stream.ReadAsync(response, deadline.Token);

      Assert.Contains(
          "HTTP/1.1 504",
          Encoding.ASCII.GetString(response, 0, received),
          StringComparison.Ordinal);
    }
    finally
    {
      if (Directory.Exists(directory))
      {
        Directory.Delete(directory, recursive: true);
      }
    }
  }

  [Fact]
  public async Task RefusesAMalformedLocalPublicUrlBeforeBinding()
  {
    var listen = HostProcess.AllocateListenAddress();
    var port = int.Parse(
        listen[(listen.LastIndexOf(':') + 1)..],
        System.Globalization.CultureInfo.InvariantCulture);
    using var process = HostProcess.Start(
    [
      "--listen", listen,
      "--public-url", "https://uploads.example/%zz",
    ],
    environment: null);
    var exited = false;
    var listenerOpened = false;

    try
    {
      using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(2));

      try
      {
        await process.WaitForExitAsync(deadline.Token);
        exited = true;
      }
      catch (OperationCanceledException)
      {
        using var connectionDeadline =
            new CancellationTokenSource(TimeSpan.FromSeconds(1));
        using var client = new TcpClient();

        try
        {
          await client.ConnectAsync(
              IPAddress.Loopback,
              port,
              connectionDeadline.Token);
          listenerOpened = true;
        }
        catch (Exception error) when (
            error is OperationCanceledException or SocketException)
        {
        }
      }
    }
    finally
    {
      if (!process.HasExited)
      {
        process.Kill(entireProcessTree: true);
      }

      await process.WaitForExitAsync();
    }

    var standardError = await process.StandardError.ReadToEndAsync();
    Assert.True(exited, "Host did not refuse the malformed public URL.");
    Assert.False(listenerOpened, "Host opened a listener for the malformed public URL.");
    Assert.Equal(1, process.ExitCode);
    Assert.Contains("PublicUrl", standardError, StringComparison.Ordinal);
  }

  [Theory]
  [InlineData("*:4000")]
  [InlineData("+:4000")]
  public void UsesALoopbackPublicUrlForWildcardListeners(string listenAddress)
  {
    var parsed = HostArguments.Parse(
        ["--listen", listenAddress],
        _ => null);
    var options = Assert.IsType<BlokServerOptions>(parsed.Options);

    Assert.Equal("http://127.0.0.1:4000/files", options.PublicUrl);
  }

  [Theory]
  [InlineData("none", 0)]
  [InlineData("proxy", 0)]
  [InlineData("ticket", 60)]
  public void UsesTheAuthDefaultRateLimitWhenTheFlagIsOmitted(
      string auth,
      long expectedRateLimit)
  {
    var parsed = HostArguments.Parse(
        ["--auth", auth],
        _ => null);
    var options = Assert.IsType<BlokServerOptions>(parsed.Options);

    Assert.Equal(expectedRateLimit, options.RateLimitPerMinute);
  }

  [Fact]
  public void DescribesTheAutomaticRateLimitDefaults()
  {
    Assert.Contains(
        "ticket mode defaults to 60",
        HostArguments.Usage,
        StringComparison.Ordinal);
    Assert.Contains(
        "other modes default to 0",
        HostArguments.Usage,
        StringComparison.Ordinal);
    Assert.DoesNotContain(
        "default -1",
        HostArguments.Usage,
        StringComparison.Ordinal);
  }

  [Theory]
  [InlineData("-1")]
  [InlineData("-2")]
  [InlineData("-010")]
  [InlineData("-0x1")]
  public void RejectsEveryExplicitNegativeRateLimit(string value)
  {
    var parsed = HostArguments.Parse(
        ["--rate-limit", value],
        _ => null);
    var options = Assert.IsType<BlokServerOptions>(parsed.Options);

    var error = Assert.Throws<InvalidOperationException>(options.Validate);

    Assert.Contains("--rate-limit", error.Message, StringComparison.Ordinal);
  }

  public static TheoryData<string> BaseZeroIntegerSpellings =>
    new()
    {
      "16",
      "+16",
      "020",
      "0o20",
      "0x10",
      "0b10000",
      "1_6",
    };

  [Theory]
  [MemberData(nameof(BaseZeroIntegerSpellings))]
  public async Task AcceptsTheFrozenBaseZeroIntegerGrammar(string value)
  {
    await using var host = await StartHostAsync(
    [
      "--listen", HostProcess.AllocateListenAddress(),
      "--storage-dir", "",
      "--max-upload", value,
      "--rate-limit", value,
    ]);

    using var health = await host.Client.GetAsync("/health");
    Assert.Equal(HttpStatusCode.OK, health.StatusCode);
  }

  public static TheoryData<string, string> InvalidBaseZeroIntegers =>
    new()
    {
      { "--max-upload", "08" },
      { "--max-upload", "1__0" },
      { "--max-upload", "0x8000000000000000" },
      { "--rate-limit", "0x8000000000000000" },
    };

  [Theory]
  [MemberData(nameof(InvalidBaseZeroIntegers))]
  public async Task RefusesInvalidOrOverflowingBaseZeroIntegers(
      string flag,
      string value)
  {
    var result = await RunHostCommandAsync(
    [
      "--listen", "0.0.0.0:0",
      "--storage-dir", "",
      flag, value,
    ]);

    Assert.Equal(2, result.ExitCode);
    Assert.Contains(
        $"invalid value \"{value}\" for flag -{flag[2..]}",
        result.StandardError,
        StringComparison.Ordinal);
  }

  [Fact]
  public async Task KeepsParseAndValidationExitCodesDistinctForSignedValues()
  {
    var result = await RunHostCommandAsync(
    [
      "--listen", "127.0.0.1:0",
      "--storage-dir", "",
      "--max-upload", "-0x1",
    ]);

    Assert.Equal(1, result.ExitCode);
    Assert.Contains(
        "--max-upload must be a positive number of bytes (got -1)",
        result.StandardError,
        StringComparison.Ordinal);
  }

  [Fact]
  public async Task AcceptsASigned64BitRateLimit()
  {
    await using var host = await StartHostAsync(
    [
      "--listen", HostProcess.AllocateListenAddress(),
      "--storage-dir", "",
      "--rate-limit", "0x80000000",
    ]);

    using var health = await host.Client.GetAsync("/health");
    Assert.Equal(HttpStatusCode.OK, health.StatusCode);
  }

  [Fact]
  public async Task TreatsALeadingZeroMaximumAsOctal()
  {
    const int formerDefaultMaximum = 8 << 20;
    var directory = Path.Combine(
        Path.GetTempPath(),
        $"blok-host-octal-upload-{Guid.NewGuid():N}");

    try
    {
      await using var host = await StartHostAsync(
      [
        "--listen", HostProcess.AllocateListenAddress(),
        "--storage-dir", directory,
        "--max-upload", "040000000",
      ]);
      using var content =
          new ByteArrayContent(new byte[formerDefaultMaximum + 1]);
      using var request = new HttpRequestMessage(HttpMethod.Post, "/upload")
      {
        Content = content,
      };
      request.Headers.ExpectContinue = true;
      using var response = await host.Client.SendAsync(request);

      Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
    }
    finally
    {
      if (Directory.Exists(directory))
      {
        Directory.Delete(directory, recursive: true);
      }
    }
  }

  [Fact]
  public async Task AFailedRequestShowsTheHostsException()
  {
    await using var host = await StartHostAsync(
        ["--listen", HostProcess.AllocateListenAddress(), "--storage-dir", ""],
        new Dictionary<string, string?> { [HostRequestReport.ThrowPathVariable] = "/unfurl" });

    var failure = await Assert.ThrowsAsync<InvalidOperationException>(
        () => host.Client.GetAsync("/unfurl"));

    Assert.Contains("GET /unfurl threw", failure.Message, StringComparison.Ordinal);
    Assert.Contains("thrown for the test", failure.Message, StringComparison.Ordinal);
  }

  [Fact]
  public async Task TreatsALeadingZeroRateLimitAsOctal()
  {
    await using var host = await StartHostAsync(
    [
      "--listen", HostProcess.AllocateListenAddress(),
      "--storage-dir", "",
      "--rate-limit", "010",
    ]);

    for (var request = 1; request <= 8; request++)
    {
      using var accepted = await host.Client.GetAsync("/unfurl");
      Assert.Equal(HttpStatusCode.BadRequest, accepted.StatusCode);
    }

    using var rejected = await host.Client.GetAsync("/unfurl");
    Assert.Equal(HttpStatusCode.TooManyRequests, rejected.StatusCode);
  }

  [Fact]
  public async Task AcceptsEveryFlagAndLetsAnExplicitSecretOverrideTheEnvironment()
  {
    var listen = HostProcess.AllocateListenAddress();
    await using var host = await StartHostAsync(
    [
      "--listen", listen,
      "--auth", "ticket",
      "--secret", ValidSecret,
      "--allow-origin", "https://app.example.com, https://admin.example.com",
      "--storage-dir", "",
      "--public-url", "https://uploads.example.com/files",
      "--max-upload", "1024",
      "--rate-limit", "7",
      "--no-unfurl",
      "--s3-endpoint", "https://s3.example.com",
      "--s3-region", "eu-central-1",
      "--s3-bucket", "blok",
      "--s3-bucket-url", "https://uploads.example.com",
      "--s3-addressing", "path",
      "--collab",
      "--doc-endpoint", ValidDocEndpoint,
      "--doc-endpoint-auth", "Bearer app-token",
      "--collab-dir", CollabDataDirectory,
      "--collab-s3-prefix", "collab/",
    ],
    new Dictionary<string, string?>
    {
      ["BLOK_SECRET"] = "short",
      ["BLOK_S3_ACCESS_KEY"] = "access-key",
      ["BLOK_S3_SECRET_KEY"] = "secret-key",
    });

    using var health = await host.Client.GetAsync("/health");
    Assert.Equal(HttpStatusCode.OK, health.StatusCode);

    using var unfurl = await host.Client.GetAsync("/unfurl");
    Assert.Equal(HttpStatusCode.NotFound, unfurl.StatusCode);

    using var upload = await host.Client.PostAsync("/upload", new StringContent(""));
    Assert.Equal(HttpStatusCode.Forbidden, upload.StatusCode);
    Assert.Equal("origin not allowed\n", await upload.Content.ReadAsStringAsync());

    using var uploadByUrl = await host.Client.PostAsync("/upload-by-url", new StringContent(""));
    Assert.Equal(HttpStatusCode.NotFound, uploadByUrl.StatusCode);
  }

  [Fact]
  public async Task ReadsTheTicketSecretFromTheEnvironment()
  {
    await using var host = await StartHostAsync(
    [
      "--listen", HostProcess.AllocateListenAddress(),
      "--auth", "ticket",
      "--allow-origin", "https://app.example.com",
      "--storage-dir", "",
    ],
    new Dictionary<string, string?> { ["BLOK_SECRET"] = ValidSecret });

    using var health = await host.Client.GetAsync("/health");
    Assert.Equal(HttpStatusCode.OK, health.StatusCode);
  }

  [Fact]
  public async Task StartsOnABlankHostListenerInTicketMode()
  {
    var listen = $":{HostProcess.AllocatePort()}";
    await using var host = await StartHostAsync(
    [
      "--listen", listen,
      "--auth", "ticket",
      "--secret", ValidSecret,
      "--allow-origin", "https://app.example.com",
      "--storage-dir", "",
    ]);

    using var health = await host.Client.GetAsync("/health");
    Assert.Equal(HttpStatusCode.OK, health.StatusCode);
  }

  [Fact]
  public async Task KeepsPortZeroWhenBindingABlankHostListener()
  {
    using var process = HostProcess.Start(
    [
      "--listen", ":0",
      "--auth", "ticket",
      "--secret", ValidSecret,
      "--allow-origin", "https://app.example.com",
      "--storage-dir", "",
    ],
    environment: null);

    try
    {
      await HostProcess.WaitForStandardErrorAsync(process, "listening on :0", TimeSpan.FromSeconds(10));
      var exited = process.WaitForExitAsync();
      var remainedRunning = Task.Delay(500);

      Assert.Same(remainedRunning, await Task.WhenAny(exited, remainedRunning));
    }
    finally
    {
      if (!process.HasExited)
      {
        process.Kill(entireProcessTree: true);
      }

      await process.WaitForExitAsync();
    }
  }

  [Fact]
  public async Task WarnsWhenTheDocEndpointAuthComesFromTheFlag()
  {
    using var process = HostProcess.Start(
    [
      "--listen", HostProcess.AllocateListenAddress(),
      "--collab",
      "--doc-endpoint", ValidDocEndpoint,
      "--doc-endpoint-auth", "Bearer app-token",
      "--storage-dir", "",
    ],
    environment: null);

    try
    {
      await HostProcess.WaitForStandardErrorAsync(
          process,
          "warning: --doc-endpoint-auth puts the credential in this machine's process list",
          TimeSpan.FromSeconds(10));
    }
    finally
    {
      if (!process.HasExited)
      {
        process.Kill(entireProcessTree: true);
      }

      await process.WaitForExitAsync();
    }
  }

  [Fact]
  public async Task ReadsTheDocEndpointAuthFromTheEnvironmentWithoutWarning()
  {
    using var process = HostProcess.Start(
    [
      "--listen", HostProcess.AllocateListenAddress(),
      "--collab",
      "--doc-endpoint", ValidDocEndpoint,
      "--storage-dir", "",
    ],
    new Dictionary<string, string?>
    {
      ["BLOK_DOC_ENDPOINT_AUTH"] = "Bearer environment-token",
    });

    try
    {
      // Any auth warning is written strictly before "listening on", so the
      // collected prefix is a complete record — no timed absence wait.
      var lines = await HostProcess.WaitForStandardErrorAsync(
          process,
          "listening on",
          TimeSpan.FromSeconds(10));

      Assert.DoesNotContain(
          lines,
          line => line.Contains("--doc-endpoint-auth", StringComparison.Ordinal));
    }
    finally
    {
      if (!process.HasExited)
      {
        process.Kill(entireProcessTree: true);
      }

      await process.WaitForExitAsync();
    }
  }

  [Fact]
  public void ParsesTheDocEndpointAuthFromTheEnvironment()
  {
    var parsed = HostArguments.Parse(
        ["--collab", "--doc-endpoint", ValidDocEndpoint],
        name => name == "BLOK_DOC_ENDPOINT_AUTH" ? "Bearer environment-token" : null);

    Assert.NotNull(parsed.Options);
    Assert.True(parsed.Options.CollabEnabled);
    Assert.Equal(ValidDocEndpoint, parsed.Options.DocEndpoint);
    Assert.Equal("Bearer environment-token", parsed.Options.DocEndpointAuth);
    Assert.False(parsed.DocEndpointAuthFromFlag);
  }

  [Fact]
  public void LetsAnExplicitDocEndpointAuthFlagOverrideTheEnvironment()
  {
    var parsed = HostArguments.Parse(
        ["--collab", "--doc-endpoint", ValidDocEndpoint, "--doc-endpoint-auth", "Bearer flag-token"],
        name => name == "BLOK_DOC_ENDPOINT_AUTH" ? "Bearer environment-token" : null);

    Assert.NotNull(parsed.Options);
    Assert.Equal("Bearer flag-token", parsed.Options.DocEndpointAuth);
    Assert.True(parsed.DocEndpointAuthFromFlag);
  }

  [Fact]
  public void DefaultsCollabOffWithAWorkingSetDirectoryBesideTheUploads()
  {
    var parsed = HostArguments.Parse([], _ => null);

    Assert.NotNull(parsed.Options);
    Assert.False(parsed.Options.CollabEnabled);
    Assert.Equal("./blok-collab", parsed.Options.CollabDirectory);
    Assert.Equal("", parsed.Options.DocEndpoint);
    Assert.Equal("", parsed.Options.DocEndpointAuth);
    Assert.Equal("", parsed.Options.CollabS3Prefix);
  }

  [Fact]
  public void ParsesTheBooleanCollabFlagForms()
  {
    var enabled = HostArguments.Parse(["--collab"], _ => null);
    Assert.NotNull(enabled.Options);
    Assert.True(enabled.Options.CollabEnabled);

    var disabled = HostArguments.Parse(["--collab=false"], _ => null);
    Assert.NotNull(disabled.Options);
    Assert.False(disabled.Options.CollabEnabled);
  }

  [Fact]
  public void DefaultsTheCollabJournalOff()
  {
    var parsed = HostArguments.Parse(["--collab"], _ => null);

    Assert.NotNull(parsed.Options);
    Assert.False(parsed.Options.CollabJournal);
  }

  [Fact]
  public void ParsesTheBooleanCollabJournalFlagForms()
  {
    var enabled = HostArguments.Parse(["--collab-journal"], _ => null);
    Assert.NotNull(enabled.Options);
    Assert.True(enabled.Options.CollabJournal);

    var disabled = HostArguments.Parse(["--collab-journal=false"], _ => null);
    Assert.NotNull(disabled.Options);
    Assert.False(disabled.Options.CollabJournal);

    var invalid = HostArguments.Parse(["--collab-journal=maybe"], _ => null);
    Assert.Equal("invalid value \"maybe\" for flag -collab-journal: parse error", invalid.Error);
  }

  [Fact]
  public void ReadsTheCollabJournalFromTheEnvironmentUnlessTheFlagIsGiven()
  {
    static string? Journal(string name) => name == "BLOK_COLLAB_JOURNAL" ? "true" : null;

    var fromEnvironment = HostArguments.Parse(["--collab"], Journal);
    Assert.NotNull(fromEnvironment.Options);
    Assert.True(fromEnvironment.Options.CollabJournal);

    var flagWins = HostArguments.Parse(["--collab-journal=false"], Journal);
    Assert.NotNull(flagWins.Options);
    Assert.False(flagWins.Options.CollabJournal);

    // HostProcess.Start writes an unset variable as "", so empty means unset.
    var empty = HostArguments.Parse([], name => name == "BLOK_COLLAB_JOURNAL" ? "" : null);
    Assert.NotNull(empty.Options);
    Assert.False(empty.Options.CollabJournal);

    var invalid = HostArguments.Parse([], name => name == "BLOK_COLLAB_JOURNAL" ? "maybe" : null);
    Assert.Equal("invalid value \"maybe\" for BLOK_COLLAB_JOURNAL: parse error", invalid.Error);
  }

  [Fact]
  public void DescribesTheCollabJournalFlag()
  {
    Assert.Contains("--collab-journal", HostArguments.Usage, StringComparison.Ordinal);
    Assert.Contains("BLOK_COLLAB_JOURNAL", HostArguments.Usage, StringComparison.Ordinal);
  }

  [Fact]
  public void ParsesTheRichTextFieldsFlagAsAJsonObjectOfFieldLists()
  {
    var parsed = HostArguments.Parse(
        ["--rich-text-fields", """{ "callout": ["title", "caption"], "widget": [] }"""],
        _ => null);

    Assert.NotNull(parsed.Options);
    Assert.Equal(["callout", "widget"], parsed.Options.RichTextFields.Keys.Order(StringComparer.Ordinal));
    Assert.Equal(["title", "caption"], parsed.Options.RichTextFields["callout"]);
    Assert.Empty(parsed.Options.RichTextFields["widget"]);
  }

  [Fact]
  public void DefaultsTheRichTextFieldsToNone()
  {
    var parsed = HostArguments.Parse([], _ => null);

    Assert.NotNull(parsed.Options);
    Assert.Empty(parsed.Options.RichTextFields);
  }

  [Theory]
  [InlineData("not json")]
  [InlineData("""["callout"]""")]
  [InlineData("""{ "callout": "title" }""")]
  [InlineData("""{ "callout": [1] }""")]
  [InlineData("""{ "callout": [null] }""")]
  [InlineData("""{ "callout": null }""")]
  [InlineData("""{ "a": ["x"], "a": ["y"] }""")]
  public void RefusesRichTextFieldsThatAreNotAnObjectOfStringLists(string value)
  {
    var parsed = HostArguments.Parse(["--rich-text-fields", value], _ => null);

    Assert.Null(parsed.Options);
    Assert.Equal($"invalid value \"{value}\" for flag -rich-text-fields: parse error", parsed.Error);
  }

  [Fact]
  public void ReadsTheRichTextFieldsFromTheEnvironmentUnlessTheFlagIsGiven()
  {
    static string? Fields(string name) =>
        name == "BLOK_RICH_TEXT_FIELDS" ? """{ "callout": ["title"] }""" : null;

    var fromEnvironment = HostArguments.Parse([], Fields);
    Assert.NotNull(fromEnvironment.Options);
    Assert.Equal(["title"], fromEnvironment.Options.RichTextFields["callout"]);

    var flagWins = HostArguments.Parse(["--rich-text-fields", """{ "widget": ["text"] }"""], Fields);
    Assert.NotNull(flagWins.Options);
    Assert.Equal(["widget"], flagWins.Options.RichTextFields.Keys);

    // HostProcess.Start writes an unset variable as "", so empty means unset.
    var empty = HostArguments.Parse([], name => name == "BLOK_RICH_TEXT_FIELDS" ? "" : null);
    Assert.NotNull(empty.Options);
    Assert.Empty(empty.Options.RichTextFields);

    var invalid = HostArguments.Parse([], name => name == "BLOK_RICH_TEXT_FIELDS" ? "nope" : null);
    Assert.Equal("invalid value \"nope\" for BLOK_RICH_TEXT_FIELDS: parse error", invalid.Error);
  }

  /// <summary>Well-formed JSON with an unusable name is the options' own refusal (exit 1), as in-process.</summary>
  [Fact]
  public async Task RefusesToStartWithAnEmptyRichTextBlockType()
  {
    var result = await RunHostCommandAsync(
    [
      "--listen", HostProcess.AllocateListenAddress(),
      "--rich-text-fields", """{ "": ["text"] }""",
    ]);

    Assert.Equal(1, result.ExitCode);
    Assert.Contains("RichTextFields", result.StandardError, StringComparison.Ordinal);
  }

  [Fact]
  public void DescribesTheRichTextFieldsFlag()
  {
    Assert.Contains("--rich-text-fields", HostArguments.Usage, StringComparison.Ordinal);
    Assert.Contains("BLOK_RICH_TEXT_FIELDS", HostArguments.Usage, StringComparison.Ordinal);
  }

  [Fact]
  public async Task AnExplicitSecretWinsEvenWhenItIsInvalid()
  {
    var result = await RunHostCommandAsync(
    [
      "--listen", HostProcess.AllocateListenAddress(),
      "--auth", "ticket",
      "--secret", "short",
      "--allow-origin", "https://app.example.com",
    ],
    new Dictionary<string, string?> { ["BLOK_SECRET"] = ValidSecret });

    Assert.Equal(1, result.ExitCode);
    Assert.Contains("--secret must be at least 32 characters (got 5)", result.StandardError);
  }

  [Fact]
  public async Task ReportsListeningOnlyAfterBindingSucceeds()
  {
    using var occupied = new TcpListener(IPAddress.Loopback, 0);
    occupied.Start();
    var port = ((IPEndPoint)occupied.LocalEndpoint).Port;

    var result = await RunHostCommandAsync(
    [
      "--listen", $"127.0.0.1:{port}",
      "--storage-dir", "",
    ]);

    Assert.Equal(1, result.ExitCode);
    Assert.Contains("refused to start", result.StandardError);
    Assert.DoesNotContain("listening on", result.StandardError);
  }

  public static TheoryData<string[], int, string, Dictionary<string, string?>?> InvalidCommandCases =>
    new()
    {
      { ["--help"], 0, "Usage of blok-server:", null },
      { ["--not-a-real-flag"], 2, "flag provided but not defined: -not-a-real-flag", null },
      { ["--max-upload", "not-a-number"], 2, "invalid value \"not-a-number\" for flag -max-upload", null },
      { ["--auth", "unknown"], 1, "--auth must be none, proxy, or ticket (got \"unknown\")", null },
      { ["--listen", "0.0.0.0:4000"], 1, "--auth none", null },
      { ["--listen", $":{HostProcess.AllocatePort()}"], 1, "--auth none", null },
      { ["--listen", $":{HostProcess.AllocatePort()}", "--auth", "proxy"], 1, "--auth proxy", null },
      {
        ["--listen", "localhost"],
        1,
        "listen tcp: address localhost: missing port in address",
        null
      },
      {
        ["--listen", "localhost:65536"],
        1,
        "listen tcp: address 65536: invalid port",
        null
      },
      {
        ["--auth", "ticket", "--secret", "short", "--allow-origin", "https://app.example.com"],
        1,
        "--secret must be at least 32 characters (got 5)",
        null
      },
      {
        ["--auth", "ticket", "--secret", ValidSecret],
        1,
        "a public service needs --allow-origin",
        null
      },
      { ["--s3-bucket", "blok"], 1, "--s3-bucket needs --s3-endpoint", null },
      {
        [
          "--s3-bucket", "blok",
          "--s3-endpoint", "s3.example.test",
          "--s3-region", "eu-central-1",
          "--s3-bucket-url", "https://uploads.example.test",
        ],
        1,
        "--s3-endpoint must be a full HTTP(S) origin without credentials, a path, a query or a fragment",
        S3Credentials()
      },
      {
        [
          "--s3-bucket", "blok",
          "--s3-endpoint", "https://s3.example.test",
          "--s3-bucket-url", "https://uploads.example.test",
        ],
        1,
        "--s3-bucket needs --s3-region",
        S3Credentials()
      },
      {
        [
          "--s3-bucket", "blok",
          "--s3-endpoint", "https://s3.example.test",
          "--s3-region", "eu-central-1",
        ],
        1,
        "--s3-bucket needs --s3-bucket-url",
        S3Credentials()
      },
      {
        [
          "--s3-bucket", "blok",
          "--s3-endpoint", "https://s3.example.test",
          "--s3-region", "eu-central-1",
          "--s3-bucket-url", "https://uploads.example.test",
        ],
        1,
        "BLOK_S3_ACCESS_KEY and BLOK_S3_SECRET_KEY",
        null
      },
      {
        [
          "--s3-bucket", "blok",
          "--s3-endpoint", "https://s3.example.test",
          "--s3-region", "eu-central-1",
          "--s3-bucket-url", "https://uploads.example.test",
          "--s3-addressing", "dns",
        ],
        1,
        "--s3-addressing must be \"path\" or \"virtual\"",
        S3Credentials()
      },
      {
        ["--listen", "127.0.0.1:0", "--storage-dir", "", "--max-upload", "0"],
        1,
        "--max-upload must be a positive number of bytes (got 0): a zero cap refuses every upload",
        null
      },
      { ["--collab"], 1, "--collab needs --doc-endpoint", null },
      { ["--collab=maybe"], 2, "invalid value \"maybe\" for flag -collab: parse error", null },
      {
        ["--doc-endpoint", ValidDocEndpoint],
        1,
        "--doc-endpoint needs --collab",
        null
      },
      {
        ["--collab=false", "--doc-endpoint", ValidDocEndpoint],
        1,
        "--doc-endpoint needs --collab",
        null
      },
      {
        ["--collab", "--doc-endpoint", "app.example.test/api/blok-docs"],
        1,
        "--doc-endpoint must be a full HTTP(S) URL without credentials, a query or a fragment",
        null
      },
      {
        ["--collab", "--doc-endpoint", "https://user@app.example.test/api/blok-docs"],
        1,
        "--doc-endpoint must be a full HTTP(S) URL without credentials, a query or a fragment",
        null
      },
      {
        ["--collab", "--doc-endpoint", "http://app.example.test/api/blok-docs"],
        1,
        "--doc-endpoint must use HTTPS unless it targets loopback",
        null
      },
      { ["--collab-s3-prefix", "collab/"], 1, "--collab-s3-prefix needs --collab", null },
      { ["--collab-journal"], 1, "--collab-journal needs --collab", null },
      {
        [],
        1,
        "--collab-journal needs --collab",
        new Dictionary<string, string?> { ["BLOK_COLLAB_JOURNAL"] = "1" }
      },
      {
        [
          "--collab",
          "--doc-endpoint", ValidDocEndpoint,
          "--collab-s3-prefix", "collab/",
          "--collab-journal",
        ],
        1,
        "--collab-journal cannot be used with --collab-s3-prefix",
        null
      },
      {
        ["--collab", "--doc-endpoint", ValidDocEndpoint, "--collab-s3-prefix", "collab/"],
        1,
        "--collab-s3-prefix needs --s3-bucket",
        null
      },
      {
        [
          "--collab",
          "--doc-endpoint", ValidDocEndpoint,
          "--storage-dir", CollabDataDirectory,
          "--collab-dir", Path.Combine(CollabDataDirectory, "working-set"),
        ],
        1,
        "--collab-dir must not resolve inside --storage-dir",
        null
      },
      {
        // The default --collab-dir ./blok-collab resolves against the
        // process cwd, which StartProcess pins to the temp directory.
        ["--collab", "--doc-endpoint", ValidDocEndpoint, "--storage-dir", "."],
        1,
        "--collab-dir must not resolve inside --storage-dir",
        null
      },
    };

  [Theory]
  [MemberData(nameof(InvalidCommandCases))]
  public async Task ExitsWithTheContractCode(
      string[] args,
      int expectedExitCode,
      string expectedError,
      Dictionary<string, string?>? environment)
  {
    var result = await RunHostCommandAsync(args, environment);

    Assert.Equal(expectedExitCode, result.ExitCode);
    Assert.Contains(expectedError, result.StandardError);
  }

  private static Dictionary<string, string?> S3Credentials()
  {
    return new Dictionary<string, string?>
    {
      ["BLOK_S3_ACCESS_KEY"] = "access-key",
      ["BLOK_S3_SECRET_KEY"] = "secret-key",
    };
  }

  private static async Task<WebApplication> StartDeadlineHostAsync(
      string listenAddress,
      BlokServerOptions options,
      TimeSpan requestTimeout)
  {
    var builder = WebApplication.CreateBuilder(
        new WebApplicationOptions { Args = [] });
    builder.Logging.ClearProviders();
    builder.WebHost.UseUrls($"http://{listenAddress}");
    HostRequestTimeouts.Configure(
        builder,
        requestTimeout,
        HostRequestTimeouts.DefaultKeepAliveTimeout);
    builder.Services.AddBlokServer(options);
    var app = builder.Build();
    HostRequestTimeouts.Use(app);
    app.MapBlokServer();
    await app.StartAsync();

    return app;
  }

  private static async Task<RunningHost> StartHostAsync(
      string[] args,
      IReadOnlyDictionary<string, string?>? environment = null,
      string? assemblyPath = null)
  {
    var process = HostProcess.Start(args, environment, assemblyPath);
    var listen = HostProcess.RequiredListenAddress(args);
    var clientAddress = listen.StartsWith(':')
      ? $"127.0.0.1{listen}"
      : listen;
    var standardError = new StringBuilder();
    process.ErrorDataReceived += (_, line) => standardError.AppendLine(line.Data);
    process.BeginErrorReadLine();

    // Waiting for the exit also waits for the last line of stderr.
    async Task<string> EndHostAsync()
    {
      if (!process.HasExited)
      {
        process.Kill(entireProcessTree: true);
      }

      await process.WaitForExitAsync();
      return standardError.ToString();
    }

    var client = new HttpClient(new HostFailureHandler(EndHostAsync))
    {
      BaseAddress = new Uri($"http://{clientAddress}"),
      Timeout = TimeSpan.FromSeconds(1),
    };
    var deadline = DateTime.UtcNow + TimeSpan.FromSeconds(10);
    Exception? lastError = null;

    while (DateTime.UtcNow < deadline)
    {
      if (process.HasExited)
      {
        var exitCode = process.ExitCode;
        var output = await EndHostAsync();
        process.Dispose();
        client.Dispose();
        throw new InvalidOperationException(
            $"Host exited before becoming healthy with code {exitCode}: {output}");
      }

      try
      {
        using var response = await client.GetAsync("/health");

        if (response.StatusCode == HttpStatusCode.OK)
        {
          return new RunningHost(process, client);
        }
      }
      catch (HttpRequestException error)
      {
        lastError = error;
      }
      catch (TaskCanceledException error)
      {
        lastError = error;
      }

      await Task.Delay(50);
    }

    process.Kill(entireProcessTree: true);
    await process.WaitForExitAsync();
    process.Dispose();
    client.Dispose();
    throw new TimeoutException($"Host did not become healthy: {lastError?.Message}");
  }

  private static async Task<CommandResult> RunHostCommandAsync(
      string[] args,
      IReadOnlyDictionary<string, string?>? environment = null)
  {
    using var process = HostProcess.Start(args, environment);
    var standardError = process.StandardError.ReadToEndAsync();
    using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));

    try
    {
      await process.WaitForExitAsync(deadline.Token);
    }
    catch (OperationCanceledException)
    {
      process.Kill(entireProcessTree: true);
      await process.WaitForExitAsync();
      throw new TimeoutException("Host command did not exit within 5 seconds");
    }

    return new CommandResult(process.ExitCode, await standardError);
  }

  private sealed record CommandResult(
      int ExitCode,
      string StandardError);

  private sealed class RunningHost : IAsyncDisposable
  {
    public RunningHost(Process process, HttpClient client)
    {
      Process = process;
      Client = client;
    }

    public HttpClient Client { get; }

    private Process Process { get; }

    public async ValueTask DisposeAsync()
    {
      Client.Dispose();

      if (!Process.HasExited)
      {
        Process.Kill(entireProcessTree: true);
      }

      await Process.WaitForExitAsync();
      Process.Dispose();
    }
  }
}
