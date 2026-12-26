using System.Text.Json.Nodes;
using Blok.Server.Collab;
using Blok.Server.Mcp.Core;
using Blok.Server.Yjs;

namespace Blok.Server.Mcp.Live;

/// <summary>
/// The agent's undo steps on a live room, as Node keeps them: StoreApplier's
/// steps over a <see cref="LiveUndoManager"/> (store-applier.ts), and the
/// executor's history marks (executor.ts historyStep). The bundle's approval gate
/// checks what a step unlocks or shares on a preview of its replay.
/// </summary>
internal sealed class LiveAgentHistory
{
  // AGENT_HISTORY_LIMITS.steps in src/shared/agent/document-session.ts.
  internal const int MaxSteps = 100;


  private readonly LiveRoom room;
  private readonly object origin;
  private readonly Func<RichTextFields> fields;
  private LiveUndoManager undoManager;
  // Its own cache: a room export puts the HTML it read into the blocks, and the steps compare them without.
  private readonly YDocConverter.ExportCache cache = new();
  private (YDoc Doc, int Count, RichTextFields Fields, IReadOnlyList<JsonObject> Blocks)? read;
  private readonly List<Step> done = [];
  private readonly List<Step> undone = [];
  private readonly List<Mark> past = [];
  private readonly List<Mark> future = [];

  internal LiveAgentHistory(LiveRoom room, object origin, Func<RichTextFields>? fields = null)
  {
    this.room = room;
    this.origin = origin;
    this.fields = fields ?? (() => RichTextFields.BuiltIn);
    undoManager = NewUndoManager();
    room.LocalWriteCommitted += write => undoManager.AfterTransaction(write.Origin, write.Transaction);
    // Every step was on the swapped-out doc, so the steps start over. The marks stay, as Node's executor keeps them.
    room.Rebuilt += () =>
    {
      undoManager = NewUndoManager();
      done.Clear();
      undone.Clear();
    };
  }

  /// <summary>How often the whole room was exported for the steps.</summary>
  internal int Exports { get; private set; }

  private LiveUndoManager NewUndoManager()
  {
    var doc = room.Doc;

    return new LiveUndoManager(
        doc,
        [doc.GetMap("blocks"), doc.GetArray("root"), doc.GetMap("values"), doc.GetMap("page")],
        tracked => ReferenceEquals(tracked, origin),
        (replay, body) => room.WriteLocal(replay, body));
  }

  /// <summary>'own', 'other' or a restore (executor.ts HistoryMark).</summary>
  private sealed record Mark(string Kind, string? Restored = null);

  private sealed class Step
  {
    internal LiveUndoManager.StackItem? Item { get; set; }
    internal HashSet<string> Ids { get; } = new(StringComparer.Ordinal);
    internal HashSet<string> PlacedOnly { get; } = new(StringComparer.Ordinal);
    internal HashSet<string?> Parents { get; } = [];
    internal string Shape { get; set; } = "";
    /// <summary>The databases whose lock or sharing the step changed, as they were before and after it.</summary>
    internal required IReadOnlyDictionary<string, (string Before, string After)> Guards { get; init; }
  }

  /// <summary>What to send the bundle so it checks a history command as Node's executor would.</summary>
  /// <remarks>A null document: there is a step, to be checked on its <see cref="PreviewAsync"/>.</remarks>
  internal sealed record Gate(JsonObject? Document, JsonObject History, JsonObject? Refusal);

  /// <summary>
  /// A write batch with edits: <paramref name="write"/> makes its one local write under the
  /// agent origin, which takes the document from <paramref name="was"/> to <paramref name="becomes"/>.
  /// </summary>
  internal void Apply(JsonArray edits, Action write, IReadOnlyList<JsonObject> was, IReadOnlyList<JsonObject> becomes)
  {
    var step = new Step { Guards = GuardsBetween(was, becomes) };
    var before = Blocks();
    var stacked = undoManager.UndoStack.Count;

    Track(edits, before, step);
    write();
    var after = Blocks();

    foreach (var block in before.Concat(after))
    {
      if (Id(block) is { } id && step.Ids.Contains(id))
      {
        step.Parents.Add(ParentOf(block));
      }
    }
    step.Item = undoManager.UndoStack.Count > stacked ? undoManager.UndoStack[^1] : null;
    step.Shape = Shape(step);
    done.Add(step);
    undone.Clear();
    past.Add(new Mark("own"));
    future.Clear();
    // A new step cleared the redo side, so only the oldest done steps can be over the limit.
    while (done.Count > MaxSteps)
    {
      var oldest = done[0];

      done.RemoveAt(0);
      if (oldest.Item is not null)
      {
        undoManager.UndoStack.Remove(oldest.Item);
      }
    }
  }

