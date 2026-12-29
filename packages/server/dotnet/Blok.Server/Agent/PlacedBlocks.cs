using System.Text.Json.Nodes;

namespace Blok.Server.Agent;

/// <summary>
/// A document's blocks in order, where a block is put in place without a search: a replay puts
/// back every block its step wrote.
/// </summary>
internal sealed class PlacedBlocks
{
  private readonly LinkedList<JsonObject> order = [];

  // The first block in document order with each id, and with each parent.
  private readonly Dictionary<string, LinkedListNode<JsonObject>> byId = new(StringComparer.Ordinal);
  private readonly Dictionary<string, LinkedListNode<JsonObject>> byParent = new(StringComparer.Ordinal);

  internal PlacedBlocks(IEnumerable<JsonObject> blocks)
  {
    foreach (var block in blocks)
    {
      Note(order.AddLast(block));
    }
  }

  internal IEnumerable<JsonObject> InOrder => order;

  /// <summary>
  /// After the first block named <paramref name="after"/>, else before the first child of its parent,
  /// else at the end.
  /// </summary>
  internal void Put(JsonObject block, string? after) => Note(
      after is not null && byId.TryGetValue(after, out var sibling) ? order.AddAfter(sibling, block)
      : byParent.TryGetValue(ParentKey(block), out var first) ? order.AddBefore(first, block)
      : order.AddLast(block));

  private void Note(LinkedListNode<JsonObject> node)
  {
    if (RoomAgentHistory.IdOf(node.Value) is { } id)
    {
      NoteFirst(byId, id, node);
    }

    var parent = ParentKey(node.Value);

    // After a sibling it is not the first one, so the usual case needs no walk.
    if (node.Previous is null || ParentKey(node.Previous.Value) != parent)
    {
      NoteFirst(byParent, parent, node);
    }
  }

  private static void NoteFirst(Dictionary<string, LinkedListNode<JsonObject>> first, string key, LinkedListNode<JsonObject> node)
  {
    if (!first.TryGetValue(key, out var known) || IsBefore(node, known))
    {
      first[key] = node;
    }
  }

  // Walks, so it is only for a repeated id, or a sibling that someone moved to another parent.
  private static bool IsBefore(LinkedListNode<JsonObject> node, LinkedListNode<JsonObject> other)
  {
    for (var next = node.Next; next is not null; next = next.Next)
    {
      if (next == other)
      {
        return true;
      }
    }

    return false;
  }

  // Tells a root block from one whose parent is "".
  private static string ParentKey(JsonObject block) => block["parent"]?.GetValue<string>() is { } parent ? $"/{parent}" : "";
}
