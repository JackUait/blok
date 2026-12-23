using System.Text.Json.Nodes;
using Blok.Server.Agent;
using Blok.Server.Collab;
using Blok.Server.Runtime;
using Blok.Server.Tests.Collab;
using Xunit;

namespace Blok.Server.Tests.Agent;

public sealed class BlokAgentPageCreateTests
{
  private const string Empty = """{"blocks":[]}""";
  private const string WithPage = """{"blocks":[{"id":"pg","type":"page","data":{"pageId":"kept"}}]}""";
  private const string InsertPage = """{"commands":[{"name":"block.insert","args":{"type":"page","id":"np","position":"end"}}]}""";
  private const string DeletePage = """{"commands":[{"name":"block.delete","args":{"id":"pg"}}]}""";
  private const string RoomId = "page-room";
  private static readonly BlokAgentActor Actor = new("agent-cs", "Server agent", "human-1");
  private static readonly Lazy<IBlokRuntime> Runtime = new(() => JintBlokRuntime.FromEmbeddedResource(1, null, null));

  [Fact]
  public async Task InsertsAPageBlockPointingAtThePageTheHostCreatedForTheActor()
  {
    var pages = new Creator();
    var executor = new BlokAgentExecutor(Runtime.Value);

    var execution = await executor.ExecuteAsync(Empty, InsertPage, Actor, Options(pages));

    Assert.True(Ok(execution), execution.ResultJson);
    Assert.Equal(["host-1"], pages.Created);
    Assert.Equal([Actor], pages.Actors);
    Assert.Equal("host-1", PageIdOf(execution.DocumentJson!, "np"));
  }

  [Fact]
  public async Task AStoredBatchAsksTheCreatorWithARequestThatNamesNoParentAndSuggestsAnId()
  {
    var pages = new RequestCreator();
    var executor = new BlokAgentExecutor(Runtime.Value);

    var execution = await executor.ExecuteAsync(Empty, InsertPage, Actor, Options(pages));

    Assert.True(Ok(execution), execution.ResultJson);
    var request = Assert.Single(pages.Requests);
    Assert.Equal(Actor, request.Actor);
    Assert.Null(request.ParentDocumentId);
    Assert.Null(request.Principal);
    Assert.Matches("^[A-Za-z0-9_-]{10}$", request.SuggestedPageId);
    Assert.Equal("made-1", PageIdOf(execution.DocumentJson!, "np"));
  }

  [Fact]
  public async Task EachPageGetsItsOwnSuggestedId()
  {
    var pages = new RequestCreator();
    var executor = new BlokAgentExecutor(Runtime.Value);
    const string Two = """{"commands":[{"name":"block.insert","args":{"type":"page","id":"a"}},{"name":"block.insert","args":{"type":"page","id":"b"}}]}""";

    var execution = await executor.ExecuteAsync(Empty, Two, Actor, Options(pages));

    Assert.True(Ok(execution), execution.ResultJson);
    Assert.Equal(2, pages.Requests.Select(request => request.SuggestedPageId).Distinct().Count());
  }

  [Fact]
  public async Task ACreatorWithOnlyTheActorOverloadIsStillAskedThroughTheRequest()
  {
    IBlokPageCreator pages = new Creator();

    var pageId = await pages.CreateAsync(new BlokPageCreateRequest(Actor) { ParentDocumentId = "parent", Principal = "alice", SuggestedPageId = "suggested1" });

    Assert.Equal("host-1", pageId);
    Assert.Equal([Actor], ((Creator)pages).Actors);
  }

  [Fact]
  public async Task InARoomTheCreatorIsToldTheRoomAsTheParent()
  {
    var endpoint = new FakeDocEndpoint();
    endpoint.HoldsDocument(RoomId, JsonNode.Parse(Empty)!.AsObject());
    var time = new ManualTimeProvider();
    var converter = new CollabDocConverter(time, RichTextRuntime.Reader);
    var rooms = new CollabRoomManager(new FakeWorkingSetStore(), endpoint, converter, new CollabRoomOptions(), time, _ => { }, new FakeCollabOperationStore());
    var executor = new BlokAgentExecutor(Runtime.Value, rooms, converter);
    var pages = new RequestCreator();

    var inserted = await executor.ExecuteInRoomAsync(RoomId, InsertPage, Actor, Options(pages));

    Assert.True(Ok(inserted), inserted.ResultJson);
    var request = Assert.Single(pages.Requests);
    Assert.Equal(RoomId, request.ParentDocumentId);
    Assert.Equal(Actor, request.Actor);
    Assert.Equal("made-1", PageIdOf((await rooms.StateAsync(RoomId)).Json, "np"));
  }

