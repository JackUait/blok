using System.Diagnostics;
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
      await runtime.InvokeUntilAsync("op", input, null, null, documents, false, CancellationToken.None);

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

  private static EngineQueue<string> Queue(params string[] engines)
  {
    var queue = new EngineQueue<string> { Patience = TimeSpan.FromHours(1), CopyPatience = TimeSpan.FromHours(1) };

    foreach (var engine in engines)
    {
      queue.Put(engine);
    }

    return queue;
  }

  private static ValueTask<string?> Take(EngineQueue<string> queue, bool brings = false, long? since = null, CancellationToken cancellationToken = default) =>
      queue.TakeAsync(["d"], brings ? 10 : 0, since ?? Stopwatch.GetTimestamp(), cancellationToken);

  // Two free engines: "has" holds the document.
  private static EngineQueue<string> OneHolder()
  {
    var queue = Queue("has none", "has");

    queue.Keeps(["d"], "has");

    return queue;
  }

  [Fact]
  public async Task ACallWaitsForTheEngineThatHoldsItsDocument()
  {
    var queue = OneHolder();

    Assert.Equal("has", await Take(queue));

    var next = Take(queue).AsTask();

    Assert.Equal(1, queue.Waiting);
    queue.Put("has");
    Assert.Equal("has", await next);
  }

  [Fact]
  public async Task ACallDoesNotWaitLongForABusyEngine()
  {
    var queue = OneHolder();
    var hourAgo = Stopwatch.GetTimestamp() - (2 * 3600 * Stopwatch.Frequency);

    await Take(queue);
    // It has waited long enough already.
    Assert.Equal("has none", await Take(queue, since: hourAgo));
    queue.Put("has none");
    // It gives up while it waits.
    queue.Patience = TimeSpan.FromMilliseconds(20);
    Assert.Equal("has none", await Take(queue));
    queue.Put("has none");
    // The holder's own work is long by now, so a call that has just begun does not wait at all.
    queue.CopyPatience = TimeSpan.FromHours(1);
    Assert.True(Take(queue).AsTask().IsCompleted);
  }

  /// <summary>The holder stays busy for longer than a call waits: the free engine is asked once, not again and again.</summary>
  [Fact]
  public async Task ACallAsksAnEngineThatLacksTheDocumentOnce()
  {
    var queue = OneHolder();

    queue.Patience = TimeSpan.Zero;
    await Take(queue);
    Assert.Equal("has none", await Take(queue));
    queue.Put("has none");
    Assert.False(queue.Lacks(["d"], "has none", Stopwatch.GetTimestamp()));
  }

  /// <summary>Nothing holds the document any more, so the call goes on at once.</summary>
  [Fact]
  public async Task ACallDoesNotWaitForAnEngineThatIsGone()
  {
    var queue = OneHolder();

    await Take(queue);
    var next = Take(queue).AsTask();

    queue.Forget("has");
    queue.Put("new");
    Assert.Equal("has none", await next);
  }

  [Fact]
  public async Task ACallThatWaitsForAnEngineCanBeCancelled()
  {
    var queue = OneHolder();
    using var cancel = new CancellationTokenSource();

    await Take(queue);
    var next = Take(queue, cancellationToken: cancel.Token).AsTask();

    await cancel.CancelAsync();
    await Assert.ThrowsAnyAsync<OperationCanceledException>(() => next);
    Assert.Equal(0, queue.Waiting);
    queue.Put("has");
    Assert.Equal("has", await Take(queue));
  }

  /// <summary>A copy made later would end later: the call waits for the one that is on its way.</summary>
  [Fact]
  public async Task ACallWaitsForTheCopyOnItsWay()
  {
    var queue = Queue("one", "two");

    queue.Patience = TimeSpan.Zero;
    Assert.Equal("one", await Take(queue, brings: true));
    var next = Take(queue, brings: true).AsTask();

    Assert.Equal(1, queue.Waiting);
    queue.Put("one");
    Assert.Null(await next);
  }

  /// <summary>
  /// Its own copy would hold up the calls on other documents. "d after" is the state after a write to "d".
  /// </summary>
  [Theory]
  [InlineData("d", 20, true)]
  [InlineData("d after", 10, true)]
  [InlineData("d", 21, false)]
  public async Task ACallWaitsForTheCopyOfAnotherDocument(string name, int size, bool waits)
  {
    var queue = Queue("one");

    queue.Patience = TimeSpan.Zero;
    await Take(queue, brings: true);
    queue.Keeps(["d", "d after"], "one");
    queue.Put("one");
    Assert.Equal("one", await queue.TakeAsync(["other"], size, Stopwatch.GetTimestamp(), CancellationToken.None));
    queue.Put("two");
    var next = queue.TakeAsync([name], 0, Stopwatch.GetTimestamp(), CancellationToken.None).AsTask();

    Assert.Equal(waits ? 1 : 0, queue.Waiting);
    queue.Put("one");
    Assert.Equal(waits ? "one" : "two", await next);
  }

  [Fact]
  public async Task AnEngineWhoseCopyFailedDoesNotHoldTheDocument()
  {
    var queue = Queue("one", "two");

    await Take(queue, brings: true);
    queue.Failed("one");
    queue.Put("one");
    Assert.NotNull(await Take(queue, brings: true));
  }

  /// <summary>A command that is refused does nothing to the document its engine keeps.</summary>
  [Fact]
  public async Task AFailedCallLeavesTheDocumentWithItsEngine()
  {
    var queue = OneHolder();

    await Take(queue);
    queue.Failed("has");
    queue.Put("has");
    Assert.Equal("has", await Take(queue));
  }

  [Fact]
  public void APoolForgetsOldDocumentsAndThoseOfAReplacedEngine()
  {
    var queue = Queue("one");

    for (var at = 0; at < 3 * EngineQueue<string>.DocumentsKnown; at++)
    {
      queue.Keeps([at.ToString(CultureInfo.InvariantCulture)], "one");
    }

    Assert.Equal(EngineQueue<string>.DocumentsKnown, queue.Known);
    queue.Forget("one");
    Assert.Equal(0, queue.Known);
  }

  /// <summary>An engine dropped the document. If another one has it, that one is asked, and nothing is sent again.</summary>
  [Fact]
  public async Task AnEngineThatLacksADocumentIsNotItsHolder()
  {
    var queue = Queue("lacks", "has");

    queue.Keeps(["d"], "lacks");
    queue.Keeps(["d"], "has");

    Assert.True(queue.Lacks(["d"], "lacks", Stopwatch.GetTimestamp()));
    Assert.Equal("has", await Take(queue));
  }

  [Fact]
  public async Task ADocumentIsNotBroughtWhenAFreeEngineHasIt()
  {
    var queue = OneHolder();

    Assert.Null(await Take(queue, brings: true));
    // The engine is busy: the other one gets a copy.
    await Take(queue);
    Assert.Equal("has none", await Take(queue, brings: true));
  }

  /// <summary>
  /// Asking an engine for a document it lacks is no work. If it counted as the one used last, every
  /// document would be brought to its neighbor.
  /// </summary>
  [Fact]
  public async Task AnEngineThatLacksADocumentStillRestsLongest()
  {
    var queue = Queue("longest", "other");

    Assert.Equal("longest", await Take(queue));
    queue.Put("longest");
    Assert.False(queue.Lacks(["d"], "longest", Stopwatch.GetTimestamp()));
    Assert.Equal("longest", await Take(queue, brings: true));
  }

  /// <summary>A large document takes long to write out, so that waits until an engine needs it.</summary>
  [Fact]
  public async Task ABroughtDocumentIsWrittenForTheEngineThatGetsIt()
  {
    IBlokRuntime runtime = new JintBlokRuntime(Script, 2);
    var written = 0;
    async Task<string> Bring(string name, Func<string> write) =>
        await runtime.BringUntilAsync("op", 1, write, null, null, [name], CancellationToken.None);
    string Write()
    {
      written++;

      return "d";
    }

    Assert.Equal("d", await Bring("d", Write));
    Assert.Equal(1, written);
    Assert.Equal(JintBlokRuntime.DocumentKept, await Bring("d", Write));
    Assert.Equal(1, written);
    // An engine whose text failed goes back, and does not hold the document.
    await Assert.ThrowsAsync<InvalidOperationException>(() => Bring("e", () => throw new InvalidOperationException("no text")));
    Assert.EndsWith("e", await Bring("e", () => "e"), StringComparison.Ordinal);
  }

  /// <summary>Two calls at once on an unchanged document: the second engine gets it once at most, and no engine gets one it has.</summary>
  [Fact]
  public async Task CallsAtOnceDoNotSendADocumentAgainAndAgain()
  {
    // The first engine is free again before a large document is written out.
    var runtime = new Watched(JintBlokRuntime.FromEmbeddedResource(poolSize: 2)) { WritesOut = TimeSpan.FromMilliseconds(20) };
    var bundle = new McpBundle(runtime);
    var blocks = Enumerable.Range(0, 1000).Select(at => $$$"""{"id":"p{{{at}}}","type":"paragraph","data":{"text":[{"text":"words"}]}}""");
    var held = HeldDocument.Of($$"""{"blocks":[{{string.Join(',', blocks)}}]}""");
    Task Read() => Task.Run(() => bundle.Holding(held).CallAsync("mcpRead", Input(write: true)));

    await Read();
    for (var round = 0; round < 40; round++)
    {
      await Task.WhenAll(Read(), Read());
    }

    Assert.InRange(runtime.Whole, 1, 2);
  }

  /// <summary>
  /// Eight calls at once on a document no engine has: those that waited for an engine find it there, and
  /// each engine reads it once at most.
  /// </summary>
  [Fact]
  public async Task CallsThatWaitedDoNotBringTheDocumentAgain()
  {
    var runtime = new Watched(JintBlokRuntime.FromEmbeddedResource(poolSize: 2));
    var bundle = new McpBundle(runtime);
    var held = HeldDocument.Of(Words("for eight"));

    var answers = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => Task.Run(() => bundle.Holding(held).CallAsync("mcpRead", Input(write: true)))));

    Assert.All(answers, answer => Assert.Contains("for eight", McpJson.Write(answer), StringComparison.Ordinal));
    Assert.InRange(runtime.Whole, 1, 2);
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

      return await runtime.InvokeUntilAsync("mcpRead", McpJson.Write(input), null, null, [engineOf], false, CancellationToken.None);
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
    private int whole;

    internal int Whole => whole;

    /// <summary>How long a whole document takes to write out.</summary>
    internal TimeSpan WritesOut { get; set; }

    public ValueTask<string> InvokeAsync(string operation, string inputJson, TimeSpan? timeout = null, CancellationToken cancellationToken = default) =>
        real.InvokeAsync(operation, inputJson, timeout, cancellationToken);

    public ValueTask<string> InvokeUntilAsync(
        string operation, string inputJson, TimeSpan? timeout, long? allocationBudgetBytes, IReadOnlyList<string> documents, bool brings, CancellationToken gone, CancellationToken cancellationToken = default) =>
        real.InvokeUntilAsync(operation, inputJson, timeout, allocationBudgetBytes, documents, brings, gone, cancellationToken);

    public ValueTask<string> BringUntilAsync(
        string operation, int length, Func<string> write, TimeSpan? timeout, long? allocationBudgetBytes, IReadOnlyList<string> documents, CancellationToken gone, CancellationToken cancellationToken = default)
    {
      string Counted()
      {
        Interlocked.Increment(ref whole);
        Thread.Sleep(WritesOut);

        return write();
      }

      return real.BringUntilAsync(operation, length, Counted, timeout, allocationBudgetBytes, documents, gone, cancellationToken);
    }
  }
}
