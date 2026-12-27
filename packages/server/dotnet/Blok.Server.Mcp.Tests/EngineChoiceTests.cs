using System.Globalization;
using System.Text.Json.Nodes;
using Blok.Server.Mcp.Core;
using Blok.Server.Runtime;
using Xunit;

namespace Blok.Server.Mcp.Tests;

/// <summary>A call goes to the engine that holds its document, so that not every engine needs a copy.</summary>
public sealed class EngineChoiceTests
{
  // Each engine answers with the inputs it has had.
  private const string Script = "const had = []; globalThis.blokServerInvoke = async (operation, input) => { had.push(input); return had.join(); };";

  private static async Task<string> Call(JintBlokRuntime runtime, string input, params string[] documents) =>
      await runtime.InvokeUntilAsync("op", input, null, null, documents, CancellationToken.None);

  [Fact]
  public async Task ACallGoesToTheEngineThatHoldsItsDocument()
  {
    var runtime = new JintBlokRuntime(Script, 3);

    // New documents go to the engine that rests longest, so each engine gets one.
    foreach (var name in new[] { "0", "1", "2" })
    {
      Assert.Equal(name, await Call(runtime, name, name));
    }
    Assert.Equal("0,10", await Call(runtime, "10", "0"));
    Assert.Equal("1,11", await Call(runtime, "11", "1", "1 after"));
    await Call(runtime, "12", "2");
    Assert.Equal("1,11,21", await Call(runtime, "21", "1 after"));
    // One without a document takes the engine used last, whose caches are warm.
    Assert.Equal("1,11,21,5", await Call(runtime, "5"));
  }

  [Fact]
  public void ACallDoesNotWaitForTheEngineThatHoldsItsDocument()
  {
    var engines = new IdleEngines<object>();
    var one = new object();
    var two = new object();
    var three = new object();

    engines.Put(one);
    engines.Put(two);

    Assert.Same(one, engines.Take(["d"]));
    Assert.Same(two, engines.Take(["d"]));
    Assert.Null(engines.Take(["d"]));
    engines.Put(three);
    engines.Put(two);
    engines.Put(one);

    // The document did not move to the engine that only helped out.
    Assert.Same(one, engines.Take(["d"]));
    // While that one is busy, the one that helped out has the document too.
    Assert.Same(two, engines.Take(["d"]));
  }

  [Fact]
  public void APoolForgetsOldDocumentsAndThoseOfAReplacedEngine()
  {
    var engines = new IdleEngines<object>();
    var engine = new object();

    for (var at = 0; at < 3 * IdleEngines<object>.DocumentsKnown; at++)
    {
      engines.Put(engine);
      engines.Take([at.ToString(CultureInfo.InvariantCulture)]);
    }

    Assert.Equal(IdleEngines<object>.DocumentsKnown, engines.Known);
    engines.Forget(engine);
    Assert.Equal(0, engines.Known);
  }

  /// <summary>More documents than one engine keeps, each called in turn: with two free engines none is sent a second time.</summary>
  [Fact]
  public async Task DocumentsCalledInTurnStayWithTheirEngines()
  {
    var runtime = new Watched(JintBlokRuntime.FromEmbeddedResource(poolSize: 2));
    var bundle = new McpBundle(runtime);
    var held = Enumerable.Range(0, 12).Select(at => HeldDocument.Of(Words($"words {at}"))).ToArray();

    for (var round = 0; round < 3; round++)
    {
      foreach (var document in held)
      {
        await bundle.Holding(document).CallAsync("mcpRead", Input(write: true));
      }
    }

    Assert.Equal(12, runtime.Whole);
  }

  /// <summary>An engine asked for a document that another one holds says so, and never answers with its own.</summary>
  [Fact]
  public async Task AWrongEngineNeverAnswersWithAnotherDocument()
  {
    var runtime = JintBlokRuntime.FromEmbeddedResource(poolSize: 2);
    var bundle = new McpBundle(runtime);
    (string Key, string Text)[] rooms = [("one", "of the first"), ("two", "of the second")];
    async Task<string> Ask(string key, string engineOf)
    {
      var input = Input(write: true);

      input["documentKey"] = key;

      return await runtime.InvokeUntilAsync("mcpRead", McpJson.Write(input), null, null, [engineOf], CancellationToken.None);
    }

    foreach (var (key, text) in rooms)
    {
      await bundle.Holding(HeldDocument.Known(key, Words(text), "{}")).CallAsync("mcpRead", Input(write: true));
    }

    Assert.Contains("of the first", await Ask("one", engineOf: "one"), StringComparison.Ordinal);
    Assert.Contains("of the second", await Ask("two", engineOf: "two"), StringComparison.Ordinal);
    Assert.Equal("{\"documentNotKept\":true}", await Ask("one", engineOf: "two"));
    Assert.Equal("{\"documentNotKept\":true}", await Ask("two", engineOf: "one"));
  }

  /// <summary>What a handle may do goes with each call: the engine that holds the document keeps nothing of it.</summary>
  [Fact]
  public async Task AnEngineKeepsNoPermission()
  {
    var bundle = new McpBundle(JintBlokRuntime.FromEmbeddedResource(poolSize: 2));
    var held = HeldDocument.Of(Words("kept"));
    async Task<string> Write(bool allowed)
    {
      var input = Input(allowed);

      input["nextDocumentKey"] = HeldDocument.NewKey();
      input["batch"] = JsonNode.Parse("""{"commands":[{"name":"text.insert","args":{"id":"p","at":0,"text":"new "}}]}""");

      return McpJson.Write(await bundle.Holding(held).CallAsync("agentExecute", input));
    }

    Assert.Contains("\"ok\":true", await Write(allowed: true), StringComparison.Ordinal);
    var refused = await Write(allowed: false);

    Assert.Contains("READ_ONLY", refused, StringComparison.Ordinal);
    Assert.DoesNotContain("\"ok\":true", refused, StringComparison.Ordinal);
  }

  private static string Words(string text) =>
      $$$"""{"blocks":[{"id":"p","type":"paragraph","data":{"text":[{"text":"{{{text}}}"}]}}]}""";

  private static JsonObject Input(bool write) => new()
  {
    ["mcp"] = new JsonObject { ["mode"] = "live", ["write"] = write },
    ["actor"] = new JsonObject { ["id"] = "agent:c", ["name"] = "c", ["kind"] = "agent" },
    ["revision"] = new JsonObject { ["now"] = "l1", ["afterWrite"] = "l2" },
    ["view"] = new JsonObject { ["detail"] = "full" },
  };

  private sealed class Watched(IBlokRuntime real) : IBlokRuntime
  {
    internal int Whole { get; private set; }

    public ValueTask<string> InvokeAsync(string operation, string inputJson, TimeSpan? timeout = null, CancellationToken cancellationToken = default) =>
        real.InvokeAsync(operation, inputJson, timeout, cancellationToken);

    public ValueTask<string> InvokeUntilAsync(
        string operation, string inputJson, TimeSpan? timeout, long? allocationBudgetBytes, IReadOnlyList<string> documents, CancellationToken gone, CancellationToken cancellationToken = default)
    {
      if (inputJson.Contains("\"document\":{", StringComparison.Ordinal))
      {
        Whole++;
      }

      return real.InvokeUntilAsync(operation, inputJson, timeout, allocationBudgetBytes, documents, gone, cancellationToken);
    }
  }
}