  [Fact]
  public async Task ThePageIdTheAgentWritesNeverWinsOverTheHostsPage()
  {
    var pages = new Creator();
    var executor = new BlokAgentExecutor(Runtime.Value);
    const string Forged = """{"commands":[{"name":"block.insert","args":{"type":"page","id":"np","data":{"pageId":"someone-elses"}}}]}""";

    var execution = await executor.ExecuteAsync(Empty, Forged, Actor, Options(pages));

    Assert.True(Ok(execution), execution.ResultJson);
    Assert.Equal("host-1", PageIdOf(execution.DocumentJson!, "np"));
  }

  [Fact]
  public async Task TheContractListsPageAsInsertableOnlyWhenThePageTargetCreatesPages()
  {
    var executor = new BlokAgentExecutor(Runtime.Value);

    Assert.True(PageEntry(await executor.GetContractAsync(Options(new Creator())))["insertable"]!.GetValue<bool>());
    var plain = PageEntry(await executor.GetContractAsync(new BlokAgentOptions { PageTitles = true, PageTarget = new ResolveOnly() }));
    Assert.False(plain["insertable"]!.GetValue<bool>());
    Assert.Equal("host", plain["insertUnavailableReason"]!.GetValue<string>());
    Assert.True(PageEntry(await executor.OpenSession(Actor, Options(new Creator())).GetContractAsync())["insertable"]!.GetValue<bool>());
  }

  [Fact]
  public async Task WithoutACreatorAPageInsertIsUnavailableBecauseOfTheHost()
  {
    var executor = new BlokAgentExecutor(Runtime.Value);

    var execution = await executor.ExecuteAsync(Empty, InsertPage, Actor, new BlokAgentOptions { PageTitles = true, PageTarget = new ResolveOnly() });

    var error = Error(execution);
    Assert.Equal("COMMAND_UNAVAILABLE", error["code"]!.GetValue<string>());
    Assert.Equal("host", error["details"]!["reason"]!.GetValue<string>());
    Assert.Null(execution.DocumentJson);
  }

  [Fact]
  public async Task ARefusedBatchCreatesNoPage()
  {
    var pages = new Creator();
    var executor = new BlokAgentExecutor(Runtime.Value);
    const string Refused = """{"commands":[{"name":"block.insert","args":{"type":"page","id":"np"}},{"name":"block.delete","args":{"id":"missing"}}]}""";

    var execution = await executor.ExecuteAsync(Empty, Refused, Actor, Options(pages));

    Assert.Equal("BLOCK_NOT_FOUND", Error(execution)["code"]!.GetValue<string>());
    Assert.Empty(pages.Created);
  }

  [Fact]
  public async Task AHostThatRefusesTheActorFailsForbiddenAndListsThePagesAlreadyMade()
  {
    var pages = new Creator(refuseAfter: 1);
    var executor = new BlokAgentExecutor(Runtime.Value);
    const string Two = """{"commands":[{"name":"block.insert","args":{"type":"page","id":"a"}},{"name":"block.insert","args":{"type":"page","id":"b"}}]}""";

    var execution = await executor.ExecuteAsync(Empty, Two, Actor, Options(pages));

    var error = Error(execution);
    Assert.Equal("ORPHANED_SIDE_EFFECT", error["code"]!.GetValue<string>());
    Assert.Equal("FORBIDDEN", error["details"]!["cause"]!["code"]!.GetValue<string>());
    Assert.Contains("host-1", error["details"]!["orphaned"]!.ToJsonString(), StringComparison.Ordinal);
    Assert.Null(execution.DocumentJson);

    var alone = await executor.ExecuteAsync(Empty, InsertPage, Actor, Options(new Creator(refuseAfter: 0)));
    Assert.Equal("FORBIDDEN", Error(alone)["code"]!.GetValue<string>());
  }