  /// <summary>
  /// A comment batch: written outside undo, so no step, but the executor still marks it,
  /// so the next undo reverts the step before it (store-applier.ts applyComments).
  /// </summary>
  /// <summary>A batch that only wrote another document (a host action).</summary>
  internal void MarkOther()
  {
    past.Add(new Mark("other"));
  }

  internal void MarkRestored(string? previous)
  {
    past.Add(new Mark("restored", previous));
    future.Clear();
  }

  internal Gate GateFor(bool undo)
  {
    var last = past.LastOrDefault();

    if (last is { Kind: "restored" })
    {
      // The empty other-mark lets the bundle check the envelope; its answer is then replaced.
      return undo
          ? new Gate(NoStep(), new JsonObject { ["past"] = new JsonArray("other") }, Refusal(
              "UNDO_OTHER_DOCUMENT", "UNDO_RESTORED",
              "The last batch restored a version. history.undo cannot undo a restore."
              + (last.Restored is null ? "" : $" To go back, history.restore \"{last.Restored}\", the version that was current before.")))
          : new Gate(NoStep(), [], Refusal("NOTHING_TO_REDO", "NOTHING_TO_REDO", "The last batch restored a version. There is nothing to redo after it."));
    }
    if (undo && last is { Kind: "other" })
    {
      return new Gate(NoStep(), new JsonObject { ["past"] = new JsonArray("other") }, null);
    }
    var step = undo ? done.LastOrDefault() : undone.LastOrDefault();

    // No step: an empty document, so the gate asks about no locked database (Node's pendingUnlocks is []).
    return new Gate(step is null ? NoStep() : null, [], null);
  }

  /// <summary>The document as replaying the top step would leave it.</summary>
  internal async Task<JsonNode> PreviewAsync(bool undo, CollabDocConverter converter, CancellationToken cancellationToken)
  {
    return await converter.ExportAsync(undoManager.Preview(undo), cancellationToken);
  }

  /// <summary>
  /// Replays the top step once the bundle let it through (StoreApplier.undo/redo and replay).
  /// Returns the refusal, or null when it ran.
  /// </summary>
  internal JsonObject? Replay(bool undo)
  {
    var verb = undo ? "undone" : "redone";
    var step = undo ? done.LastOrDefault() : undone.LastOrDefault();

    if (step is null)
    {
      return undo
          ? Error("NOTHING_TO_UNDO", "This session has no step to undo.", false)
          : Error("NOTHING_TO_REDO", "This session has no undone step to redo.", false);
    }
    var (from, to) = undo ? (undoManager.UndoStack, undoManager.RedoStack) : (undoManager.RedoStack, undoManager.UndoStack);

    // A peer changed a lock or the sharing this step changed.
    if (GuardsMoved(step.Guards, undo))
    {
      return Error("CONFLICT", $"Someone else changed the blocks this step added, removed or moved, so it can no longer be {verb}. Re-read the document before retrying.", true);
    }

    // Yjs merges a replay with a peer's text and map writes, but not with a peer's change to the step's blocks.
    if (Shape(step) != step.Shape || (step.Item is not null && (from.Count == 0 || !ReferenceEquals(from[^1], step.Item))))
    {
      return Error("CONFLICT", $"Someone else changed the blocks this step added, removed or moved, so it can no longer be {verb}. Re-read the document before retrying.", true);
    }
    if (step.Item is not null)
    {
      var stacked = to.Count;

      if (undo)
      {
        undoManager.Undo();
      }
      else
      {
        undoManager.Redo();
      }
      // A replay that applied nothing leaves no entry to replay back.
      step.Item = to.Count > stacked ? to[^1] : null;
    }
    step.Shape = Shape(step);
    if (undo)
    {
      undone.Add(step);
      done.RemoveAt(done.Count - 1);
    }
    else
    {
      done.Add(step);
      undone.RemoveAt(undone.Count - 1);
    }
    var (marksFrom, marksTo) = undo ? (past, future) : (future, past);
    var moved = marksFrom.LastOrDefault() ?? new Mark("own");

    if (marksFrom.Count > 0)
    {
      marksFrom.RemoveAt(marksFrom.Count - 1);
    }
    marksTo.Add(moved);

    return null;
  }

