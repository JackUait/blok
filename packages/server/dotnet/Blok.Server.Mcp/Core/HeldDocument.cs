using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace Blok.Server.Mcp.Core;

/// <summary>
/// One state of a stored handle's document with its undo steps, as JSON text. An engine keeps the
/// states it worked on under their key, so a call sends the key, and the document only to an engine
/// that does not hold it (<see cref="McpBundle.Holding"/>). It never changes: a write makes another one.
/// </summary>
internal sealed class HeldDocument
{
  private readonly Lazy<string> document;
  private JsonNode? node;
  private IReadOnlyList<JsonObject>? blocks;
  private int length;

  private HeldDocument(string key, string document, HeldHistory history)
      : this(key, new Lazy<string>(document), history)
  {
  }

  private HeldDocument(string key, Lazy<string> document, HeldHistory history)
  {
    this.document = document;
    Key = key;
    History = history;
  }

  internal string Key { get; }

  /// <summary>The state this one adds an "other" step to: an engine that holds that one needs no document.</summary>
  internal string? From { get; private init; }

  /// <summary>Set once an engine got the document. Before that no engine can hold it, unless it has <see cref="From"/>.</summary>
  internal bool Sent { get; set; }

  /// <summary>Ends when an engine has read the document ahead of the first call (<see cref="McpBundle.Prepare"/>).</summary>
  internal Task Ready { get; set; } = Task.CompletedTask;

  /// <summary>
  /// The state of a live room that an engine got last, null once it has this one: such an engine needs
  /// only what changed since.
  /// </summary>
  internal HeldDocument? Base { get; private set; }

  internal string Document => document.Value;

  /// <summary>Whether something needed the text yet.</summary>
  internal bool IsWritten => document.IsValueCreated;

  /// <summary>About how long the text is, without writing it.</summary>
  internal int Length => IsWritten ? Document.Length : length;

  internal HeldHistory History { get; }

  /// <summary>The document to read from. Never write to it.</summary>
  internal JsonNode Node => node ??= McpJson.Parse(Document) ?? new JsonObject();

  /// <summary>The members of a live room's document but its blocks. Never write to them.</summary>
  internal JsonObject? Page { get; private init; }

  /// <summary>The document's blocks to read from. Never write to them.</summary>
  internal IReadOnlyList<JsonObject> Blocks => blocks ??= [.. (Node["blocks"] as JsonArray ?? []).OfType<JsonObject>()];

  internal static string NewKey()
  {
    return Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
  }

  internal static HeldDocument Of(JsonNode document, JsonNode? history = null)
  {
    return new HeldDocument(NewKey(), McpJson.Write(document), new HeldHistory(McpJson.Write(history ?? new JsonObject())));
  }

  /// <param name="document">The document's text.</param>
  internal static HeldDocument Of(string document)
  {
    return new HeldDocument(NewKey(), document, new HeldHistory("{}"));
  }

  /// <summary>
  /// A state of a live room. Its text is written when an engine needs all of it: a string that large for
  /// each edit makes .NET clean up all its memory, and a call at that moment takes 150 ms.
  /// </summary>
  /// <param name="write">Writes the document's text.</param>
  /// <param name="blocks">Its blocks.</param>
  /// <param name="page">Its other members.</param>
  /// <param name="length">About how long its text is.</param>
  internal static HeldDocument OfRoom(Func<string> write, IReadOnlyList<JsonObject> blocks, JsonObject page, int length = 0)
  {
    return new HeldDocument(NewKey(), new Lazy<string>(write), new HeldHistory("{}")) { blocks = blocks, Page = page, length = length };
  }

  /// <summary>Notes the state of the room before this one.</summary>
  internal void Follow(HeldDocument before)
  {
    // While an engine still reads that one, it is a base soon.
    Base = before.Sent || !before.Ready.IsCompleted ? before : before.Base;
  }

  /// <summary>Notes that an engine holds this document.</summary>
  internal void WasSent()
  {
    Sent = true;
    Base = null;
  }

  internal static HeldDocument Known(string key, string document, string history)
  {
    return new HeldDocument(key, document, new HeldHistory(history)) { Sent = true };
  }

  /// <summary>
  /// Marks a batch that wrote only another document in the undo steps, so history.undo answers
  /// UNDO_OTHER_DOCUMENT.
  /// </summary>
  internal HeldDocument WithOtherStep(string revision)
  {
    return new HeldDocument(NewKey(), document, History.WithOtherStep(revision)) { From = Key, Sent = Sent, length = length };
  }

  /// <summary>The state a batch left, under the key the call gave for it.</summary>
  internal HeldDocument After(HeldAnswer answer, string nextKey)
  {
    if (answer.Document is null)
    {
      return this;
    }
    var history = answer.HistorySteps is { } names
        ? History.After(names, Document)
        : new HeldHistory(answer.History ?? "{}");

    return new HeldDocument(nextKey, answer.Document, history) { Sent = true };
  }