  [Fact]
  public async Task DeletingAPageBlockRemovesOnlyTheLinkAndNeverAsksTheHost()
  {
    var pages = new Creator();
    var executor = new BlokAgentExecutor(Runtime.Value);

    var execution = await executor.ExecuteAsync(WithPage, DeletePage, Actor, Options(pages));

    Assert.True(Ok(execution), execution.ResultJson);
    Assert.Empty(JsonNode.Parse(execution.DocumentJson!)!["blocks"]!.AsArray());
    Assert.Empty(pages.Created);
    Assert.Empty(pages.Resolved);
  }

  [Fact]
  public async Task ASessionUndoesAPageInsertAndRedoesItWithoutCreatingAgain()
  {
    var pages = new Creator();
    var session = new BlokAgentExecutor(Runtime.Value).OpenSession(Actor, Options(pages));
    var inserted = await session.ExecuteAsync(Empty, InsertPage);
    var undone = await session.ExecuteAsync(inserted.DocumentJson!, """{"commands":[{"name":"history.undo","args":{}}]}""");
    var redone = await session.ExecuteAsync(undone.DocumentJson!, """{"commands":[{"name":"history.redo","args":{}}]}""");

    Assert.True(Ok(redone), redone.ResultJson);
    Assert.Empty(JsonNode.Parse(undone.DocumentJson!)!["blocks"]!.AsArray());
    Assert.Equal("host-1", PageIdOf(redone.DocumentJson!, "np"));
    Assert.Equal(["host-1"], pages.Created);
  }

  [Fact]
  public async Task RefusesToDeleteALockedDatabase()
  {
    var executor = new BlokAgentExecutor(Runtime.Value);
    const string Locked = """
        {"blocks":[{"id":"D","type":"database","data":{"schema":[{"id":"dt","name":"Name","type":"title","position":"a0","databaseLocked":true}],"views":[{"id":"v","name":"Table","type":"table","position":"a0"}],"activeViewId":"v"}}]}
        """;

    var execution = await executor.ExecuteAsync(Locked, """{"commands":[{"name":"block.delete","args":{"id":"D"}}]}""", Actor, Options(new Creator()));

    Assert.Equal("PRECONDITION_FAILED", Error(execution)["code"]!.GetValue<string>());
    Assert.Null(execution.DocumentJson);
  }

  [Fact]
  public async Task InARoomTheInsertedPagePointsAtTheHostsPageAndUndoRedoNeverCreateAgain()
  {
    var endpoint = new FakeDocEndpoint();
    endpoint.HoldsDocument(RoomId, JsonNode.Parse(Empty)!.AsObject());
    var time = new ManualTimeProvider();
    var converter = new CollabDocConverter(time, RichTextRuntime.Reader);
    var rooms = new CollabRoomManager(new FakeWorkingSetStore(), endpoint, converter, new CollabRoomOptions(), time, _ => { }, new FakeCollabOperationStore());
    var executor = new BlokAgentExecutor(Runtime.Value, rooms, converter);
    var pages = new Creator();

    var inserted = await executor.ExecuteInRoomAsync(RoomId, InsertPage, Actor, Options(pages));
    Assert.True(Ok(inserted), inserted.ResultJson);
    Assert.Equal("host-1", PageIdOf((await rooms.StateAsync(RoomId)).Json, "np"));

    var undone = await executor.ExecuteInRoomAsync(RoomId, """{"commands":[{"name":"history.undo","args":{}}]}""", Actor, Options(pages));
    Assert.True(Ok(undone), undone.ResultJson);
    Assert.Empty(JsonNode.Parse((await rooms.StateAsync(RoomId)).Json)!["blocks"]!.AsArray());
    var redone = await executor.ExecuteInRoomAsync(RoomId, """{"commands":[{"name":"history.redo","args":{}}]}""", Actor, Options(pages));
    Assert.True(Ok(redone), redone.ResultJson);
    Assert.Equal("host-1", PageIdOf((await rooms.StateAsync(RoomId)).Json, "np"));
    Assert.Equal(["host-1"], pages.Created);

    var deleted = await executor.ExecuteInRoomAsync(RoomId, """{"commands":[{"name":"block.delete","args":{"id":"np"}}]}""", Actor, Options(pages));
    Assert.True(Ok(deleted), deleted.ResultJson);
    Assert.Equal(["host-1"], pages.Created);
    Assert.Empty(pages.Resolved);
  }

