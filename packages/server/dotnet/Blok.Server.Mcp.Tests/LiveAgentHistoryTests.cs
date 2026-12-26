using System.Text.Json.Nodes;
using Blok.Server.Collab;
using Blok.Server.Mcp.Core;
using Blok.Server.Mcp.Live;
using Blok.Server.Yjs;
using Xunit;

namespace Blok.Server.Mcp.Tests;

/// <summary>The agent's live undo steps, as store-applier.ts and the executor's marks keep them.</summary>
public sealed class LiveAgentHistoryTests
{
  private static JsonObject Blocks(params JsonNode[] blocks) => new() { ["blocks"] = new JsonArray([.. blocks]) };

  [Fact]
  public async Task UndoAndRedoReplayTheStepAsOneWriteEach()
  {
    var (room, _) = await LiveRoomTests.OpenAsync();
    var origin = new object();

    await room.Loop.RunAsync(() =>
    {
      var history = new LiveAgentHistory(room, origin);

      Insert(room, history, origin, "p1", "one");
      var undone = history.Replay(true);

      Assert.Null(undone);
      Assert.Empty(Ids(room));
      Assert.Equal("l2", room.Revision);
      Assert.Null(history.Replay(false));
      Assert.Equal(["p1"], Ids(room));
      Assert.Equal("l3", room.Revision);
      Assert.Equal(3, room.Outbox.AppendedCount);
    });
    await room.CloseAsync();
  }

  [Fact]
  public async Task AStepExportsTheRoomOnlyAfterAChange()
  {
    var (room, _) = await LiveRoomTests.OpenAsync();
    var origin = new object();

    await room.Loop.RunAsync(() =>
    {
      var history = new LiveAgentHistory(room, origin);

      Insert(room, history, origin, "p1", "one");
      var first = history.Exports;

      Insert(room, history, origin, "p2", "two");
      Assert.Equal(first + 1, history.Exports);
      Assert.Null(history.Replay(true));
      Assert.Equal(first + 2, history.Exports);
    });
    await room.CloseAsync();
  }

  [Fact]
  public async Task APeerRemovingTheStepsBlockIsAConflictAndWritesNothing()
  {
    var (room, _) = await LiveRoomTests.OpenAsync();
    var origin = new object();

    await room.Loop.RunAsync(() =>
    {
      var history = new LiveAgentHistory(room, origin);

      Insert(room, history, origin, "p1", "keep");
      Insert(room, history, origin, "p2", "gone");
      var peer = new YDoc();

      peer.ApplyUpdate(room.Doc.EncodeStateAsUpdate());
      room.ApplyRemote(peer.Transact(tx => YDocConverter.ApplyOps(peer, [new CollabEditOp.Remove("p2")]))!);
      var refused = history.Replay(true);

      Assert.Equal("CONFLICT", refused?["code"]?.GetValue<string>());
      Assert.Equal(
          "Someone else changed the blocks this step added, removed or moved, so it can no longer be undone. Re-read the document before retrying.",
          refused?["message"]?.GetValue<string>());
      Assert.Equal("l3", room.Revision);
      Assert.Equal(2, room.Outbox.AppendedCount);
    });
    await room.CloseAsync();
  }

  [Fact]
  public async Task ARestoreRefusesUndoAndRedoBehindIt()
  {
    var (room, _) = await LiveRoomTests.OpenAsync();
    var origin = new object();

    await room.Loop.RunAsync(() =>
    {
      var history = new LiveAgentHistory(room, origin);

      Insert(room, history, origin, "p1", "one");
      history.MarkRestored("L1:1");

      var undo = history.GateFor(true);
      var redo = history.GateFor(false);

      Assert.Equal("UNDO_OTHER_DOCUMENT", undo.Refusal?["when"]?.GetValue<string>());
      Assert.Equal(
          "The last batch restored a version. history.undo cannot undo a restore. To go back, history.restore \"L1:1\", the version that was current before.",
          undo.Refusal?["error"]?["message"]?.GetValue<string>());
      Assert.Equal("[]", undo.Document?["blocks"]?.ToJsonString());
      Assert.Equal("NOTHING_TO_REDO", redo.Refusal?["error"]?["code"]?.GetValue<string>());
    });
    await room.CloseAsync();
  }

  [Fact]
  public async Task TheGateOfAStepIsCheckedOnItsPreview()
  {
    var (room, _) = await LiveRoomTests.OpenAsync();
    var origin = new object();

    await room.Loop.RunAsync(() =>
    {
      var history = new LiveAgentHistory(room, origin);

      Assert.Equal("[]", history.GateFor(true).Document?["blocks"]?.ToJsonString());
      Insert(room, history, origin, "p1", "one");
      Assert.Null(history.GateFor(true).Document);
      Assert.Equal("[]", history.GateFor(false).Document?["blocks"]?.ToJsonString());
    });
    await room.CloseAsync();
  }

