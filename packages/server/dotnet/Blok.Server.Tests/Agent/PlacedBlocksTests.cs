using System.Text.Json.Nodes;
using Blok.Server.Agent;
using Xunit;

namespace Blok.Server.Tests.Agent;

public sealed class PlacedBlocksTests
{
  private static JsonObject Block(string id, string? parent)
  {
    var block = new JsonObject { ["id"] = id };

    if (parent is not null)
    {
      block["parent"] = parent;
    }

    return block;
  }

  // The rule in its plainest form.
  private static void Search(List<JsonObject> target, JsonObject block, string? after)
  {
    var at = after is null ? -1 : target.FindIndex(other => other["id"]!.GetValue<string>() == after);

    if (at < 0)
    {
      var first = target.FindIndex(other => other["parent"]?.GetValue<string>() == block["parent"]?.GetValue<string>());

      at = first < 0 ? target.Count - 1 : first - 1;
    }

    target.Insert(at + 1, block);
  }

  // Few ids and parents, so repeated ids and siblings under another parent come up often.
  [Fact]
  public void PutsEachBlockWhereASearchWould()
  {
    var random = new Random(1);
    string Name() => $"b{random.Next(12)}";
    string? Parent() => new[] { null, null, "x", "y", "z" }[random.Next(5)];

    for (var round = 0; round < 2000; round++)
    {
      var expected = Enumerable.Range(0, random.Next(8)).Select(_ => Block(Name(), Parent())).ToList();
      var placed = new PlacedBlocks(expected);

      for (var step = random.Next(12); step > 0; step--)
      {
        var (block, after) = (Block(Name(), Parent()), random.Next(3) > 0 ? Name() : null);

        placed.Put(block, after);
        Search(expected, block, after);
      }

      Assert.Equal(expected, placed.InOrder, ReferenceEqualityComparer.Instance);
    }
  }
}