  [Fact]
  public async Task InARoomAStaleRevisionCreatesNoPage()
  {
    var endpoint = new FakeDocEndpoint();
    endpoint.HoldsDocument(RoomId, JsonNode.Parse(Empty)!.AsObject());
    var time = new ManualTimeProvider();
    var converter = new CollabDocConverter(time, RichTextRuntime.Reader);
    var rooms = new CollabRoomManager(new FakeWorkingSetStore(), endpoint, converter, new CollabRoomOptions(), time, _ => { }, new FakeCollabOperationStore());
    var executor = new BlokAgentExecutor(Runtime.Value, rooms, converter);
    var pages = new Creator();
    var first = await executor.ExecuteInRoomAsync(RoomId, """{"commands":[{"name":"block.insert","args":{"type":"paragraph","id":"p1","position":"end"}}]}""", Actor, Options(pages));
    var old = JsonNode.Parse(first.ResultJson)!["revision"]!.GetValue<string>();
    await executor.ExecuteInRoomAsync(RoomId, """{"commands":[{"name":"block.insert","args":{"type":"paragraph","id":"p2","position":"end"}}]}""", Actor, Options(pages));

    var stale = await executor.ExecuteInRoomAsync(
        RoomId, $$$"""{"expectRevision":"{{{old}}}","commands":[{"name":"block.insert","args":{"type":"page","id":"np","position":"end"}}]}""", Actor, Options(pages));

    Assert.Equal("STALE", Error(stale)["code"]!.GetValue<string>());
    Assert.Empty(pages.Created);
  }

  [Fact]
  public async Task PageRenameAsksTheHostForTheTargetAsThisActor()
  {
    var pages = new Creator();
    var executor = new BlokAgentExecutor(Runtime.Value);

    var execution = await executor.ExecuteAsync(
        WithPage, """{"commands":[{"name":"page.rename","args":{"id":"pg","title":"Roadmap"}}]}""", Actor, Options(pages));

    Assert.False(Ok(execution), execution.ResultJson);
    Assert.Equal(["kept"], pages.Resolved);
    Assert.Equal([Actor], pages.Actors);
  }

  private const string TwoPages = """{"commands":[{"name":"block.insert","args":{"type":"page","id":"a"}},{"name":"block.insert","args":{"type":"page","id":"b"}}]}""";

  public static TheoryData<string> Failures => new() { "cancel", "error" };

  [Fact]
  public async Task AHostErrorPartwayListsThePagesAlreadyMade()
  {
    var pages = new Creator(throwAfter: 1);
    var executor = new BlokAgentExecutor(Runtime.Value);

    var execution = await executor.ExecuteAsync(Empty, TwoPages, Actor, Options(pages));

    AssertOrphaned(execution, "APPLY_FAILED");
  }

  [Theory]
  [MemberData(nameof(Failures))]
  public async Task AStoredRunThatStopsAfterTheHostMadePagesListsThem(string failure)
  {
    var pages = new Creator();
    var executor = new BlokAgentExecutor(new FailingExecute(Runtime.Value, failure));

    var execution = await executor.ExecuteAsync(Empty, InsertPage, Actor, Options(pages));

    Assert.Equal(["host-1"], pages.Created);
    AssertOrphaned(execution, failure == "cancel" ? "CANCELLED" : "APPLY_FAILED");
  }

  [Theory]
  [MemberData(nameof(Failures))]
  public async Task ARoomRunThatStopsAfterTheHostMadePagesListsThem(string failure)
  {
    var endpoint = new FakeDocEndpoint();
    endpoint.HoldsDocument(RoomId, JsonNode.Parse(Empty)!.AsObject());
    var time = new ManualTimeProvider();
    var converter = new CollabDocConverter(time, RichTextRuntime.Reader);
    var rooms = new CollabRoomManager(new FakeWorkingSetStore(), endpoint, converter, new CollabRoomOptions(), time, _ => { }, new FakeCollabOperationStore());
    var executor = new BlokAgentExecutor(new FailingExecute(Runtime.Value, failure), rooms, converter);
    var pages = new Creator();

    var execution = await executor.ExecuteInRoomAsync(RoomId, InsertPage, Actor, Options(pages));

    Assert.Equal(["host-1"], pages.Created);
    AssertOrphaned(execution, failure == "cancel" ? "CANCELLED" : "APPLY_FAILED");
    Assert.Empty(JsonNode.Parse((await rooms.StateAsync(RoomId)).Json)!["blocks"]!.AsArray());
  }

