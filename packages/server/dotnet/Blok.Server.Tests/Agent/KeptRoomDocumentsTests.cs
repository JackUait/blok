using System.Text.Json.Nodes;
using Blok.Server.Agent;
using Blok.Server.Collab;
using Blok.Server.Runtime;
using Xunit;

namespace Blok.Server.Tests.Agent;

/// <summary>A room's document goes to the engine once; Go keptdocument_test.go has the same tests.</summary>
public sealed class KeptRoomDocumentsTests
{
  private const string Read = """{"commands":[{"name":"doc.read","args":{}}]}""";

  private static readonly BlokAgentActor Actor = new("agent-cs", "Agent");

  private static string Insert(string text) =>
      $$$"""{"commands":[{"name":"text.insert","args":{"id":"p","at":0,"text":"{{{text}}}"}}]}""";

  private static JsonObject Seed(string text) =>
      JsonNode.Parse($$$"""{"blocks":[{"id":"p","type":"paragraph","data":{"text":"{{{text}}}"}}]}""")!.AsObject();

  /// <summary>
  /// Notes, call by call, whether the document went along. It has its own engine: tests that
  /// share one push each other's documents out.
  /// </summary>
  private sealed class Watched : IBlokRuntime
  {
    internal JintBlokRuntime Inner { get; } = JintBlokRuntime.FromEmbeddedResource(poolSize: 1);

    internal List<string> Sent { get; } = [];

    internal List<string> Keys { get; } = [];

    public ValueTask<string> InvokeAsync(string operation, string inputJson, TimeSpan? timeout = null, CancellationToken cancellationToken = default)
    {
      if (operation == "agentExecute")
      {
        Sent.Add(inputJson.Contains("\"document\":{", StringComparison.Ordinal) ? "whole" : "key");
        Keys.Add(JsonNode.Parse(inputJson)!["documentKey"]!.GetValue<string>());
      }

      return Inner.InvokeAsync(operation, inputJson, timeout, cancellationToken);
    }
  }

  private static async Task<string> RunAsync(AgentRoomForTests room, string batch, BlokAgentOptions? options = null)
  {
    var execution = await room.Executor.ExecuteInRoomAsync(room.DocId, batch, Actor, options);

    return JsonNode.Parse(execution.ResultJson)!["error"]?["code"]?.GetValue<string>() ?? string.Empty;
  }

  private static async Task<string> TextAsync(AgentRoomForTests room) =>
      (await room.ExportAsync())["blocks"]![0]!["data"]!["text"]!.ToJsonString();

  private static AgentRoomForTests Room(Watched runtime) =>
      AgentRoomForTests.Seed($"kept-{Guid.NewGuid():N}", Seed("one"), _ => runtime);

  [Fact]
  public async Task ARoomSendsItsDocumentOnce()
  {
    var runtime = new Watched();
    await using var room = Room(runtime);

    foreach (var batch in new[] { Read, Insert("two "), Read, Insert("three "), Read })
    {
      Assert.Equal(string.Empty, await RunAsync(room, batch));
    }

    Assert.Equal(["whole", "key", "key", "key", "key"], runtime.Sent);
    Assert.Contains("three two one", await TextAsync(room));
  }

  [Fact]
  public async Task ARoomSendsADocumentAPersonChanged()
  {
    var runtime = new Watched();
    await using var room = Room(runtime);

    await RunAsync(room, Insert("two "));
    Assert.Equal(CollabEditStatus.Applied, (await room.Manager.EditAsync(room.DocId,
        [new CollabEditOp.Update("p", new JsonObject { ["text"] = "Peer" })], Guid.NewGuid().ToString("N"),
        System.Security.Cryptography.SHA256.HashData(Guid.NewGuid().ToByteArray()), "human-2")).Status);
    await RunAsync(room, Insert("three "));

    Assert.Equal(["whole", "whole"], runtime.Sent);
    Assert.Contains("three Peer", await TextAsync(room));
  }

  [Fact]
  public async Task ARoomSendsItsDocumentAgainForOtherOptions()
  {
    var runtime = new Watched();
    await using var room = Room(runtime);

    await RunAsync(room, Read);
    await RunAsync(room, Read, new BlokAgentOptions { BuiltInComments = false });

    Assert.Equal(["whole", "whole"], runtime.Sent);
  }

  [Fact]
  public async Task SendsTheDocumentToAnEngineThatDroppedIt()
  {
    var runtime = new Watched();
    await using var room = Room(runtime);

    await RunAsync(room, Read);

    // The bundle keeps eight documents, whoever sent them.
    for (var i = 0; i < 9; i++)
    {
      await runtime.Inner.InvokeAsync("agentExecute",
          $$$"""{"runtime":"csharp-live","actor":{"kind":"agent","id":"a","name":"A"},"batch":{{{Read}}},"documentKey":"other-{{{i}}}","document":{{{Seed("one").ToJsonString()}}}}""");
    }

    Assert.Equal(string.Empty, await RunAsync(room, Insert("two ")));
    Assert.Equal(["whole", "key", "whole"], runtime.Sent);
    Assert.Contains("two one", await TextAsync(room));
  }

