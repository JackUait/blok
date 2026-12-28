using System.Text.Json.Nodes;
using Blok.Server.Mcp.Core;

namespace Blok.Server.Mcp.Live;

/// <summary>
/// The bundle's replay input (changedDocument in src/view/server-runtime.ts): the blocks a step
/// writes, those it takes out, the root's order after it and the page's own fields.
/// </summary>
internal static class StepChange
{
  internal static JsonObject Between(IReadOnlyList<JsonObject> now, JsonNode after)
  {
    return Between(now, Blocks(after), after.AsObject());
  }

  /// <summary>What turns <paramref name="now"/> into <paramref name="after"/>.</summary>
  /// <param name="now">The blocks before.</param>
  /// <param name="after">The blocks after.</param>
  /// <param name="page">The page's own fields after it. It may hold the blocks too.</param>
  internal static JsonObject Between(IReadOnlyList<JsonObject> now, IEnumerable<JsonObject> after, JsonObject page)
  {
    var left = now.ToDictionary(Id, block => block, StringComparer.Ordinal);
    var changed = new JsonArray();
    var root = new JsonArray();

    foreach (var block in after)
    {
      if (!left.Remove(Id(block), out var before) || (!ReferenceEquals(before, block) && !JsonNode.DeepEquals(before, block)))
      {
        changed.Add(block.DeepClone());
      }
      if (block["parent"] is null)
      {
        root.Add(Id(block));
      }
    }

    return new JsonObject
    {
      ["changed"] = changed,
      ["removed"] = new JsonArray([.. left.Keys.Order(StringComparer.Ordinal).Select(id => (JsonNode)id)]),
      ["root"] = root,
      ["page"] = PageOf(page),
    };
  }

  /// <summary>
  /// <see cref="Between(IReadOnlyList{JsonObject}, IEnumerable{JsonObject}, JsonObject)"/> without the root when
  /// each block kept its place: the engine has the order. Null when one did not.
  /// </summary>
  /// <param name="now">The blocks before.</param>
  /// <param name="after">The blocks after.</param>
  /// <param name="page">The page's own fields after it.</param>
  internal static JsonObject? InPlace(IReadOnlyList<JsonObject> now, IReadOnlyList<JsonObject> after, JsonObject page)
  {
    if (now.Count != after.Count)
    {
      return null;
    }
    var changed = new JsonArray();

    for (var at = 0; at < after.Count; at++)
    {
      var (before, block) = (now[at], after[at]);

      if (ReferenceEquals(before, block))
      {
        continue;
      }
      if (Id(before) != Id(block) || (before["parent"] is null) != (block["parent"] is null))
      {
        return null;
      }
      if (!JsonNode.DeepEquals(before, block))
      {
        changed.Add(block.DeepClone());
      }
    }

    return new JsonObject { ["changed"] = changed, ["removed"] = new JsonArray(), ["page"] = PageOf(page) };
  }

  private static JsonObject PageOf(JsonObject page) => new(page.Where(member => member.Key != "blocks")
      .Select(member => KeyValuePair.Create(member.Key, member.Value?.DeepClone())));

  private static IEnumerable<JsonObject> Blocks(JsonNode document) => (document["blocks"] as JsonArray ?? []).OfType<JsonObject>();

  private static string Id(JsonObject block) => McpJson.String(block["id"]) ?? "";
}
