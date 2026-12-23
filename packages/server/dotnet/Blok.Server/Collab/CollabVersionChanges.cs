using System.Buffers;
using System.Text.Json;
using System.Text.Json.Nodes;
using Blok.Server.Yjs;

namespace Blok.Server.Collab;

internal enum CollabBlockChangeKind
{
  Added,
  Removed,
  Changed,
  Moved,
}

/// <summary>One block a record touched. Before is null when added, After when removed.</summary>
internal sealed record CollabBlockChange(
    string Id,
    string? Type,
    CollabBlockChangeKind Kind,
    JsonObject? Before,
    JsonObject? After);

/// <summary>
/// One journal record's visible edits. Page lists changed keys of the page
/// map, then of the values map as "values.&lt;key&gt;".
/// </summary>
internal sealed record CollabRecordChanges(
    ulong Sequence,
    DateTimeOffset CommittedAt,
    string? ActorId,
    IReadOnlyList<CollabBlockChange> Blocks,
    IReadOnlyList<string> Page);

/// <summary>What changed between two exports of one document, by block id and by page key.</summary>
internal static class CollabVersionChanges
{
  private const string PageRoot = "page";
  private const string ValuesRoot = "values";
  private const string ValuesPrefix = "values.";

  /// <summary>
  /// The record narrowed to one block: only that block's changes, and no page
  /// keys. Null when the record did not touch it.
  /// </summary>
  internal static CollabRecordChanges? ForBlock(CollabRecordChanges record, string blockId)
  {
    var blocks = record.Blocks.Where(change => string.Equals(change.Id, blockId, StringComparison.Ordinal)).ToList();

    return blocks.Count == 0 ? null : record with { Blocks = blocks, Page = [] };
  }

  /// <summary>
  /// Replays once from the baseline and diffs every record after
  /// <paramref name="firstBefore"/> (0 = the baseline) against the step
  /// before it. HTML in rich fields is read only for the blocks returned:
  /// a format-1 lineage would otherwise send every field through the runtime
  /// on every step. A converter failure other than a transient one is thrown
  /// as <see cref="CollabChangesExportException"/>.
  /// Past <paramref name="maxBytes"/> of block JSON the oldest records are
  /// dropped, before any HTML is read; the newest record always stays.
  /// </summary>
  internal static async ValueTask<IReadOnlyList<CollabRecordChanges>> ReplayAsync(
      IReadOnlyList<ReadOnlyMemory<byte>> baseline,
      IAsyncEnumerable<CollabOperationRecord> records,
      ulong firstBefore,
      ICollabDocConverter converter,
      CancellationToken ct,
      long maxBytes = long.MaxValue)
  {
    var changes = new List<CollabRecordChanges>();
    var slotsByRecord = new List<List<RichTextHtmlSlot>>();
    var sizes = new List<long>();
    long total = 0;
    var measure = new ArrayBufferWriter<byte>();
    var warned = new HashSet<string>(StringComparer.Ordinal);
    var cache = new YDocConverter.ExportCache();
    StepExport? previous = null;

    await foreach (var (record, doc) in CollabHistoryReplay.StepAsync(baseline, records, ct).ConfigureAwait(false))
    {
      if ((record?.ServerSequence ?? 0) < firstBefore)
      {
        continue;
      }

      var current = StepExport.Of(converter, doc, warned, cache, previous);

      if (record is not null && record.ServerSequence > firstBefore && previous is not null)
      {
        var blocks = InPlace(previous.Blocks, current.Blocks) ?? Diff(previous.Blocks, current.Blocks);
        var slots = new List<RichTextHtmlSlot>();
        long size = 0;

        foreach (var change in blocks)
        {
          previous.Keep(change.Before, slots);
          current.Keep(change.After, slots);
          size += JsonBytes(change.Before, measure) + JsonBytes(change.After, measure);
        }

        changes.Add(new CollabRecordChanges(
            record.ServerSequence,
            record.CommittedAt,
            record.ActorId,
            blocks,
            Page(previous.Page, current.Page)));
        slotsByRecord.Add(slots);
        sizes.Add(size);
        total += size;

        while (total > maxBytes && changes.Count > 1)
        {
          total -= sizes[0];
          changes.RemoveAt(0);
          slotsByRecord.RemoveAt(0);
          sizes.RemoveAt(0);
        }
      }

      previous = current;
    }

    // Only the slots of records still kept: a dropped record's HTML is never read.
    var kept = new HashSet<RichTextHtmlSlot>(slotsByRecord.SelectMany(slots => slots), ReferenceEqualityComparer.Instance);

    try
    {
      await converter.ResolveAsync([.. kept], ct).ConfigureAwait(false);
    }
    catch (Exception error) when (error is not (CollabTransientException or OperationCanceledException))
    {
      throw new CollabChangesExportException(error);
    }

    return changes;
  }

