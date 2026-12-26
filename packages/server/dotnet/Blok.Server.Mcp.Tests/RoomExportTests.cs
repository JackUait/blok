using System.Text.Json.Nodes;
using Blok.Server.Collab;
using Blok.Server.Mcp.Core;
using Blok.Server.Mcp.Live;
using Blok.Server.Yjs;
using Xunit;

namespace Blok.Server.Mcp.Tests;

/// <summary>A live room's kept export against a full one.</summary>
public sealed class RoomExportTests
{
  private static readonly string[] Ids = [.. Enumerable.Range(0, 24).Select(at => $"b{at}")];

  private readonly CollabDocConverter converter = new(new StoppedClock(), new OneSegmentReader(), RichTextFields.BuiltIn);

  /// <summary>Reads legacy HTML as one segment.</summary>
  private sealed class OneSegmentReader : IRichTextHtmlReader
  {
    public ValueTask<IReadOnlyList<JsonArray>> ReadAsync(
        IReadOnlyList<RichTextHtml> fields, TimeSpan? timeout = null, CancellationToken cancellationToken = default)
    {
      return ValueTask.FromResult<IReadOnlyList<JsonArray>>(
          [.. fields.Select(field => new JsonArray(new JsonObject { ["text"] = field.Html }))]);
    }
  }

  private sealed class StoppedClock : TimeProvider
  {
    public override DateTimeOffset GetUtcNow() => DateTimeOffset.FromUnixTimeMilliseconds(1_700_000_000_000);
  }

  [Fact]
  public async Task ARoomExportIsTheFullExportWhileTwoPeopleType()
  {
    for (var seed = 1; seed <= 40; seed++)
    {
      await TypeAsync(seed);
    }
  }

  [Fact]
  public async Task ARoomExportReadsOnlyWhatChanged()
  {
    var room = Room(300);
    var kept = new RoomExport();
    var first = await kept.ExportAsync(converter, room, CancellationToken.None);

    Assert.True(kept.SameAs(first, first.Document));
    var (writes, compares) = (kept.Writes, kept.Compares);

    room.Transact(transaction => Data(room, "b7")!.Set(transaction, "text", "changed"));
    var second = await kept.ExportAsync(converter, room, CancellationToken.None);

    Assert.True(kept.SameAs(second, second.Document));
    Assert.Equal((1, 1), (kept.Writes - writes, kept.Compares - compares));
    Assert.Same(first.Blocks[0], second.Blocks[0]);
    Assert.Equal("""{"text":[{"text":"changed"}]}""", second.Blocks[7]["data"]!.ToJsonString());
  }

  /// <summary>An await lets another call of the room in, so one export may end inside another.</summary>
  [Fact]
  public async Task AnExportThatEndsLateIsNotComparedAsTheLastOne()
  {
    var room = Room(3);
    var kept = new RoomExport();
    var older = await kept.ExportAsync(converter, room, CancellationToken.None);

    room.Transact(transaction => room.GetMap("page").Set(transaction, "title", "Changed"));
    var newer = await kept.ExportAsync(converter, room, CancellationToken.None);

    Assert.False(kept.SameAs(older, newer.Document));
    Assert.True(kept.SameAs(newer, newer.Document));
  }