  // R11/T10: the room read that decides whether the made pages are orphans ignores the
  // caller's cancel, so a cancelled call still lists them. The Go executor has the same test.
  [Fact]
  public async Task TheOrphanCheckReadsTheRoomAfterTheCallerCancels()
  {
    var endpoint = new FakeDocEndpoint();
    endpoint.HoldsDocument(RoomId, JsonNode.Parse(Empty)!.AsObject());
    var time = new ManualTimeProvider();
    var converter = new CollabDocConverter(time, RichTextRuntime.Reader);
    var rooms = new CollabRoomManager(new FakeWorkingSetStore(), endpoint, converter, new CollabRoomOptions(), time, _ => { }, new FakeCollabOperationStore());
    using var caller = new CancellationTokenSource();
    var executor = new BlokAgentExecutor(new CancelOnExecute(Runtime.Value, caller), rooms, converter);
    var pages = new Creator();

    var execution = await executor.ExecuteInRoomAsync(RoomId, InsertPage, Actor, Options(pages), caller.Token);

    Assert.True(caller.IsCancellationRequested);
    Assert.Equal(["host-1"], pages.Created);
    AssertOrphaned(execution, "CANCELLED");
  }

  /// <summary>Lets the page count run, then cancels the caller's token when the batch runs.</summary>
  private sealed class CancelOnExecute(IBlokRuntime inner, CancellationTokenSource caller) : IBlokRuntime
  {
    public ValueTask<string> InvokeAsync(string operation, string inputJson, TimeSpan? timeout = null, CancellationToken cancellationToken = default)
    {
      if (operation != "agentExecute")
      {
        return inner.InvokeAsync(operation, inputJson, timeout, cancellationToken);
      }

      caller.Cancel();
      throw new OperationCanceledException(caller.Token);
    }
  }

  [Theory]
  [InlineData(true)]
  [InlineData(false)]
  public async Task APageTheRoomLinksIsNeverReportedOrphanedWhenTheEditThrowsAfterWriting(bool journal)
  {
    var endpoint = new FakeDocEndpoint();
    endpoint.HoldsDocument(RoomId, JsonNode.Parse(Empty)!.AsObject());
    var time = new ManualTimeProvider();
    var inner = new CollabDocConverter(time, RichTextRuntime.Reader);
    var converter = new ThrowsAfterApply(inner);
    // Without a journal the room keeps a write that threw: it is in the doc and sent to peers.
    var rooms = new CollabRoomManager(new FakeWorkingSetStore(), endpoint, converter, new CollabRoomOptions(), time, _ => { },
        journal ? new FakeCollabOperationStore() : null);
    var executor = new BlokAgentExecutor(Runtime.Value, rooms, inner);
    var pages = new Creator();
    string? result = null;

    try
    {
      result = (await executor.ExecuteInRoomAsync(RoomId, InsertPage, Actor, Options(pages))).ResultJson;
    }
    catch (InvalidOperationException)
    {
      // Passing the error on is fine; calling a linked page an orphan is not.
    }

    var state = await rooms.StateAsync(RoomId);
    var linked = state.Status == CollabStateStatus.Ready
        && System.Text.Encoding.UTF8.GetString(state.Json).Contains("host-1", StringComparison.Ordinal);
    var orphaned = result is not null && JsonNode.Parse(result)!["error"]?["details"]?["orphaned"]?.ToJsonString().Contains("host-1", StringComparison.Ordinal) == true;

    Assert.Equal(["host-1"], pages.Created);
    Assert.False(linked && orphaned, $"The room links host-1, yet the result lists it orphaned: {result}");
    Assert.True(linked || result is null || orphaned, $"The room does not link host-1, so the result must list it: {result}");
  }