  /// <summary>The same document, under the key an engine keeps it by.</summary>
  internal HeldDocument Named(string key)
  {
    return new HeldDocument(key, document, History) { Sent = true, blocks = blocks, Page = Page, length = length };
  }

  /// <summary>
  /// The text a save writes, as the bundle's documentTextOf: the document is JSON.stringify's text,
  /// so indenting it gives JSON.stringify(document, null, 2).
  /// </summary>
  internal string TextFor(string form)
  {
    return form == "file" ? McpJson.Indent(Document) + "\n" : Document;
  }
}

/// <summary>agentExecute's answer about the document, as JSON text. A null document is unchanged.</summary>
internal sealed record HeldAnswer(string? Document, string? History, JsonObject? HistorySteps);

/// <summary>
/// Undo and redo steps, {past, future, lost?, revision}. The text is read into steps only when a
/// step is added.
/// </summary>
internal sealed class HeldHistory
{
  private const string Other = "\"other\"";

  private string? text;
  private List<string> past = [];
  private List<string> future = [];
  private bool lost;
  private string? revision;

  internal HeldHistory(string text)
  {
    this.text = text;
  }

  private HeldHistory(List<string> past, List<string> future, bool lost, string? revision)
  {
    this.past = past;
    this.future = future;
    this.lost = lost;
    this.revision = revision;
  }

  private bool IsRead { get; set; }

  internal string Text => text ??= Write();

  internal HeldHistory WithOtherStep(string newRevision)
  {
    Read();

    return new HeldHistory([.. past, Other], future, lost, revision ?? newRevision) { IsRead = true };
  }

  /// <summary>The steps the bundle named (src/view/kept-documents.ts StepNames), taken from these and the document before.</summary>
  internal HeldHistory After(JsonObject names, string before)
  {
    Read();

    return new HeldHistory(
        Named(names["past"], before), Named(names["future"], before), McpJson.Bool(names["lost"]) == true, McpJson.Write(names["revision"]))
    {
      IsRead = true,
    };
  }

  private List<string> Named(JsonNode? names, string before)
  {
    return [.. (names as JsonArray ?? []).Select(name => Step(name, before))];
  }

  private string Step(JsonNode? name, string before)
  {
    return McpJson.String(name) switch
    {
      "before" => before,
      "other" => Other,
      _ when At(past, name, "past") is { } step => step,
      _ when At(future, name, "future") is { } step => step,
      _ => throw new InvalidOperationException("blok-mcp: the bundle named an undo step this handle does not hold."),
    };
  }

  private static string? At(List<string> steps, JsonNode? name, string list)
  {
    return name is JsonObject place && McpJson.Number(place[list]) is { } at && at >= 0 && at < steps.Count ? steps[(int)at] : null;
  }

  private void Read()
  {
    if (IsRead || text is null)
    {
      return;
    }
    var members = McpJson.Parse(text) as JsonObject ?? [];

    past = Texts(members["past"]);
    future = Texts(members["future"]);
    lost = McpJson.Bool(members["lost"]) == true;
    revision = members["revision"] is { } carried ? McpJson.Write(carried) : null;
    IsRead = true;
  }

  private static List<string> Texts(JsonNode? steps)
  {
    return [.. (steps as JsonArray ?? []).Select(McpJson.Write)];
  }

  private string Write()
  {
    var written = new StringBuilder("{\"past\":[").AppendJoin(',', past).Append("],\"future\":[").AppendJoin(',', future).Append(']');

    if (lost)
    {
      written.Append(",\"lost\":true");
    }
    if (revision is not null)
    {
      written.Append(",\"revision\":").Append(revision);
    }

    return written.Append('}').ToString();
  }
}

/// <summary>
/// Finds the state of a handle that a shared store brings back: the record holds no key, so it is
/// found by its text.
/// </summary>
internal sealed class HeldKeys
{
  private const int Most = 64;

  private readonly Lock gate = new();
  private readonly Queue<string> order = new();
  private readonly Dictionary<string, string> keys = [];

  internal void Remember(HeldDocument held)
  {
    if (!held.Sent)
    {
      return;
    }
    var name = Name(held.Document, held.History.Text);

    lock (gate)
    {
      if (!keys.ContainsKey(name))
      {
        order.Enqueue(name);
      }
      keys[name] = held.Key;
      if (order.Count > Most)
      {
        keys.Remove(order.Dequeue());
      }
    }
  }

  internal HeldDocument Restore(JsonNode document, JsonNode history)
  {
    var fresh = HeldDocument.Of(document, history);

    lock (gate)
    {
      return keys.TryGetValue(Name(fresh.Document, fresh.History.Text), out var key)
          ? HeldDocument.Known(key, fresh.Document, fresh.History.Text)
          : fresh;
    }
  }

  private static string Name(string document, string history)
  {
    return Hash(document) + Hash(history);
  }

  private static string Hash(string text)
  {
    return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(text)));
  }
}