  // The room holds the undo steps; a kept document brings none along.
  [Fact]
  public async Task AKeptRoomDocumentCarriesNoSteps()
  {
    var runtime = new Watched();
    await using var room = Room(runtime);

    await RunAsync(room, Insert("two "));
    var code = await RunAsync(room, """{"commands":[{"name":"history.undo","args":{}},{"name":"text.insert","args":{"id":"p","at":0,"text":"x"}}]}""");

    Assert.NotEqual(string.Empty, code);
    Assert.Contains("two one", await TextAsync(room));
  }

  // Two rooms with equal documents never share a key.
  [Fact]
  public async Task EqualDocumentsInTwoRoomsStayApart()
  {
    var runtime = new Watched();
    var kept = new KeptRoomDocuments(runtime);
    var input = new JsonObject
    {
      ["runtime"] = "csharp-live",
      ["batch"] = JsonNode.Parse(Read),
      ["actor"] = new JsonObject { ["kind"] = "agent", ["id"] = "a", ["name"] = "A" },
    };

    foreach (var docId in new[] { "d", "e", "d", "e" })
    {
      await kept.ExecuteAsync(docId, input, Seed("one"), CancellationToken.None);
    }

    Assert.Equal(["whole", "whole", "key", "key"], runtime.Sent);
    Assert.Equal(2, runtime.Keys.Distinct().Count());
    Assert.Equal(runtime.Keys[0], runtime.Keys[2]);
  }

  // Agents share the room's document, but each signs its own write.
  [Fact]
  public async Task ASecondAgentWritesUnderItsOwnName()
  {
    var runtime = new Watched();
    await using var room = Room(runtime);

    await RunAsync(room, Insert("two "));
    await room.Executor.ExecuteInRoomAsync(room.DocId, Insert("three "), new BlokAgentActor("agent-2", "Second"));

    Assert.Equal(["whole", "key"], runtime.Sent);
    Assert.Equal("agent-2", (await room.ExportAsync())["blocks"]![0]!["lastEditedBy"]!.GetValue<string>());
  }

  [Theory]
  [InlineData("""{"blocks":[{"data":{"text":"\u003Cb\u003E\u00e9"},"id":"p"}],"time":2}""", true)]
  [InlineData("""{"blocks":[{"data":{"text":"<b>e"},"id":"p"}]}""", false)]
  [InlineData("""{"blocks":[]}""", false)]
  [InlineData("""{"blocks":[{"id":"p","data":{"text":"<b>é"}}],"title":"t"}""", false)]
  public void SameSkipsTimeAndKeyOrder(string other, bool same) =>
      Assert.Equal(same, KeptRoomDocuments.Same(
          JsonNode.Parse("""{"time":1,"blocks":[{"id":"p","data":{"text":"<b>é"}}]}""")!.AsObject(),
          JsonNode.Parse(other)!.AsObject()));

  [Theory]
  [InlineData("""{"a":1,"a":1}""", """{"a":1,"b":2}""")]
  [InlineData("""{"b":2,"a":1,"a":1}""", """{"a":1,"b":2,"c":3}""")]
  [InlineData("""{"a":1,"b":2}""", """{"b":2,"a":2}""")]
  public void SameGivesEveryKeyItsOwnPartner(string left, string right)
  {
    foreach (var (one, two) in new[] { (left, right), (right, left), ($"{{\"data\":{left}}}", $"{{\"data\":{right}}}"), ($"{{\"data\":{right}}}", $"{{\"data\":{left}}}") })
    {
      Assert.False(KeptRoomDocuments.Same(JsonNode.Parse(one)!.AsObject(), JsonNode.Parse(two)!.AsObject()));
    }
  }

  [Fact]
  public void SameComparesManyKeysInReverseOrder()
  {
    var members = Enumerable.Range(0, 20_000).Select(i => $"\"key{i}\":{i}").ToArray();
    var left = string.Join(',', members);
    var right = string.Join(',', members.Reverse());

    Assert.True(KeptRoomDocuments.Same(JsonNode.Parse($"{{{left}}}")!.AsObject(), JsonNode.Parse($"{{{right}}}")!.AsObject()));
    Assert.True(KeptRoomDocuments.Same(
        JsonNode.Parse($"{{\"data\":{{{left}}}}}")!.AsObject(), JsonNode.Parse($"{{\"data\":{{{right}}}}}")!.AsObject()));
  }

  [Fact]
  public void KeepsNoMoreThanAnEngine()
  {
    var kept = new KeptRoomDocuments(new Watched());

    for (var i = 0; i < 10; i++)
    {
      kept.Put(new($"d{i}", "", "k", [], 1));
    }

    Assert.Equal(KeptRoomDocuments.MaxDocuments, kept.Count);
    Assert.Null(kept.Take("d1", ""));

    kept.Put(new("big", "", "k", [], KeptRoomDocuments.MaxSize + 1));
    Assert.Equal(1, kept.Count);

    kept.Forget("big");
    Assert.Equal(0, kept.Count);
  }
}