  /// <summary>A row's size as the byte cap counts it: its blocks' before and after JSON.</summary>
  internal static long RecordBytes(CollabRecordChanges record)
  {
    var buffer = new ArrayBufferWriter<byte>();

    return record.Blocks.Sum(change => JsonBytes(change.Before, buffer) + JsonBytes(change.After, buffer));
  }

  private static long JsonBytes(JsonObject? block, ArrayBufferWriter<byte> buffer)
  {
    if (block is null)
    {
      return 0;
    }

    buffer.ResetWrittenCount();

    using (var writer = new Utf8JsonWriter(buffer))
    {
      block.WriteTo(writer);
    }

    return buffer.WrittenCount;
  }

  /// <summary>
  /// Added, changed and moved in <paramref name="after"/> order, then removed
  /// in <paramref name="before"/> order. Moved follows src/view/diff-output-data.ts,
  /// so the server and the client mark the same blocks.
  /// </summary>
  internal static IReadOnlyList<CollabBlockChange> Blocks(JsonArray before, JsonArray after)
  {
    return Diff([.. before.OfType<JsonObject>()], [.. after.OfType<JsonObject>()]);
  }

  /// <summary>Bounds the scans <see cref="InPlace"/> makes for an earlier block of the same id.</summary>
  private const int MaxInPlace = 8;

  /// <summary>
  /// <see cref="Diff"/> for two lists of the same ids and parents in the same
  /// places, else null. Steps of one replay share the blocks nothing touched,
  /// so this reads only the others.
  /// </summary>
  internal static IReadOnlyList<CollabBlockChange>? InPlace(
      IReadOnlyList<JsonObject> before, IReadOnlyList<JsonObject> after)
  {
    if (before.Count != after.Count)
    {
      return null;
    }

    var changes = new List<CollabBlockChange>();
    var others = 0;

    for (var index = 0; index < after.Count; index++)
    {
      var (old, block) = (before[index], after[index]);

      if (ReferenceEquals(old, block))
      {
        continue;
      }

      // Only the first block of an id counts.
      if (StringOf(block["id"]) is not { } id || ++others > MaxInPlace || StringOf(old["id"]) != id ||
          ParentOf(old) != ParentOf(block) || after.Take(index).Any(earlier => StringOf(earlier["id"]) == id))
      {
        return null;
      }

      if (IsChanged(old, block))
      {
        changes.Add(new CollabBlockChange(id, TypeOf(block), CollabBlockChangeKind.Changed, old, block));
      }
    }

    return changes;
  }

  internal static IReadOnlyList<CollabBlockChange> Diff(
      IReadOnlyList<JsonObject> before, IReadOnlyList<JsonObject> after)
  {
    var beforeById = IndexById(before);
    var afterById = IndexById(after);
    var reordered = Reordered(before, after, beforeById, afterById);
    var changes = new List<CollabBlockChange>();

    foreach (var (id, block) in InOrder(after, afterById))
    {
      if (!beforeById.TryGetValue(id, out var old))
      {
        changes.Add(new CollabBlockChange(id, TypeOf(block), CollabBlockChangeKind.Added, null, block));
      }
      else if (IsChanged(old, block))
      {
        changes.Add(new CollabBlockChange(id, TypeOf(block), CollabBlockChangeKind.Changed, old, block));
      }
      else if (ParentOf(old) != ParentOf(block) || reordered.Contains(id))
      {
        changes.Add(new CollabBlockChange(id, TypeOf(block), CollabBlockChangeKind.Moved, old, block));
      }
    }

    foreach (var (id, block) in InOrder(before, beforeById))
    {
      if (!afterById.ContainsKey(id))
      {
        changes.Add(new CollabBlockChange(id, TypeOf(block), CollabBlockChangeKind.Removed, block, null));
      }
    }

    return changes;
  }

