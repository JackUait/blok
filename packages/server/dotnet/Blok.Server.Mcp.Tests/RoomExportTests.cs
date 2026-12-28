using System.Text.Json.Nodes;
using Blok.Server.Collab;
using Blok.Server.Documents;
using Blok.Server.Mcp.Core;
using Blok.Server.Mcp.Live;
using Blok.Server.Runtime;
using Blok.Server.Yjs;
using Xunit;

namespace Blok.Server.Mcp.Tests;

/// <summary>A live room's kept export against a full one.</summary>
public sealed class RoomExportTests(BundleFixture fixture) : IClassFixture<BundleFixture>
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

  /// <summary>The same room again after it was removed, or after a restart, has new names, so nothing an engine kept of the old one can answer.</summary>
  [Fact]
  public async Task ARoomMadeAgainGetsItsNewDocument()
  {
    var bundle = new McpBundle(JintBlokRuntime.FromEmbeddedResource(poolSize: 2));

    foreach (var (words, others) in new[] { ("before", "after"), ("after", "before") })
    {
      var room = Room(1);

      room.Transact(transaction => Data(room, "b0")!.Set(transaction, "text", words));
      var held = await new RoomExport().ExportAsync(converter, room, CancellationToken.None);

      // Twice: the second one is answered from what an engine kept.
      for (var time = 0; time < 2; time++)
      {
        var answer = await ReadAsync(bundle, held);

        Assert.Contains(words, answer, StringComparison.Ordinal);
        Assert.DoesNotContain(others, answer, StringComparison.Ordinal);
      }
    }
  }

  /// <summary>A call stopped while it runs replaces the engine, and with it all it kept.</summary>
  [Fact]
  public async Task ADocumentOfAReplacedEngineIsSentAgain()
  {
    IBlokRuntime engines = JintBlokRuntime.FromEmbeddedResource(poolSize: 1);
    var runtime = new ChangeRuntime(engines);
    var bundle = new McpBundle(runtime);
    var held = await new RoomExport().ExportAsync(converter, Room(3), CancellationToken.None);
    var first = await ReadAsync(bundle, held);

    Assert.Equal(first, await ReadAsync(bundle, held));
    var block = """{"type":"paragraph","data":{"text":"words"}}""";
    var longDocument = $$"""{"blocks":[{{string.Join(',', Enumerable.Repeat(block, 20_000))}}]}""";

    // By its memory limit: a time limit could end it before it reached the engine.
    await Assert.ThrowsAsync<BlokDocumentConversionException>(async () =>
        await engines.InvokeAsync("blocksToMarkdown", longDocument, null, 32L * 1024 * 1024));
    var whole = runtime.Whole;

    Assert.Equal(first, await ReadAsync(bundle, held));
    Assert.Equal(whole + 1, runtime.Whole);
  }

  private static async Task<string> ReadAsync(McpBundle bundle, HeldDocument held)
  {
    return McpJson.Write(await bundle.Holding(held).CallAsync("mcpRead", new JsonObject
    {
      ["mcp"] = new JsonObject { ["mode"] = "live", ["write"] = true },
      ["actor"] = new JsonObject { ["id"] = "agent:c", ["name"] = "c", ["kind"] = "agent" },
      ["revision"] = new JsonObject { ["now"] = "l1", ["afterWrite"] = "l2" },
      ["view"] = new JsonObject { ["detail"] = "full" },
    }));
  }

  /// <summary>The root of a long page is long too, so an edit that keeps its order leaves it out.</summary>
  [Fact]
  public async Task AnEditNamesTheRootOnlyWhenABlockMoved()
  {
    var runtime = new ChangeRuntime(JintBlokRuntime.FromEmbeddedResource(poolSize: 1));
    var bundle = new McpBundle(runtime);
    var room = Room(3);
    var kept = new RoomExport();
    var first = await kept.ExportAsync(converter, room, CancellationToken.None);

    await ReadAsync(bundle, first);
    room.Transact(transaction => Data(room, "b1")!.Set(transaction, "text", "typed"));
    var typed = await kept.ExportAsync(converter, room, CancellationToken.None);

    typed.Follow(first);
    Assert.Contains("typed", await ReadAsync(bundle, typed), StringComparison.Ordinal);
    Assert.False(runtime.Change!.AsObject().ContainsKey("root"));
    Assert.Equal("b1", Assert.Single(runtime.Change["changed"]!.AsArray())!["id"]!.GetValue<string>());

    var blocks = typed.Node.DeepClone();
    var list = blocks["blocks"]!.AsArray();
    var last = list[2]!;

    list.RemoveAt(2);
    list.Insert(0, last);
    var moved = HeldDocument.OfRoom(() => blocks.ToJsonString(), [.. list.Select(block => block!.AsObject())], new JsonObject());

    moved.Follow(typed);
    await ReadAsync(bundle, moved);
    Assert.Equal("""["b2","b0","b1"]""", runtime.Change["root"]!.ToJsonString());
    Assert.Equal((2, 1), (runtime.Changes, runtime.Whole));
  }

  /// <summary>A large page's text for each edit makes .NET clean up all its memory during a call.</summary>
  [Fact]
  public async Task AnEditDoesNotWriteTheWholeText()
  {
    var bundle = new McpBundle(JintBlokRuntime.FromEmbeddedResource(poolSize: 1));
    var (room, kept) = (Room(3), new RoomExport());
    var first = await kept.ExportAsync(converter, room, CancellationToken.None);

    await ReadAsync(bundle, first);
    Assert.True(first.IsWritten);
    room.Transact(transaction => Data(room, "b1")!.Set(transaction, "text", "typed"));
    var typed = await kept.ExportAsync(converter, room, CancellationToken.None);

    typed.Follow(first);
    Assert.Contains("typed", await ReadAsync(bundle, typed), StringComparison.Ordinal);
    Assert.False(typed.IsWritten);
    // Written late, it is still the text of its own state.
    room.Transact(transaction => Data(room, "b1")!.Set(transaction, "text", "later"));
    await kept.ExportAsync(converter, room, CancellationToken.None);
    Assert.Contains("typed", typed.Document, StringComparison.Ordinal);
    Assert.DoesNotContain("later", typed.Document, StringComparison.Ordinal);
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

  /// <summary>Counts the calls that sent only what changed.</summary>
  private sealed class ChangeRuntime(IBlokRuntime real) : IBlokRuntime
  {
    internal int Changes { get; private set; }

    internal JsonNode? Change { get; private set; }

    internal int Whole { get; private set; }

    public ValueTask<string> InvokeAsync(string operation, string inputJson, TimeSpan? timeout = null, CancellationToken cancellationToken = default)
    {
      if (inputJson.Contains("\"documentChange\":{", StringComparison.Ordinal))
      {
        Changes++;
        Change = JsonNode.Parse(inputJson)!["documentChange"];
      }
      Whole += inputJson.Contains("\"document\":{", StringComparison.Ordinal) ? 1 : 0;

      return real.InvokeAsync(operation, inputJson, timeout, cancellationToken);
    }
  }

  [Fact]
  public async Task ARoomThatSendsOnlyChangesAnswersAsOneThatSendsEverything()
  {
    var runtime = new ChangeRuntime(fixture.Host.Bundle.Runtime);
    var bundle = new McpBundle(runtime);

    for (var seed = 1; seed <= 12; seed++)
    {
      var random = new Random(seed);
      var (room, person) = (Room(20), new YDoc());
      var waiting = new Queue<byte[]>();
      var kept = new RoomExport();
      HeldDocument? before = null;

      person.ApplyUpdate(room.EncodeStateAsUpdate());
      for (var step = 0; step < 40; step++)
      {
        if (random.Next(4) > 0)
        {
          var own = random.Next(2) == 0;
          var writer = own ? room : person;
          var update = writer.Transact(transaction =>
          {
            for (var writes = random.Next(2); writes >= 0; writes--)
            {
              TypeSomething(random, writer, transaction);
            }
          });

          if (update is not null && own)
          {
            person.ApplyUpdate(update);
          }
          else if (update is not null)
          {
            waiting.Enqueue(update);
          }
        }
        while (waiting.Count > 0 && random.Next(2) == 0)
        {
          room.ApplyUpdate(waiting.Dequeue());
        }
        var held = await kept.ExportAsync(converter, room, CancellationToken.None);

        if (before is not null)
        {
          held.Follow(before);
        }
        before = held;
        // Now and then a state goes by with no call on it.
        if (random.Next(4) == 0)
        {
          continue;
        }
        var operation = random.Next(3) == 0 ? "agentExecute" : "mcpRead";
        var got = await AnswerAsync(bundle.Holding(held), operation, step);
        var want = await AnswerAsync(bundle.Holding(HeldDocument.Of(await converter.ExportAsync(room))), operation, step);

        Assert.Equal((seed, step, want), (seed, step, got));
      }
    }
    Assert.True(runtime.Changes > 100, $"only {runtime.Changes} calls sent changes");
  }

  [Fact]
  public async Task ARoomLetsGoOfTheStatesAnEngineNoLongerNeeds()
  {
    var bundle = new McpBundle(fixture.Host.Bundle.Runtime);
    var (room, kept) = (Room(3), new RoomExport());
    var first = await kept.ExportAsync(converter, room, CancellationToken.None);

    await AnswerAsync(bundle.Holding(first), "mcpRead", 0);
    // No engine gets this one, so the one after it goes on from the first.
    var unread = await kept.ExportAsync(converter, room, CancellationToken.None);
    var last = await kept.ExportAsync(converter, room, CancellationToken.None);

    unread.Follow(first);
    last.Follow(unread);
    Assert.Same(first, last.Base);
    await AnswerAsync(bundle.Holding(last), "mcpRead", 0);
    Assert.Null(last.Base);
  }

  private static async Task<string> AnswerAsync(McpBundle holding, string operation, int step)
  {
    var input = new JsonObject
    {
      ["mcp"] = new JsonObject { ["mode"] = "live", ["write"] = true },
      ["actor"] = new JsonObject { ["id"] = "agent:c", ["name"] = "c", ["kind"] = "agent" },
      ["revision"] = new JsonObject { ["now"] = $"l{step}", ["afterWrite"] = $"l{step + 1}" },
    };

    if (operation == "mcpRead")
    {
      input["view"] = new JsonObject { ["detail"] = "full" };
    }
    else
    {
      input["nextDocumentKey"] = HeldDocument.NewKey();
      input["batch"] = JsonNode.Parse("""{"commands":[{"name":"markdown.export","args":{}}]}""");
    }
    try
    {
      return McpJson.Write(await holding.CallAsync(operation, input, CancellationToken.None));
    }
    catch (Exception error)
    {
      return error.Message;
    }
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
