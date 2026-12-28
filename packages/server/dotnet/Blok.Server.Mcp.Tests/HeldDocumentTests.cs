using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Blok.Server.Collab;
using Blok.Server.Mcp.Core;
using Blok.Server.Mcp.Live;
using Blok.Server.Mcp.Outbound;
using Blok.Server.Mcp.Sources;
using Blok.Server.Runtime;
using Xunit;
using static Blok.Server.Mcp.Tests.StoredFaults;

namespace Blok.Server.Mcp.Tests;

/// <summary>A handle's document goes to an engine once; later calls name it.</summary>
public sealed class HeldDocumentTests : IClassFixture<BundleFixture>, IDisposable
{
  private const string TwoParagraphs = """{"blocks":[{"id":"a","type":"paragraph","data":{"text":"one"}},{"id":"b","type":"paragraph","data":{"text":"two"}}]}""";

  private readonly BundleFixture fixture;
  private readonly List<string> dirs = [];

  public HeldDocumentTests(BundleFixture fixture)
  {
    this.fixture = fixture;
  }

  public void Dispose()
  {
    dirs.ForEach(dir => Directory.Delete(dir, recursive: true));
  }

  private sealed class CountingRuntime(IBlokRuntime real) : IBlokRuntime
  {
    internal IBlokRuntime Real { get; set; } = real;

    internal List<string> Whole { get; } = [];

    internal List<string> Named { get; } = [];

    /// <summary>Calls that sent only what changed since a document an engine holds.</summary>
    internal List<string> Changed { get; } = [];

    /// <summary>Calls that carry the blocks of a document without naming it.</summary>
    internal List<string> Unnamed { get; } = [];

    /// <summary>Names every document so that no engine holds it.</summary>
    internal bool Forgets { get; init; }

    public ValueTask<string> InvokeAsync(string operation, string inputJson, TimeSpan? timeout = null, CancellationToken cancellationToken = default)
    {
      if (inputJson.Contains("\"documentKey\":", StringComparison.Ordinal))
      {
        var whole = inputJson.Contains("\"document\":{", StringComparison.Ordinal);

        (whole ? Whole : inputJson.Contains("\"documentChange\":{", StringComparison.Ordinal) ? Changed : Named).Add(operation);
        if (Forgets && !whole)
        {
          return ValueTask.FromResult("{\"documentNotKept\":true}");
        }
      }
      else if (operation != "mcpExecuteAnswer" && inputJson.Contains("\"blocks\":[{", StringComparison.Ordinal))
      {
        Unnamed.Add(operation);
      }

      return Real.InvokeAsync(operation, inputJson, timeout, cancellationToken);
    }
  }

  private async Task<(StoredSession Session, CountingRuntime Runtime, string File)> StoredAsync(bool forgets = false)
  {
    var dir = Directory.CreateTempSubdirectory("blok-mcp-held-").FullName;
    var file = Path.Combine(dir, "doc.json");

    dirs.Add(dir);
    await File.WriteAllTextAsync(file, TwoParagraphs);
    var runtime = new CountingRuntime(fixture.Host.Bundle.Runtime) { Forgets = forgets };
    var bundle = new McpBundle(runtime);

    return (await OpenAsync(bundle, new FilesSource(dir, bundle)), runtime, file);
  }

  private static JsonObject Insert(string id, string text) => Command("text.insert", new JsonObject { ["id"] = id, ["at"] = 0, ["text"] = text });

  /// <summary>Without what differs between two runs of one batch: its time, and the hashes over it.</summary>
  private static string Timeless(string text) => Regex.Replace(text, "\"([0-9]{4}-[0-9]{2}-[0-9]{2}T[^\"]+|h?[0-9a-f]{8,64})\"|\\b[0-9]{13}\\b", "\"-\"");

  private static JsonObject History(string name) => Command($"history.{name}", []);

  private static async Task<string> RunAsync(IHandleSession session, JsonObject command)
  {
    var outcome = await session.ExecuteAsync(Batch((JsonObject)command.DeepClone()), Caller, null, CancellationToken.None);

    return Answer(outcome)!.ToJsonString();
  }

  private static async Task<string> ReadAsync(IHandleSession session)
  {
    return (await session.ReadAsync(new JsonObject { ["detail"] = "full" }, CancellationToken.None)).ToJsonString();
  }

  [Fact]
  public async Task AHandleSendsItsDocumentToAnEngineOnce()
  {
    var (session, runtime, _) = await StoredAsync();
    var first = await ReadAsync(session);

    Assert.Equal(first, await ReadAsync(session));
    foreach (var step in new[] { Insert("a", "more "), Insert("b", "again "), History("undo") })
    {
      Assert.Contains("\"ok\":true", await RunAsync(session, step), StringComparison.Ordinal);
    }
    await ReadAsync(session);

    Assert.Equal(["mcpRead"], runtime.Whole);
    Assert.Equal(["mcpRead", "agentExecute", "agentExecute", "agentExecute", "mcpRead"], runtime.Named);
  }

  [Fact]
  public async Task AnOpenedDocumentIsReadBeforeTheFirstCall()
  {
    var (session, runtime, _) = await StoredAsync();

    session.Prepare(new ReadAhead(new ReadsAhead().Start("alice")!, CancellationToken.None));

    Assert.Contains("one", await ReadAsync(session), StringComparison.Ordinal);
    Assert.Contains("\"ok\":true", await RunAsync(session, Insert("a", "more ")), StringComparison.Ordinal);
    Assert.Equal(["agentKeepDocument"], runtime.Whole);
    Assert.Equal(["mcpRead", "agentExecute"], runtime.Named);
  }