  private async Task TypeAsync(int seed)
  {
    var random = new Random(seed);
    var room = Room(20);
    var people = new[] { new YDoc(), new YDoc() };
    var waiting = new[] { new List<byte[]>(), new List<byte[]>() };
    var kept = new RoomExport();
    string? before = null;

    foreach (var person in people)
    {
      person.ApplyUpdate(room.EncodeStateAsUpdate());
    }
    for (var step = 0; step < 120; step++)
    {
      var who = random.Next(3);
      var writer = who < 2 ? people[who] : room;
      var update = writer.Transact(transaction =>
      {
        for (var writes = random.Next(3); writes >= 0; writes--)
        {
          TypeSomething(random, writer, transaction);
        }
      });

      if (update is not null)
      {
        for (var to = 0; to < 2; to++)
        {
          if (to != who)
          {
            people[to].ApplyUpdate(update);
          }
        }
        if (who < 2)
        {
          waiting[who].Add(update);
        }
      }
      // What the two typed lands later, one's between the other's.
      foreach (var updates in waiting.Where(updates => updates.Count > 0 && random.Next(2) == 0))
      {
        var at = random.Next(updates.Count);

        room.ApplyUpdate(updates[at]);
        updates.RemoveAt(at);
      }

      var held = await kept.ExportAsync(converter, room, CancellationToken.None);
      var full = await converter.ExportAsync(room);
      var want = McpJson.Write(full);

      Assert.Equal((seed, step, want), (seed, step, held.Document));
      Assert.Equal((seed, step, McpJson.Write(full["blocks"])), (seed, step, $"[{string.Join(',', held.Blocks.Select(McpJson.Write))}]"));

      // The engine's document, now and then an older one or another.
      var engine = want.Replace("\"time\":1700000000000", "\"time\":5", StringComparison.Ordinal);

      if (before is not null && random.Next(4) == 0)
      {
        engine = before;
      }
      if (random.Next(4) == 0)
      {
        engine = engine.Replace("paragraph", "header", StringComparison.Ordinal);
      }
      Assert.Equal((seed, step, SameDocument(McpJson.Parse(engine)!, full)), (seed, step, kept.SameAs(held, engine)));
      before = want;
    }
  }

  /// <summary>The comparison as it was, over the whole documents.</summary>
  private static bool SameDocument(JsonNode left, JsonNode right)
  {
    static JsonObject Untimed(JsonNode document)
    {
      var copy = document.DeepClone().AsObject();

      copy.Remove("time");

      return copy;
    }

    return JsonNode.DeepEquals(Untimed(left), Untimed(right));
  }

  /// <summary>One change a person makes: typing, a new block, one taken out or put under another, the title.</summary>
  private static void TypeSomething(Random random, YDoc doc, YTransaction transaction)
  {
    var (blocks, order) = (doc.GetMap("blocks"), doc.GetArray("root"));
    var (id, other) = (Ids[random.Next(Ids.Length)], Ids[random.Next(Ids.Length)]);

    switch (random.Next(10))
    {
      case <= 3:
        Data(doc, id)?.Set(transaction, "text", $"<i>{random.Next(9)}</i> \"é\"\n");
        break;
      case 4:
        Data(doc, id)?.Set(transaction, "level", (double)random.Next(3));
        break;
      case 5:
        AddBlock(doc, transaction, id, random.Next(order.Count + 1));
        break;
      case 6 when order.Count > 4:
        order.Delete(transaction, random.Next(order.Count), 1);
        break;
      case 7:
        blocks.Remove(transaction, id);
        break;
      case 8 when id != other && Block(doc, id) is { } child && Block(doc, other) is { } parent
          && parent.TryGet("contentIds", out var held) && held is YArray children:
        child.Set(transaction, "parentId", other);
        children.Insert(transaction, 0, [id]);
        break;
      default:
        doc.GetMap("page").Set(transaction, "title", $"Title {random.Next(5)}");
        break;
    }
  }

  private static YDoc Room(int blocks)
  {
    var doc = new YDoc();

    doc.Transact(transaction =>
    {
      for (var at = 0; at < blocks; at++)
      {
        AddBlock(doc, transaction, $"b{at}", at);
      }
    });

    return doc;
  }

  private static void AddBlock(YDoc doc, YTransaction transaction, string id, int at)
  {
    doc.GetMap("blocks").Set(transaction, id, new YMap(
    [
        new("id", id),
        new("type", "paragraph"),
        new("data", new YMap([new("text", $"<b>{id}</b>")])),
        new("contentIds", new YArray()),
    ]));
    doc.GetArray("root").Insert(transaction, at, [id]);
  }

  private static YMap? Block(YDoc doc, string id) => doc.GetMap("blocks").TryGet(id, out var value) ? value as YMap : null;

  private static YMap? Data(YDoc doc, string id) => Block(doc, id) is { } block && block.TryGet("data", out var value) ? value as YMap : null;
}