  [Fact]
  public async Task AThrowAfterTheRoomCommitNeverReportsTheLinkedPageOrphaned()
  {
    var endpoint = new FakeDocEndpoint();
    endpoint.HoldsDocument(RoomId, JsonNode.Parse(Empty)!.AsObject());
    var time = new ManualTimeProvider();
    var inner = new CollabDocConverter(time, RichTextRuntime.Reader);
    var rooms = new CollabRoomManager(new FakeWorkingSetStore(), endpoint, inner, new CollabRoomOptions(), time, _ => { }, new FakeCollabOperationStore());
    var executor = new BlokAgentExecutor(Runtime.Value, rooms, new ThrowsOnSecondExport(inner));
    var pages = new Creator();
    string? result = null;

    try
    {
      result = (await executor.ExecuteInRoomAsync(RoomId, InsertPage, Actor, Options(pages))).ResultJson;
    }
    catch (InvalidOperationException)
    {
      // Passing the error on is fine.
    }

    Assert.Equal("host-1", PageIdOf((await rooms.StateAsync(RoomId)).Json, "np"));
    Assert.DoesNotContain("orphaned", result ?? string.Empty, StringComparison.Ordinal);
  }

  /// <summary>The executor exports before the edit and again after the room commits; the second one fails.</summary>
  private sealed class ThrowsOnSecondExport(ICollabDocConverter inner) : ICollabDocConverter
  {
    private int exports;

    public ValueTask SeedAsync(Blok.Server.Yjs.YDoc doc, JsonNode outputData, CancellationToken cancellationToken = default) => inner.SeedAsync(doc, outputData, cancellationToken);

    public ValueTask<JsonNode> ExportAsync(Blok.Server.Yjs.YDoc doc, CancellationToken cancellationToken = default) =>
        ++exports == 2 ? throw new InvalidOperationException("Post-processing failed.") : inner.ExportAsync(doc, cancellationToken);

    public ValueTask ApplyOpsAsync(Blok.Server.Yjs.YDoc doc, IReadOnlyList<CollabEditOp> ops, CancellationToken cancellationToken = default) => inner.ApplyOpsAsync(doc, ops, cancellationToken);

    public ValueTask<int> MigrateRichTextAsync(Blok.Server.Yjs.YDoc doc, CancellationToken cancellationToken = default) => inner.MigrateRichTextAsync(doc, cancellationToken);
  }

  /// <summary>Writes the ops into the doc, then fails, as an error after the room changed would.</summary>
  private sealed class ThrowsAfterApply(ICollabDocConverter inner) : ICollabDocConverter
  {
    public ValueTask SeedAsync(Blok.Server.Yjs.YDoc doc, JsonNode outputData, CancellationToken cancellationToken = default) => inner.SeedAsync(doc, outputData, cancellationToken);

    public ValueTask<JsonNode> ExportAsync(Blok.Server.Yjs.YDoc doc, CancellationToken cancellationToken = default) => inner.ExportAsync(doc, cancellationToken);

    public async ValueTask ApplyOpsAsync(Blok.Server.Yjs.YDoc doc, IReadOnlyList<CollabEditOp> ops, CancellationToken cancellationToken = default)
    {
      await inner.ApplyOpsAsync(doc, ops, cancellationToken);
      throw new InvalidOperationException("The disk filled after the write.");
    }

    public ValueTask<int> MigrateRichTextAsync(Blok.Server.Yjs.YDoc doc, CancellationToken cancellationToken = default) => inner.MigrateRichTextAsync(doc, cancellationToken);

    public IReadOnlyList<JsonObject> ExportBlocks(
        Blok.Server.Yjs.YDoc doc, ISet<string> warned, YDocConverter.ExportCache cache, out IReadOnlyList<RichTextHtmlSlot> slots) =>
        inner.ExportBlocks(doc, warned, cache, out slots);

    public ValueTask ResolveAsync(IReadOnlyList<RichTextHtmlSlot> slots, CancellationToken cancellationToken = default) => inner.ResolveAsync(slots, cancellationToken);
  }