  private static Dictionary<string, (string Before, string After)> GuardsBetween(IReadOnlyList<JsonObject> was, IReadOnlyList<JsonObject> becomes)
  {
    var (before, after) = (BlocksOf(was), BlocksOf(becomes));

    return before.Keys.Union(after.Keys)
        .Select(id => (Id: id, Before: Guard(before, id), After: Guard(after, id)))
        .Where(guard => guard.Before != guard.After)
        .ToDictionary(guard => guard.Id, guard => (guard.Before, guard.After), StringComparer.Ordinal);
  }

  /// <summary>Whether a lock or sharing the step changed is no longer as the step, or its undo, left it.</summary>
  private bool GuardsMoved(IReadOnlyDictionary<string, (string Before, string After)> guards, bool undo)
  {
    if (guards.Count == 0)
    {
      return false;
    }
    var live = BlocksOf(Blocks());

    return guards.Any(guard => Guard(live, guard.Key) != (undo ? guard.Value.After : guard.Value.Before));
  }

  private static Dictionary<string, JsonObject> BlocksOf(IReadOnlyList<JsonObject> list)
  {
    var blocks = new Dictionary<string, JsonObject>(StringComparer.Ordinal);

    foreach (var block in list)
    {
      if (Id(block) is { } id)
      {
        blocks.TryAdd(id, block);
      }
    }

    return blocks;
  }

  /// <summary>A database's lock flag and each view's sharing settings, as approval.ts compares them.</summary>
  private static string Guard(Dictionary<string, JsonObject> blocks, string id)
  {
    if (!blocks.TryGetValue(id, out var block) || block["type"] is not JsonValue type || !type.TryGetValue<string>(out var name) || name != "database")
    {
      return "";
    }
    var data = block["data"];
    var locked = (data?["schema"] as JsonArray ?? []).OfType<JsonObject>()
        .Any(property => McpJson.String(property["type"]) == "title" && McpJson.Bool(property["databaseLocked"]) == true);
    var views = (data?["views"] as JsonArray ?? []).OfType<JsonObject>().Select(view =>
    {
      var form = view["form"];

      return McpJson.Write(new JsonArray(
          view["id"]?.DeepClone(), form?["closed"]?.DeepClone(), form?["public"]?.DeepClone(), form?["anonymous"]?.DeepClone(),
          form?["submissionAccess"]?.DeepClone(), view["calendarSync"]?.DeepClone()));
    }).Order(StringComparer.Ordinal);

    return $"{locked}\n{string.Join("\n", views)}";
  }

  private static JsonObject NoStep() => new() { ["blocks"] = new JsonArray() };

  private static JsonObject Refusal(string when, string code, string message) => new()
  {
    ["when"] = when,
    ["error"] = new JsonObject { ["code"] = code, ["message"] = message, ["commandIndex"] = 0, ["retryable"] = false },
  };

  private static JsonObject Error(string code, string message, bool retryable) => new()
  {
    ["code"] = code,
    ["message"] = message,
    ["retryable"] = retryable,
  };

  /// <summary>The ids StoreApplier.applyOne adds for each structural edit.</summary>
  private static void Track(JsonArray edits, IReadOnlyList<JsonObject> before, Step step)
  {
    var children = before.Where(block => Id(block) is not null)
        .ToDictionary(block => Id(block)!, block => (block["content"] as JsonArray ?? []).Select(id => id?.GetValue<string>()).OfType<string>().ToList(), StringComparer.Ordinal);

    void Moved(string id)
    {
      if (step.Ids.Add(id))
      {
        step.PlacedOnly.Add(id);
      }
    }
    void Removed(string id)
    {
      step.Ids.Add(id);
      step.PlacedOnly.Remove(id);
    }
    void Inserted(JsonObject? block)
    {
      if (block?["id"]?.GetValue<string>() is { } id)
      {
        step.Ids.Add(id);
      }
      foreach (var child in block?["children"] as JsonArray ?? [])
      {
        Inserted(child as JsonObject);
      }
    }
    IEnumerable<string> Walk(string id) => children.GetValueOrDefault(id, []).SelectMany(Walk).Append(id);

    foreach (var edit in edits.OfType<JsonObject>())
    {
      var id = edit["id"]?.GetValue<string>();

      switch (edit["op"]?.GetValue<string>())
      {
        case "insert":
          Inserted(edit["block"] as JsonObject);
          break;
        case "remove" when id is not null:
          if (edit["withChildren"]?.GetValue<bool>() == true)
          {
            foreach (var gone in Walk(id))
            {
              Removed(gone);
            }
            break;
          }
          foreach (var child in children.GetValueOrDefault(id, []))
          {
            Moved(child);
          }
          Removed(id);
          break;
        case "move" when id is not null:
          Moved(id);
          break;
        default:
          break;
      }
    }
  }

