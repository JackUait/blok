using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Blok.Server.Collab;
using Blok.Server.Mcp.Core;
using Blok.Server.Yjs;

namespace Blok.Server.Mcp.Live;

/// <summary>
/// Exports one live room again and again, reading and writing only the blocks that changed since.
/// The text is that of a full <see cref="CollabDocConverter.ExportAsync"/>.
/// </summary>
internal sealed class RoomExport
{
  private readonly YDocConverter.ExportCache cache = new();
  private readonly HashSet<string> warned = new(StringComparer.Ordinal);

  // By the object itself: the cache answers an untouched block with the very same one.
  private Dictionary<JsonObject, string> written = new(ReferenceEqualityComparer.Instance);

  // The engine's text of each block that was found the same as ours.
  private Dictionary<JsonObject, string> agreed = new(ReferenceEqualityComparer.Instance);
  private (HeldDocument Held, JsonObject Page)? last;

  /// <summary>Blocks written as JSON so far.</summary>
  internal int Writes { get; private set; }

  /// <summary>Blocks read so far to compare them with the engine's.</summary>
  internal int Compares { get; private set; }

  internal async Task<HeldDocument> ExportAsync(CollabDocConverter converter, YDoc doc, CancellationToken cancellationToken)
  {
    var time = converter.UnixMilliseconds();
    var exported = converter.ExportBlocks(doc, warned, cache, out var slots);
    // Read with the blocks, before the await, so both come from one state.
    var fields = YDocConverter.ExportPage(doc);

    // A block written before has its HTML read already, in the object itself.
    await converter.ResolveAsync([.. slots.Where(slot => !written.ContainsKey(slot.Target.Root.AsObject()))], cancellationToken);

    var texts = new Dictionary<JsonObject, string>(exported.Count, ReferenceEqualityComparer.Instance);

    foreach (var block in exported)
    {
      if (!written.TryGetValue(block, out var known))
      {
        known = McpJson.Write(block);
        Writes++;
      }
      texts.Add(block, known);
    }
    var page = (JsonObject)fields.DeepClone();

    page["time"] = time;
    var held = HeldDocument.OfRoom(() => Text(time, exported.Select(block => texts[block]), fields), exported, page, McpJson.Write(page).Length + texts.Values.Sum(text => text.Length + 1));

    (written, last) = (texts, (held, fields));

    return held;
  }

  private static string Text(long time, IEnumerable<string> blocks, JsonObject fields)
  {
    var text = new StringBuilder("{\"time\":").Append(time).Append(",\"blocks\":[").AppendJoin(',', blocks).Append(']');

    foreach (var (key, value) in fields)
    {
      text.Append(',').Append(McpJson.Write(JsonValue.Create(key))).Append(':');
      McpJson.WriteTo(text, value);
    }

    return text.Append('}').ToString();
  }

  /// <summary>
  /// Whether <paramref name="held"/> and the engine's <paramref name="document"/> are equal but for time: a
  /// room stamps it on every export, and no call reads it. Reads only the blocks whose text changed on
  /// either side since they were last found equal. False when another export ended after this one: an
  /// await lets other calls of the room in.
  /// </summary>
  internal bool SameAs(HeldDocument held, string document)
  {
    if (last is not { } export || !ReferenceEquals(export.Held, held))
    {
      return false;
    }
    var blocks = held.Blocks;
    var members = McpJson.ParseMembers(document, ["blocks"], out var texts);

    members?.Remove("time");
    if (members is null || !texts.TryGetValue("blocks", out var list) || !JsonNode.DeepEquals(members, export.Page))
    {
      return false;
    }
    if (McpJson.ItemTexts(list) is not { } theirs || theirs.Count != blocks.Count)
    {
      return false;
    }
    var same = new Dictionary<JsonObject, string>(blocks.Count, ReferenceEqualityComparer.Instance);

    for (var at = 0; at < theirs.Count; at++)
    {
      if (!agreed.TryGetValue(blocks[at], out var known) || known != theirs[at])
      {
        Compares++;
        if (!JsonNode.DeepEquals(McpJson.Parse(theirs[at]), blocks[at]))
        {
          return false;
        }
      }
      same.Add(blocks[at], theirs[at]);
    }
    agreed = same;

    return true;
  }
}