  /// <summary>
  /// A comparable form of every page and values key. Plain JSON values
  /// compare by content; anything else (a nested Y type) by the item that
  /// holds it, so only a new write reads as a change.
  /// </summary>
  internal static IReadOnlyDictionary<string, string> PageFields(YDoc doc)
  {
    var fields = new Dictionary<string, string>(StringComparer.Ordinal);

    Read(doc.GetMap(PageRoot), "", fields);
    Read(doc.GetMap(ValuesRoot), ValuesPrefix, fields);

    return fields;
  }

  internal static IReadOnlyList<string> Page(
      IReadOnlyDictionary<string, string> before,
      IReadOnlyDictionary<string, string> after)
  {
    return before.Keys
        .Union(after.Keys)
        .Where(key => before.GetValueOrDefault(key) != after.GetValueOrDefault(key))
        .OrderBy(key => key.StartsWith(ValuesPrefix, StringComparison.Ordinal))
        .ThenBy(key => key, StringComparer.Ordinal)
        .ToList();
  }

  private static void Read(YMap map, string prefix, Dictionary<string, string> fields)
  {
    foreach (var key in map.Keys)
    {
      map.TryGet(key, out var value);
      fields[prefix + key] = Fingerprint(value) ?? $"#{map.Map[key].Id.Client}:{map.Map[key].Id.Clock}";
    }
  }

  private static string? Fingerprint(object? value)
  {
    if (value is YAbstractType or YUndefined)
    {
      return null;
    }

    try
    {
      // "=" keeps a JSON text apart from the "#" item ids.
      return "=" + JsJson.Stringify(value);
    }
    catch (ArgumentException)
    {
      return null;
    }
  }

  /// <summary>Ids of matched blocks that keep their parent but leave the longest kept order of its children.</summary>
  private static HashSet<string> Reordered(
      IReadOnlyList<JsonObject> before,
      IReadOnlyList<JsonObject> after,
      Dictionary<string, JsonObject> beforeById,
      Dictionary<string, JsonObject> afterById)
  {
    var positionBefore = new Dictionary<string, int>(StringComparer.Ordinal);
    var siblingCounts = new Dictionary<string, int>(StringComparer.Ordinal);

    foreach (var (id, block) in InOrder(before, beforeById))
    {
      var parent = ParentOf(block) ?? "";
      var count = siblingCounts.GetValueOrDefault(parent);

      positionBefore[id] = count;
      siblingCounts[parent] = count + 1;
    }

    var afterSiblings = new Dictionary<string, List<string>>(StringComparer.Ordinal);

    foreach (var (id, block) in InOrder(after, afterById))
    {
      if (beforeById.TryGetValue(id, out var old) && ParentOf(old) == ParentOf(block))
      {
        var parent = ParentOf(block) ?? "";

        if (!afterSiblings.TryGetValue(parent, out var siblings))
        {
          siblings = [];
          afterSiblings[parent] = siblings;
        }

        siblings.Add(id);
      }
    }

    var reordered = new HashSet<string>(StringComparer.Ordinal);

    foreach (var ids in afterSiblings.Values)
    {
      var kept = CollabLongestKeptOrder.Of(ids.Select(id => positionBefore[id]).ToList()).ToHashSet();

      for (var index = 0; index < ids.Count; index++)
      {
        if (!kept.Contains(index))
        {
          reordered.Add(ids[index]);
        }
      }
    }

    return reordered;
  }

  /// <summary>First block per id, in array order. An export never repeats an id.</summary>
  private static Dictionary<string, JsonObject> IndexById(IReadOnlyList<JsonObject> blocks)
  {
    var byId = new Dictionary<string, JsonObject>(StringComparer.Ordinal);

    foreach (var block in blocks)
    {
      if (StringOf(block["id"]) is { } id)
      {
        byId.TryAdd(id, block);
      }
    }

    return byId;
  }

