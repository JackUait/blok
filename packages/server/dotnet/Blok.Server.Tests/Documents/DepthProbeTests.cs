using System.Text.Json;
using Blok.Server.Documents;
using Blok.Server.Runtime;
using Xunit;

namespace Blok.Server.Tests.Documents;

public sealed class DepthProbeTests
{
  private static string Outline(int levels, string kind = "list") => JsonSerializer.Serialize(new
  {
    blocks = Enumerable.Range(0, levels).Select(depth => new
    {
      id = $"n{depth}",
      parent = depth == 0 ? null : $"n{depth - 1}",
      type = kind,
      data = new { style = "unordered", text = $"level {depth}" },
    }),
  });

  private static async Task<string?> Failure(JintBlokRuntime runtime, string op, int levels, string kind = "list")
  {
    try
    {
      await runtime.InvokeAsync(op, Outline(levels, kind));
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

    lines.Add($"csharp cold first call, 4000 levels to HTML: {await Failure(runtime, "blocksToHtml", 4000) ?? "ok"}");
    foreach (var (op, kind) in new[] { ("blocksToHtml", "list"), ("blocksToHtml", "toggle"), ("blocksToMarkdown", "list") })
    {
      var (good, bad, why) = (20, 20000, "none up to 20000");

      while (bad - good > 10)
      {
        var middle = (good + bad) / 2;
        var failure = await Failure(runtime, op, middle, kind);

        (good, bad, why) = failure is null ? (middle, bad, why) : (good, middle, failure);
      }
      lines.Add($"csharp {op} {kind}: {good} levels, then {why}");
    }
    await File.AppendAllLinesAsync(Environment.GetEnvironmentVariable("PROBE_OUT")!, lines);
  }
}