  /// <summary>The room's blocks, exported again only after a change. Never write to them.</summary>
  private IReadOnlyList<JsonObject> Blocks()
  {
    var known = fields();

    if (read is not { } last || !ReferenceEquals(last.Doc, room.Doc) || last.Count != room.UpdateCount || !ReferenceEquals(last.Fields, known))
    {
      last = (room.Doc, room.UpdateCount, known, cache.Export(room.Doc, known, null, out _));
      read = last;
      Exports += 1;
    }

    return last.Blocks;
  }

  private static string? Id(JsonObject block) => block["id"] is JsonValue id && id.TryGetValue<string>(out var text) ? text : null;

  private static string? ParentOf(JsonObject block) => block["parent"] is JsonValue parent && parent.TryGetValue<string>(out var text) ? text : null;

  /// <summary>The step's blocks as the room has them now (a moved one by its slot), with each parent's order of them.</summary>
  private string Shape(Step step)
  {
    var list = Blocks();
    var blocks = new Dictionary<string, JsonObject>(StringComparer.Ordinal);

    foreach (var block in list)
    {
      if (Id(block) is { } id)
      {
        blocks.TryAdd(id, block);
      }
    }
    var roots = list.Where(block => ParentOf(block) is null).Select(Id).OfType<string>().ToList();
    JsonNode? OrderIn(string? parent)
    {
      var order = parent is null
          ? roots
          : blocks.TryGetValue(parent, out var block) && block["content"] is JsonArray content
              ? content.Select(id => id?.GetValue<string>()).OfType<string>().ToList()
              : null;

      return order is null ? null : new JsonArray([.. order.Where(step.Ids.Contains).Select(id => (JsonNode)id)]);
    }

    var shape = new JsonObject
    {
      ["blocks"] = new JsonArray([.. step.Ids.Order(StringComparer.Ordinal).Select(id => !blocks.TryGetValue(id, out var block)
          ? (JsonNode)"gone"
          : step.PlacedOnly.Contains(id) ? Placement(id) : block.DeepClone())]),
      ["parents"] = new JsonArray([.. step.Parents.OrderBy(parent => parent ?? "", StringComparer.Ordinal)
          .Select(parent => (JsonNode)new JsonArray(parent, OrderIn(parent)))]),
    };

    return shape.ToJsonString();
  }

  /// <summary>DocumentStore.getPlacement: the parentId key and the first order array that lists the block.</summary>
  private JsonObject? Placement(string id)
  {
    var blocksMap = room.Doc.GetMap("blocks");

    if (!blocksMap.TryGet(id, out var value) || value is not YMap block)
    {
      return null;
    }
    var parentId = block.TryGet("parentId", out var parent) ? parent as string : null;
    var orders = new List<YArray> { room.Doc.GetArray("root") };

    foreach (var key in blocksMap.Keys)
    {
      if (blocksMap.TryGet(key, out var other) && other is YMap map && map.TryGet("contentIds", out var content) && content is YArray array)
      {
        orders.Add(array);
      }
    }
    foreach (var order in orders)
    {
      var ids = order.Enumerate().ToList();
      var index = ids.IndexOf(id);

      if (index >= 0)
      {
        return new JsonObject { ["parentId"] = parentId, ["afterId"] = index > 0 ? ids[index - 1] as string : null };
      }
    }

    return new JsonObject { ["parentId"] = parentId, ["afterId"] = null };
  }
}