  private static IEnumerable<(string Id, JsonObject Block)> InOrder(
      IReadOnlyList<JsonObject> blocks,
      Dictionary<string, JsonObject> byId)
  {
    foreach (var block in blocks)
    {
      if (StringOf(block["id"]) is { } id && ReferenceEquals(byId[id], block))
      {
        yield return (id, block);
      }
    }
  }

  /// <summary>
  /// A format-1 rich field is still raw HTML here, so two HTMLs that say the
  /// same thing (<c>&lt;b&gt;</c> and <c>&lt;strong&gt;</c>) read as changed.
  /// The client's diffOutputData compares segments and would not mark it.
  /// </summary>
  private static bool IsChanged(JsonObject before, JsonObject after)
  {
    if (ReferenceEquals(before, after))
    {
      return false;
    }

    return TypeOf(before) != TypeOf(after) ||
        !JsonNode.DeepEquals(before["data"], after["data"]) ||
        !JsonNode.DeepEquals(before["tunes"] ?? new JsonObject(), after["tunes"] ?? new JsonObject());
  }

  private static string? TypeOf(JsonObject block) => StringOf(block["type"]);

  private static string? ParentOf(JsonObject block) => StringOf(block["parent"]);

  private static string? StringOf(JsonNode? node)
  {
    return node is JsonValue value && value.GetValueKind() == JsonValueKind.String
      ? value.GetValue<string>()
      : null;
  }
}

/// <summary>One step's export: its blocks, page fields, and the HTML slots by the object they write into.</summary>
internal sealed class StepExport
{
  private readonly IReadOnlyList<RichTextHtmlSlot> slots;
  private readonly Dictionary<JsonObject, List<RichTextHtmlSlot>> slotsByBlock;

  private StepExport(
      IReadOnlyList<JsonObject> blocks,
      IReadOnlyDictionary<string, string> page,
      IReadOnlyList<RichTextHtmlSlot> slots,
      Dictionary<JsonObject, List<RichTextHtmlSlot>> slotsByBlock)
  {
    Blocks = blocks;
    Page = page;
    this.slots = slots;
    this.slotsByBlock = slotsByBlock;
  }

  internal IReadOnlyList<JsonObject> Blocks { get; }

  internal IReadOnlyDictionary<string, string> Page { get; }

  internal static StepExport Of(
      ICollabDocConverter converter, YDoc doc, ISet<string> warned, YDocConverter.ExportCache cache, StepExport? previous)
  {
    IReadOnlyList<JsonObject> blocks;
    IReadOnlyList<RichTextHtmlSlot> slots;

    try
    {
      blocks = converter.ExportBlocks(doc, warned, cache, out slots);
    }
    catch (Exception error) when (error is not (CollabTransientException or OperationCanceledException))
    {
      throw new CollabChangesExportException(error);
    }

    var pageTouched = cache.TakePageTouched();

    return new StepExport(
        blocks,
        previous is null || pageTouched ? CollabVersionChanges.PageFields(doc) : previous.Page,
        slots,
        previous is not null && ReferenceEquals(previous.slots, slots) ? previous.slotsByBlock : ByBlock(slots));
  }

  internal void Keep(JsonObject? block, List<RichTextHtmlSlot> kept)
  {
    if (block is not null && slotsByBlock.TryGetValue(block, out var owned))
    {
      kept.AddRange(owned);
    }
  }

  private static Dictionary<JsonObject, List<RichTextHtmlSlot>> ByBlock(IReadOnlyList<RichTextHtmlSlot> slots)
  {
    var slotsByBlock = new Dictionary<JsonObject, List<RichTextHtmlSlot>>(ReferenceEqualityComparer.Instance);

    foreach (var slot in slots)
    {
      // A slot sits somewhere inside its block's data; the block has no parent.
      JsonNode node = slot.Target;

      while (node.Parent is { } parent)
      {
        node = parent;
      }

      var block = node.AsObject();

      if (!slotsByBlock.TryGetValue(block, out var owned))
      {
        owned = [];
        slotsByBlock[block] = owned;
      }

      owned.Add(slot);
    }

    return slotsByBlock;
  }
}

/// <summary>The converter could not export or read a step; never a transient limit.</summary>
internal sealed class CollabChangesExportException(Exception inner)
    : Exception($"collab: a step of the history could not be exported: {inner.Message}", inner);
