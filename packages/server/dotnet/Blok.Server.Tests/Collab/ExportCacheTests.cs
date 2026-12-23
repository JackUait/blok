using Xunit;
using System.Text.Json.Nodes;
using Blok.Server.Collab;
using Blok.Server.Yjs;

namespace Blok.Server.Tests.Collab;

public class ExportCacheTests
{
  private static readonly string[] Ids = ["a", "b", "c", "d", "e", "f"];
  private static readonly string[] BlockKeys = ["type", "id", "data", "contentIds", "tunes"];
  private static readonly string[] DataKeys = ["text", "level", "k"];

  [Fact]
  public void ACachedExportIsTheFullExportAfterEveryChange()
  {
    for (var seed = 0; seed < 40; seed++)
    {
      Fuzz(seed);
    }
  }

  [Fact]
  public void ACachedExportReadsOnlyTheTouchedBlocks()
  {
    var doc = new YDoc();
    var cache = new YDocConverter.ExportCache();

    doc.Transact(transaction =>
    {
      for (var index = 0; index < 200; index++)
      {
        AddBlock(doc, transaction, $"b{index}", "paragraph", "x");
        doc.GetArray("root").Insert(transaction, index, [$"b{index}"]);
      }
    });

    var before = cache.Export(doc, RichTextFields.BuiltIn, null, out _);
    var reads = cache.Reads;

    doc.Transact(transaction => Data(Block(doc, "b7")!)!.Set(transaction, "text", "changed"));

    var edited = cache.Export(doc, RichTextFields.BuiltIn, null, out _);

    Assert.Equal(reads + 1, cache.Reads);
    Assert.Same(before[0], edited[0]);
    Assert.NotSame(before[7], edited[7]);

    doc.Transact(transaction =>
    {
      AddBlock(doc, transaction, "new", "paragraph", "x");
      doc.GetArray("root").Insert(transaction, 3, ["new"]);
    });

    var inserted = cache.Export(doc, RichTextFields.BuiltIn, null, out _);

    Assert.Equal(reads + 2, cache.Reads);
    Assert.Equal(201, inserted.Count);
    Assert.Same(before[199], inserted[200]);
  }

  /// <summary>
  /// One update may hold any number of link changes to one block, and each
  /// reading of the block walks all its children.
  /// </summary>
  [Theory]
  [InlineData("children")]
  [InlineData("parent")]
  [InlineData("block")]
  public void ManyLinkChangesReadABlockOnce(string change)
  {
    const int Changes = 300;
    var doc = new YDoc();
    var cache = new YDocConverter.ExportCache();

    doc.Transact(transaction =>
    {
      for (var index = 0; index <= Changes; index++)
      {
        AddBlock(doc, transaction, $"b{index}", "paragraph", "x");
      }
    });
    cache.Export(doc, RichTextFields.BuiltIn, null, out _);
    doc.Transact(transaction =>
    {
      for (var index = 1; index <= Changes; index++)
      {
        switch (change)
        {
          case "children":
            Block(doc, "b0")!.TryGet("contentIds", out var children);
            ((YArray)children!).Insert(transaction, 0, [$"b{index}"]);
            break;
          case "parent":
            Block(doc, "b0")!.Set(transaction, "parentId", $"b{index}");
            break;
          default:
            doc.GetMap("blocks").Set(transaction, "b0", (double)index);
            break;
        }
      }
    });
    cache.Export(doc, RichTextFields.BuiltIn, null, out _);

    Assert.Equal(1, cache.LinkReads);
  }

  /// <summary>Repeated ids, missing ids and moved parents included.</summary>
  [Fact]
  public void ADiffInPlaceAnswersAsTheFullDiff()
  {
    var random = new Random(1);
    var answered = 0;

    JsonObject Any()
    {
      var block = new JsonObject { ["data"] = new JsonObject { ["n"] = random.Next(3) } };

      if (random.Next(20) > 0)
      {
        block["id"] = Ids[random.Next(Ids.Length)];
      }

      if (random.Next(3) == 0)
      {
        block["parent"] = Ids[random.Next(2)];
      }

      return block;
    }

    for (var round = 0; round < 20_000; round++)
    {
      var before = Enumerable.Range(0, random.Next(6)).Select(_ => Any()).ToList();
      var after = before.ToList();

      for (var writes = random.Next(3); writes > 0 && after.Count > 0; writes--)
      {
        after[random.Next(after.Count)] = Any();
      }

      if (CollabVersionChanges.InPlace(before, after) is { } changes)
      {
        answered++;
        Assert.Equal(CollabVersionChanges.Diff(before, after), changes);
      }
    }

    Assert.True(answered > 1000, $"only {answered} short diffs");
  }

