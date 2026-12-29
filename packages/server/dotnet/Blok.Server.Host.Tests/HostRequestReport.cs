using Blok.Server.Host.Tests;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;

[assembly: HostingStartup(typeof(HostRequestReport))]

/// <summary>
/// Loads this assembly into the host child process, where no deps file lists it.
/// The runtime needs this exact name, outside any namespace.
/// </summary>
internal static class StartupHook
{
  public static void Initialize()
  {
  }
}

namespace Blok.Server.Host.Tests
{
  /// <summary>
  /// Runs inside the host child process. The host has no logger, so without this
  /// the exception behind a 500 is lost.
  /// </summary>
  internal sealed class HostRequestReport : IHostingStartup, IStartupFilter
  {
    internal const string ThrowPathVariable = "BLOK_TEST_THROW_PATH";

    public void Configure(IWebHostBuilder builder) =>
      builder.ConfigureServices(services => services.AddSingleton<IStartupFilter>(this));

    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
    {
      var throwPath = Environment.GetEnvironmentVariable(ThrowPathVariable);

      app.Use(async (HttpContext context, RequestDelegate rest) =>
      {
        try
        {
          if (!string.IsNullOrEmpty(throwPath) && context.Request.Path == throwPath)
          {
            throw new InvalidOperationException("thrown for the test");
          }

          await rest(context);
        }
        catch (Exception error) when (Report(context, error))
        {
          throw;
        }
      });
      next(app);
    };

    /// <summary>Never catches, so the host answers as it would without this.</summary>
    private static bool Report(HttpContext context, Exception error)
    {
      if (!context.RequestAborted.IsCancellationRequested)
      {
        Console.Error.WriteLine($"{context.Request.Method} {context.Request.Path} threw {error}");
      }

      return false;
    }
  }

  /// <summary>Turns a 500 that no endpoint wrote into an exception with the host's stderr.</summary>
  internal sealed class HostFailureHandler(Func<Task<string>> endHost)
    : DelegatingHandler(new SocketsHttpHandler())
  {
    protected override async Task<HttpResponseMessage> SendAsync(
        HttpRequestMessage request,
        CancellationToken cancellationToken)
    {
      var response = await base.SendAsync(request, cancellationToken);

      // The host's own 500 answers have a body.
      if (response.StatusCode != System.Net.HttpStatusCode.InternalServerError
          || response.Content.Headers.ContentLength != 0)
      {
        return response;
      }

      response.Dispose();
      throw new InvalidOperationException(
          $"The host failed on {request.Method} {request.RequestUri}: {await endHost()}");
    }
  }
}