  [Fact]
  public async Task ThePreviewIsWhatTheReplayLeavesAfterEditsByTwoPeople()
  {
    var (room, _) = await LiveRoomTests.OpenAsync();
    var origin = new object();

    await room.Loop.RunAsync(async () =>
    {
      var history = new LiveAgentHistory(room, origin);
      var peers = new[] { new YDoc(), new YDoc() };

      void Edit(YDoc peer, params CollabEditOp[] ops)
      {
        peer.ApplyUpdate(room.Doc.EncodeStateAsUpdate());
        room.ApplyRemote(peer.Transact(_ => YDocConverter.ApplyOps(peer, ops))!);
      }
      CollabEditOp.Update Note(string id, string key, string text) => new(id, new JsonObject { [key] = text });
      async Task ReplayAsync(bool undo)
      {
        var preview = await history.PreviewAsync(undo, new CollabDocConverter(TimeProvider.System, null!, RichTextFields.BuiltIn), CancellationToken.None);
        var before = room.Revision;

        Assert.Null(history.Replay(undo));
        Assert.NotEqual(before, room.Revision);
        // A copied doc may list a block's keys in another order.
        Assert.True(JsonNode.DeepEquals(Exported(room), preview["blocks"]), $"{Exported(room).ToJsonString()}\n{preview["blocks"]?.ToJsonString()}");
      }

      Insert(room, history, origin, "p1", "one");
      Insert(room, history, origin, "p2", "two");
      history.Apply(
          new JsonArray(new JsonObject { ["op"] = "setData", ["id"] = "p1", ["patch"] = new JsonObject() }),
          () => room.WriteLocal(origin, _ => YDocConverter.ApplyOps(room.Doc, [Note("p1", "note", "agent"), Note("p2", "note", "agent")])),
          Blocks(), Blocks());
      Edit(peers[0], Note("p1", "other", "first person"));
      Edit(peers[1], Note("p2", "note", "second person"), new CollabEditOp.Insert("p3", new JsonObject { ["type"] = "paragraph", ["data"] = new JsonObject() }, null, null));
      await ReplayAsync(true);
      Edit(peers[1], Note("p3", "note", "between"));
      await ReplayAsync(false);
      Edit(peers[0], new CollabEditOp.Remove("p3"));
      await ReplayAsync(true);
      await ReplayAsync(false);
    });
    await room.CloseAsync();
  }

  [Fact]
  public async Task ACommentBatchIsNoStepSoUndoRevertsTheWriteBeforeIt()
  {
    var (room, _) = await LiveRoomTests.OpenAsync();
    var origin = new object();

    await room.Loop.RunAsync(() =>
    {
      var history = new LiveAgentHistory(room, origin);

      Insert(room, history, origin, "p1", "one");

      Assert.Null(history.GateFor(true).Refusal);
      Assert.Null(history.Replay(true));
      Assert.Empty(Ids(room));
    });
    await room.CloseAsync();
  }

  [Fact]
  public async Task ACommentAfterARestoreLeavesUndoRefused()
  {
    var (room, _) = await LiveRoomTests.OpenAsync();
    var origin = new object();

    await room.Loop.RunAsync(() =>
    {
      var history = new LiveAgentHistory(room, origin);

      Insert(room, history, origin, "p1", "one");
      history.MarkRestored("v1");

      Assert.Equal("UNDO_RESTORED", McpJson.String(history.GateFor(true).Refusal?["error"]?["code"]));
    });
    await room.CloseAsync();
  }

  [Theory]
  [InlineData(false, null)]
  [InlineData(true, "CONFLICT")]
  public async Task APeerFlippingALockTheStepChangedRefusesTheReplay(bool peerLocks, string? refusal)
  {
    var (room, _) = await LiveRoomTests.OpenAsync();
    var origin = new object();

    await room.Loop.RunAsync(() =>
    {
      var history = new LiveAgentHistory(room, origin);
      var edits = new JsonArray(new JsonObject { ["op"] = "setData", ["id"] = "db", ["patch"] = new JsonObject() });

      room.WriteLocal(new object(), _ => YDocConverter.ApplyOps(room.Doc, [new CollabEditOp.Insert("db", Database(true), null, null)]));
      history.Apply(edits, () => room.WriteLocal(origin, _ => YDocConverter.ApplyOps(room.Doc, [new CollabEditOp.Update("db", (JsonObject)Database(false)["data"]!)])), Blocks(Database(true)), Blocks(Database(false)));
      if (peerLocks)
      {
        room.WriteLocal(new object(), _ => YDocConverter.ApplyOps(room.Doc, [new CollabEditOp.Update("db", (JsonObject)Database(true)["data"]!)]));
      }

      Assert.Equal(refusal, history.Replay(true)?["code"]?.GetValue<string>());
    });
    await room.CloseAsync();
  }