  private static void Fuzz(int seed)
  {
    var random = new Random(seed);
    var peers = Enumerable.Range(10, 3).Select(client => new YDoc((uint)client)).ToArray();
    var replica = new YDoc();
    var cache = new YDocConverter.ExportCache();
    var (fullWarnings, cachedWarnings) = (new List<string>(), new List<string>());
    var waiting = new List<byte[]>();

    Action<string> Into(List<string> seen) => message =>
    {
      if (!seen.Contains(message))
      {
        seen.Add(message);
      }
    };

    for (var step = 0; step < 200; step++)
    {
      var peer = peers[random.Next(peers.Length)];

      if (peer.Transact(transaction =>
          {
            for (var writes = random.Next(3); writes >= 0; writes--)
            {
              Scribble(random, peer, transaction);
            }
          }) is { } update)
      {
        waiting.Add(update);
      }

      if (random.Next(4) == 0)
      {
        peers[random.Next(peers.Length)].ApplyUpdate(peers[random.Next(peers.Length)].EncodeStateAsUpdate());
      }

      if (waiting.Count == 0)
      {
        continue;
      }

      // Out of order now and then, so changes park and land later.
      var at = random.Next(5) == 0 ? random.Next(waiting.Count) : 0;

      replica.ApplyUpdate(waiting[at]);
      waiting.RemoveAt(at);

      var want = YDocConverter.Export(replica, RichTextFields.BuiltIn, Into(fullWarnings), out var wantSlots);
      var got = cache.Export(replica, RichTextFields.BuiltIn, Into(cachedWarnings), out var gotSlots);

      Assert.Equal(
          (seed, step, want.ToJsonString()),
          (seed, step, $"[{string.Join(',', got.Select(block => block.ToJsonString()))}]"));
      Assert.Equal(wantSlots.Select(SlotName), gotSlots.Select(SlotName));
      Assert.Equal(fullWarnings, cachedWarnings);
    }
  }

  private static string SlotName(RichTextHtmlSlot slot) => $"{slot.Html} at {slot.Key} in {slot.Target.ToJsonString()}";

  /// <summary>One random write, valid or not, as any peer could make it.</summary>
  private static void Scribble(Random random, YDoc doc, YTransaction transaction)
  {
    var (blocks, order) = (doc.GetMap("blocks"), doc.GetArray("root"));
    var id = Ids[random.Next(Ids.Length)];
    var other = Ids[random.Next(Ids.Length)];
    var block = Block(doc, id);

    switch (random.Next(16))
    {
      case 0 or 1:
        AddBlock(doc, transaction, id, random.Next(3) switch { 0 => "paragraph", 1 => "database-row", _ => "toggle" }, $"<b>{random.Next(9)}</b>");
        break;
      case 2:
        blocks.Remove(transaction, id);
        break;
      case 3:
        order.Insert(transaction, random.Next(order.Count + 1), [id]);
        break;
      case 4 when order.Count > 0:
        order.Delete(transaction, random.Next(order.Count), 1);
        break;
      case 5:
        block?.Set(transaction, "parentId", other);
        break;
      case 6:
        block?.Remove(transaction, "parentId");
        break;
      case 7 or 8 when block is not null && block.TryGet("contentIds", out var held) && held is YArray children:
        if (children.Count > 2)
        {
          children.Delete(transaction, 0, 1);
        }
        else
        {
          children.Insert(transaction, random.Next(children.Count + 1), random.Next(2) == 0 ? [other] : [other, 7.0]);
        }

        break;
      case 9:
        block?.Set(transaction, BlockKeys[random.Next(5)], 3.0);
        break;
      case 10:
        block?.Set(transaction, "lastEditedAt", (double)random.Next(1000));
        break;
      case 11:
        blocks.Set(transaction, id, "not a block");
        break;
      default:
        if (block is not null && Data(block) is { } data)
        {
          data.Set(transaction, DataKeys[random.Next(3)], $"<u>{random.Next(9)}</u>");
        }

        break;
    }
  }

  private static void AddBlock(YDoc doc, YTransaction transaction, string id, string type, string text)
  {
    doc.GetMap("blocks").Set(transaction, id, new YMap(
    [
        new("id", id),
        new("type", type),
        new("data", new YMap([new("text", text)])),
        new("contentIds", new YArray()),
    ]));
  }

  private static YMap? Block(YDoc doc, string id)
  {
    return doc.GetMap("blocks").TryGet(id, out var value) ? value as YMap : null;
  }

  private static YMap? Data(YMap block)
  {
    return block.TryGet("data", out var value) ? value as YMap : null;
  }
}