  [Fact]
  public async Task AKeptHandleSavesAndUndoesAsOneThatSendsEverything()
  {
    var (kept, _, keptFile) = await StoredAsync();
    var (sent, _, sentFile) = await StoredAsync(forgets: true);
    var (undo, redo) = (History("undo"), History("redo"));

    foreach (var step in new[] { Insert("a", "more "), Insert("b", "again "), undo, undo, redo, Insert("b", "again "), undo, redo, Insert("gone", "x"), undo, undo })
    {
      var answer = await RunAsync(kept, step);

      Assert.Equal(McpJson.String(step["args"]?["id"]) != "gone", answer.Contains("\"ok\":true", StringComparison.Ordinal));
      Assert.Equal(Timeless(await RunAsync(sent, step)), Timeless(answer));
      Assert.Equal(Timeless(await File.ReadAllTextAsync(sentFile)), Timeless(await File.ReadAllTextAsync(keptFile)));
      Assert.Equal(Timeless(await ReadAsync(sent)), Timeless(await ReadAsync(kept)));
    }
  }

  [Fact]
  public async Task AnEngineThatLostTheDocumentGetsItAgain()
  {
    var (session, runtime, file) = await StoredAsync();

    await RunAsync(session, Insert("a", "more "));
    runtime.Real = BlokMcpHost.CreateRuntime(1).Bundle.Runtime;

    Assert.Contains("\"ok\":true", await RunAsync(session, History("undo")), StringComparison.Ordinal);
    Assert.DoesNotContain("more one", await File.ReadAllTextAsync(file), StringComparison.Ordinal);
  }

  [Fact]
  public async Task ARefusedSaveDropsTheKeptWork()
  {
    var (session, _, file) = await StoredAsync();

    await RunAsync(session, Insert("a", "more "));
    await File.WriteAllTextAsync(file, TwoParagraphs.Replace("two", "from outside", StringComparison.Ordinal));

    Assert.Contains("DOCUMENT_CHANGED", await RunAsync(session, Insert("b", "again ")), StringComparison.Ordinal);
    var view = await ReadAsync(session);

    Assert.Contains("from outside", view, StringComparison.Ordinal);
    Assert.DoesNotContain("more one", view, StringComparison.Ordinal);
  }

  [Fact]
  public async Task ALiveRoomSendsItsDocumentOnceAndThenOnlyWhatAPersonChanged()
  {
    var (room, _) = await LiveRoomTests.OpenAsync();
    var runtime = new CountingRuntime(fixture.Host.Bundle.Runtime);
    var session = new LiveSession(
        room, new McpBundle(runtime), new McpConfig { Sync = new McpSync("ws://127.0.0.1:1/sync", null) }.SurfaceFlags(), Caller, true, "", null,
        new LiveVersionHistory(new McpHttpCaller(), "ws://127.0.0.1:1/sync/doc", null, null), TimeSpan.FromMilliseconds(50));
    static JsonObject Paragraph(string text) =>
        new() { ["type"] = "paragraph", ["data"] = new JsonObject { ["text"] = new JsonArray(new JsonObject { ["text"] = text }) } };

    await room.Loop.RunAsync(() =>
    {
      session.Start();
      room.WriteLocal(new object(), _ => YDocConverter.ApplyOps(room.Doc, [new CollabEditOp.Insert("a", Paragraph("one"), null, null)]));
    });
    var first = await ReadAsync(session);

    Assert.Equal(first, await ReadAsync(session));
    Assert.Equal(["mcpRead"], runtime.Whole);
    Assert.Equal(["mcpRead"], runtime.Named);

    Assert.Contains("\"ok\":true", await RunAsync(session, Insert("a", "more ")), StringComparison.Ordinal);
    Assert.Contains("more one", await ReadAsync(session), StringComparison.Ordinal);
    // The engine kept what the write made, which is what the room holds.
    Assert.Equal(["mcpRead"], runtime.Whole);
    Assert.Equal(["mcpRead", "agentExecute", "mcpRead"], runtime.Named);

    // It also keeps what each undo and redo left.
    Assert.Contains("\"ok\":true", await RunAsync(session, History("undo")), StringComparison.Ordinal);
    Assert.DoesNotContain("more one", await ReadAsync(session), StringComparison.Ordinal);
    Assert.Contains("\"ok\":true", await RunAsync(session, History("redo")), StringComparison.Ordinal);
    Assert.Contains("more one", await ReadAsync(session), StringComparison.Ordinal);
    Assert.Equal(["mcpRead"], runtime.Whole);
    Assert.Empty(runtime.Unnamed);

    await room.Loop.RunAsync(() => room.WriteLocal(new object(), _ => YDocConverter.ApplyOps(room.Doc, [new CollabEditOp.Insert("p", Paragraph("from a person"), null, null)])));
    Assert.Contains("from a person", await ReadAsync(session), StringComparison.Ordinal);
    Assert.Equal(["mcpRead"], runtime.Whole);
    Assert.Equal(["mcpRead"], runtime.Changed);
    await room.CloseAsync();
  }
}
