using Blok.Server.Runtime;
using Xunit;

namespace Blok.Server.Mcp.Tests;

/// <summary>
/// How Jint runs an await inside a declaration list, the shape esbuild makes when it
/// joins declarations. Before Jint 4.18 a plain declarator before the await ran AGAIN when
/// the await resumed, and wiped what the await wrote into it (723a7c36). These pin the
/// spec behaviour, so a Jint that brings the re-run back fails here.
/// </summary>
public sealed class JintDeclarationAwaitTests
{
  private static async Task<string> RunAsync(string body)
  {
    var script = "globalThis.blokServerInvoke = async (operation, input) => {" +
        "let calls = 0; const count = () => ++calls; const tick = (value) => Promise.resolve(value);" +
        body + "};";
    var runtime = new JintBlokRuntime(script, 1);

    return await runtime.InvokeAsync("probe", "{}");
  }

  [Fact]
  public async Task RunsAnEarlierPlainDeclaratorOnceWhenALaterAwaitResumes()
  {
    var answer = await RunAsync("const first = count(), second = await tick(2); return JSON.stringify({ first, second, calls });");

    Assert.Equal("""{"first":1,"second":2,"calls":1}""", answer);
  }

  [Fact]
  public async Task KeepsWhatTheAwaitWroteIntoAnEarlierDeclarator()
  {
    var answer = await RunAsync("const seen = new Set(), done = await tick(seen.add(1)); return JSON.stringify({ size: seen.size });");

    Assert.Equal("""{"size":1}""", answer);
  }

  [Fact]
  public async Task KeepsADeclaratorApartByAStatementBetween()
  {
    var answer = await RunAsync("const first = count(); void 0; const second = await tick(2); return JSON.stringify({ first, calls });");

    Assert.Equal("""{"first":1,"calls":1}""", answer);
  }

  [Fact]
  public async Task DoesNotRunAnEarlierAwaitingDeclaratorAgain()
  {
    var answer = await RunAsync("const version = String(7), listed = (await tick(count()))[0], read = await tick(count()); return JSON.stringify({ version, read, calls });");

    Assert.Equal("""{"version":"7","read":2,"calls":2}""", answer);
  }
}
