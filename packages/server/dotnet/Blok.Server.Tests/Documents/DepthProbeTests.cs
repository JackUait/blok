using System.Text.Json;
using Blok.Server.Documents;
using Blok.Server.Runtime;
using Xunit;

namespace Blok.Server.Tests.Documents;

public sealed class DepthProbeTests
{
  private static string Outline(int levels) => JsonSerializer.Serialize(new
  {
    blocks = Enumerable.Range(0, levels).Select(depth => new
    {
      id = $"n{depth}",
      parent = depth == 0 ? null : $"n{depth - 1}",
      type = "list",
      data = new { style = "unordered", text = $"level {depth}" },
    }),
  });

  private static async Task<string?> Failure(JintBlokRuntime runtime, string op, int levels)
  {
    try
    {
      await runtime.InvokeAsync(op, Outline(levels));
      return null;
    }
    catch (BlokDocumentConversionException exception)
    {
      return exception.InnerException?.Message.Split('\n')[0] ?? exception.Message;
    }
  }

  [Fact]
  public async Task Probe()
  {
    var lines = new List<string>();
    var runtime = JintBlokRuntime.FromEmbeddedResource(poolSize: 1, timeout: TimeSpan.FromMinutes(2));

    lines.Add($"csharp cold first call, 2300 levels to HTML: {await Failure(runtime, "blocksToHtml", 2300) ?? "ok"}");
    foreach (var op in new[] { "blocksToHtml", "blocksToMarkdown" })
    {
      var (good, bad, why) = (200, 9000, "none up to 9000");

      while (bad - good > 10)
      {
        var middle = (good + bad) / 2;
        var failure = await Failure(runtime, op, middle);

        (good, bad, why) = failure is null ? (middle, bad, why) : (good, middle, failure);
      }
      lines.Add($"csharp {op}: {good} levels, then {why}");
    }
    await File.AppendAllLinesAsync(Environment.GetEnvironmentVariable("PROBE_OUT")!, lines);
  }
}
