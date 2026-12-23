using System.Text.Json.Nodes;
using Blok.Server.Collab;
using Blok.Server.Yjs;
using Xunit;

namespace Blok.Server.Tests.Collab;

/// <summary>What one edit may cost, counted rather than timed.</summary>
public class EditCostTests
{
  private static readonly CollabDocConverter Converter = new(TimeProvider.System, RichTextRuntime.Reader);

  [Fact]
  public async Task AnEditInsideABlockCostsTheSameOnAnyPage()
  {
    var (small, large) = (await PageOf(5), await PageOf(500));

    foreach (CollabEditOp op in new CollabEditOp[]
    {
      new CollabEditOp.Update("b3", new JsonObject { ["text"] = new JsonArray(new JsonObject { ["text"] = "changed" }) }),
      new CollabEditOp.SetPageField("title", JsonValue.Create("New")),
      new CollabEditOp.SetMetadata("b3", 1, "u"),
    })
    {
      Assert.InRange(await BytesPerEdit(large, op), 0, await BytesPerEdit(small, op) + 2048);
    }
  }

  private static async Task<YDoc> PageOf(int blocks)
  {
    var doc = new YDoc();
    var all = Enumerable.Range(0, blocks).Select(index => (JsonNode)new JsonObject
    {
      ["id"] = $"b{index}",
      ["type"] = "paragraph",
      ["data"] = new JsonObject { ["text"] = new JsonArray(new JsonObject { ["text"] = "x" }) },
    });

    await Converter.SeedAsync(doc, new JsonObject { ["blocks"] = new JsonArray([.. all]) });

    return doc;
  }

  private static async Task<long> BytesPerEdit(YDoc doc, CollabEditOp op)
  {
    const int Edits = 50;

    for (var edit = 0; edit < Edits; edit++)
    {
      await Converter.ApplyOpsAsync(doc, [op]);
    }

    var before = GC.GetAllocatedBytesForCurrentThread();

    for (var edit = 0; edit < Edits; edit++)
    {
      await Converter.ApplyOpsAsync(doc, [op]);
    }

    return (GC.GetAllocatedBytesForCurrentThread() - before) / Edits;
  }
}