  private static void AssertOrphaned(BlokAgentExecution execution, string cause)
  {
    var error = Error(execution);
    Assert.Equal("ORPHANED_SIDE_EFFECT", error["code"]!.GetValue<string>());
    Assert.Equal(cause, error["details"]!["cause"]!["code"]!.GetValue<string>());
    Assert.Contains("host-1", error["details"]!["orphaned"]!.ToJsonString(), StringComparison.Ordinal);
    Assert.Null(execution.DocumentJson);
  }

  /// <summary>Lets the page count run, then fails the batch run itself.</summary>
  private sealed class FailingExecute(IBlokRuntime inner, string failure) : IBlokRuntime
  {
    public ValueTask<string> InvokeAsync(string operation, string inputJson, TimeSpan? timeout = null, CancellationToken cancellationToken = default) =>
        operation != "agentExecute" ? inner.InvokeAsync(operation, inputJson, timeout, cancellationToken)
        : failure == "cancel" ? throw new OperationCanceledException()
        : throw new InvalidOperationException("The engine broke.");
  }

  private static BlokAgentOptions Options(IBlokPageTarget pages) => new() { PageTitles = true, PageTarget = pages };

  private static bool Ok(BlokAgentExecution execution) => JsonNode.Parse(execution.ResultJson)!["ok"]!.GetValue<bool>();

  private static JsonObject Error(BlokAgentExecution execution) => JsonNode.Parse(execution.ResultJson)!["error"]!.AsObject();

  private static string? PageIdOf(string documentJson, string id) =>
      JsonNode.Parse(documentJson)!["blocks"]!.AsArray()
          .Single(block => block!["id"]!.GetValue<string>() == id)!["data"]!["pageId"]!.GetValue<string>();

  private static string? PageIdOf(byte[] documentJson, string id) => PageIdOf(System.Text.Encoding.UTF8.GetString(documentJson), id);

  private static JsonObject PageEntry(string contractJson) =>
      JsonNode.Parse(contractJson)!["manifest"]!["blocks"]!.AsArray()
          .Single(block => block!["name"]!.GetValue<string>() == "page")!.AsObject();

  private sealed class ResolveOnly : IBlokPageTarget
  {
    public ValueTask<BlokPageLocation?> ResolveAsync(string pageId, BlokAgentActor actor, CancellationToken cancellationToken = default) =>
        ValueTask.FromResult<BlokPageLocation?>(null);
  }

  /// <summary>A creator that takes the request overload; the actor overload must not be called.</summary>
  private sealed class RequestCreator : IBlokPageCreator
  {
    internal List<BlokPageCreateRequest> Requests { get; } = [];

    public ValueTask<string?> CreateAsync(BlokAgentActor actor, CancellationToken cancellationToken = default) =>
        throw new InvalidOperationException("The executor must ask through the request.");

    public ValueTask<string?> CreateAsync(BlokPageCreateRequest request, CancellationToken cancellationToken = default)
    {
      Requests.Add(request);

      return ValueTask.FromResult<string?>($"made-{Requests.Count}");
    }

    public ValueTask<BlokPageLocation?> ResolveAsync(string pageId, BlokAgentActor actor, CancellationToken cancellationToken = default) =>
        ValueTask.FromResult<BlokPageLocation?>(null);
  }

  private sealed class Creator(int refuseAfter = int.MaxValue, int throwAfter = int.MaxValue) : IBlokPageCreator
  {
    internal List<string> Created { get; } = [];
    internal List<BlokAgentActor> Actors { get; } = [];
    internal List<string> Resolved { get; } = [];

    public ValueTask<string?> CreateAsync(BlokAgentActor actor, CancellationToken cancellationToken = default)
    {
      Actors.Add(actor);
      if (Created.Count >= throwAfter)
      {
        throw new InvalidOperationException("The host's page store is down.");
      }
      if (Created.Count >= refuseAfter)
      {
        return ValueTask.FromResult<string?>(null);
      }
      var pageId = $"host-{Created.Count + 1}";
      Created.Add(pageId);

      return ValueTask.FromResult<string?>(pageId);
    }

    public ValueTask<BlokPageLocation?> ResolveAsync(string pageId, BlokAgentActor actor, CancellationToken cancellationToken = default)
    {
      Resolved.Add(pageId);
      Actors.Add(actor);

      return ValueTask.FromResult<BlokPageLocation?>(null);
    }
  }
}