  [Fact]
  public async Task EachGateIsItsOwnJson()
  {
    var (room, _) = await LiveRoomTests.OpenAsync();

    await room.Loop.RunAsync(() =>
    {
      var history = new LiveAgentHistory(room, new object());

      history.MarkRestored(null);
      _ = new JsonObject { ["document"] = history.GateFor(true).Document, ["history"] = history.GateFor(true).History };
      _ = new JsonObject { ["document"] = history.GateFor(false).Document, ["history"] = history.GateFor(false).History };
    });
    await room.CloseAsync();
  }

  private static JsonObject Database(bool locked) => new()
  {
    ["id"] = "db",
    ["type"] = "database",
    ["data"] = new JsonObject
    {
      ["title"] = "Payroll",
      ["activeViewId"] = "v",
      ["schema"] = new JsonArray(new JsonObject { ["id"] = "t", ["name"] = "Name", ["type"] = "title", ["position"] = "a0", ["databaseLocked"] = locked }),
      ["views"] = new JsonArray(new JsonObject { ["id"] = "v", ["name"] = "Table", ["type"] = "table", ["position"] = "a0" }),
    },
  };

  [Fact]
  public async Task AfterTheRoomCopyIsSwappedInOnlyLaterStepsAreUndone()
  {
    var (room, _) = await LiveRoomTests.OpenAsync();
    var origin = new object();

    await room.Loop.RunAsync(() =>
    {
      var history = new LiveAgentHistory(room, origin);

      Insert(room, history, origin, "p1", "refused");
      Insert(room, history, origin, "p2", "refused too");
      Assert.Null(history.Replay(true));
      room.RebuildFromRoom();
      room.ApplyRemote(new YDoc().EncodeStateAsUpdate());
      var appended = room.Outbox.AppendedCount;

      Assert.Equal("NOTHING_TO_UNDO", history.Replay(true)?["code"]?.GetValue<string>());
      Assert.Equal("NOTHING_TO_REDO", history.Replay(false)?["code"]?.GetValue<string>());
      Assert.Equal(appended, room.Outbox.AppendedCount);

      Insert(room, history, origin, "p3", "later");
      Assert.Null(history.Replay(true));
      Assert.Empty(Ids(room));
      Assert.Null(history.Replay(false));
      Assert.Equal(["p3"], Ids(room));
    });
    await room.CloseAsync();
  }

  [Fact]
  public async Task ARoomWriteThatThrowsLeavesNoUndoStep()
  {
    var (room, _) = await LiveRoomTests.OpenAsync();
    var origin = new object();

    await room.Loop.RunAsync(() =>
    {
      var history = new LiveAgentHistory(room, origin);

      Insert(room, history, origin, "p1", "one");
      Assert.Throws<InvalidOperationException>(() => history.Apply(
          new JsonArray(),
          () => room.WriteLocal(origin, _ => throw new InvalidOperationException("write failed")),
          Blocks(), Blocks()));

      Assert.Null(history.Replay(true));
      Assert.Empty(Ids(room));
      Assert.Equal("NOTHING_TO_UNDO", history.Replay(true)?["code"]?.GetValue<string>());
    });
    await room.CloseAsync();
  }

  private static void Insert(LiveRoom room, LiveAgentHistory history, object origin, string id, string text)
  {
    var edits = new JsonArray(new JsonObject
    {
      ["op"] = "insert",
      ["block"] = new JsonObject { ["id"] = id, ["type"] = "paragraph", ["data"] = new JsonObject(), ["children"] = new JsonArray() },
      ["parentId"] = null,
      ["afterId"] = null,
    });
    var last = Ids(room).LastOrDefault();

    history.Apply(edits, () => room.WriteLocal(origin, _ => YDocConverter.ApplyOps(room.Doc,
        [new CollabEditOp.Insert(id, new JsonObject { ["type"] = "paragraph", ["data"] = new JsonObject { ["note"] = text } }, last, null)])),
        Blocks(), Blocks());
  }

  private static JsonArray Exported(LiveRoom room) => YDocConverter.Export(room.Doc, RichTextFields.BuiltIn, null, out _);

  private static List<string> Ids(LiveRoom room) =>
      [.. Exported(room).OfType<JsonObject>().Select(block => block["id"]!.GetValue<string>())];
}
