using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net;
using System.Net.Sockets;

namespace Blok.Server.Host.Tests;

/// <summary>Starts the built host as a real child process and reads its stderr.</summary>
internal static class HostProcess
{
  private static readonly ConcurrentDictionary<int, bool> AllocatedPorts = new();

  internal static Process Start(
      string[] args,
      IReadOnlyDictionary<string, string?>? environment,
      string? assemblyPath = null)
  {
    var startInfo = new ProcessStartInfo("dotnet")
    {
      RedirectStandardError = true,
      UseShellExecute = false,
      WorkingDirectory = Path.GetTempPath(),
    };
    startInfo.ArgumentList.Add(
        assemblyPath ?? Path.Combine(AppContext.BaseDirectory, "Blok.Server.Host.dll"));

    foreach (var arg in args)
    {
      startInfo.ArgumentList.Add(arg);
    }

    startInfo.Environment["BLOK_SECRET"] = "";
    startInfo.Environment["BLOK_S3_ACCESS_KEY"] = "";
    startInfo.Environment["BLOK_S3_SECRET_KEY"] = "";
    startInfo.Environment["BLOK_DOC_ENDPOINT_AUTH"] = "";
    startInfo.Environment["BLOK_COLLAB_JOURNAL"] = "";
    startInfo.Environment["BLOK_RICH_TEXT_FIELDS"] = "";

    // Both load HostRequestReport into the host.
    var tests = typeof(HostRequestReport).Assembly;
    startInfo.Environment["DOTNET_STARTUP_HOOKS"] = tests.Location;
    startInfo.Environment["ASPNETCORE_HOSTINGSTARTUPASSEMBLIES"] = tests.GetName().Name;

    if (environment is not null)
    {
      foreach (var (key, value) in environment)
      {
        startInfo.Environment[key] = value ?? "";
      }
    }

    return Process.Start(startInfo) ?? throw new InvalidOperationException("Could not start the host process");
  }

  internal static async Task<IReadOnlyList<string>> WaitForStandardErrorAsync(
      Process process,
      string expected,
      TimeSpan timeout)
  {
    using var deadline = new CancellationTokenSource(timeout);
    var lines = new List<string>();

    while (true)
    {
      string? line;

      try
      {
        line = await process.StandardError.ReadLineAsync(deadline.Token);
      }
      catch (OperationCanceledException)
      {
        throw new TimeoutException(
            $"Host did not write {expected} within {timeout}: {string.Join(Environment.NewLine, lines)}");
      }

      if (line is null)
      {
        throw new InvalidOperationException(
            $"Host exited before writing {expected}: {string.Join(Environment.NewLine, lines)}");
      }

      lines.Add(line);

      if (line.Contains(expected, StringComparison.Ordinal))
      {
        return lines;
      }
    }
  }

  internal static string RequiredListenAddress(string[] args)
  {
    for (var index = 0; index < args.Length; index++)
    {
      if (args[index] == "--listen" && index + 1 < args.Length)
      {
        return args[index + 1];
      }

      const string prefix = "--listen=";

      if (args[index].StartsWith(prefix, StringComparison.Ordinal))
      {
        return args[index][prefix.Length..];
      }
    }

    throw new InvalidOperationException("Host process test needs an explicit --listen address");
  }

  internal static string AllocateListenAddress()
  {
    return $"127.0.0.1:{AllocatePort()}";
  }

  /// <summary>
  /// Finds a free port below the range for outgoing connections. A port from that
  /// range can be taken again before the host binds it.
  /// </summary>
  internal static int AllocatePort()
  {
    for (var attempt = 0; attempt < 100; attempt++)
    {
      var port = Random.Shared.Next(20000, 32000);

      if (AllocatedPorts.TryAdd(port, true) && IsFree(port))
      {
        return port;
      }
    }

    throw new InvalidOperationException("Could not find a free port for the host");
  }

  private static bool IsFree(int port)
  {
    using var listener = new TcpListener(IPAddress.Loopback, port);

    try
    {
      listener.Start();

      return true;
    }
    catch (SocketException)
    {
      return false;
    }
  }
}
