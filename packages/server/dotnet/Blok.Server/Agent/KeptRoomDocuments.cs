using System.Text.Json.Nodes;
using Blok.Server.Runtime;

namespace Blok.Server.Agent;

/// <summary>
/// Holds the last room documents, oldest first, so a room's next batch sends the key alone.
/// A key is random and never leaves the host, and only its own room and options find it.
/// </summary>
internal sealed class KeptRoomDocuments(IBlokRuntime runtime)
{
  // As KEPT_DOCUMENT_LIMITS in src/view/kept-documents.ts: an engine keeps no more, so more
  // would help nobody.
  internal const int MaxDocuments = 8;
  internal const int MaxSize = 8 * 1024 * 1024;

  private readonly Lock gate = new();
  private readonly List<Kept> list = [];

  // Options are the batch's: they decide how the engine loads the document.
  internal sealed record Kept(string DocId, string Options, string Key, JsonObject Document, int Size);

  internal int Count
  {
    get
    {
      lock (gate)
      {
        return list.Count;
      }
    }
  }

  /// <summary>
  /// Runs a room's batch on <paramref name="document"/>. The document is sent only when the
  /// room's last one was another, or when the engine that runs does not keep it. Also
  /// answers the document after the batch.
  /// </summary>
  internal async ValueTask<(JsonObject Output, JsonObject? After)> ExecuteAsync(
      string docId, JsonObject input, JsonObject? document, CancellationToken cancellationToken)
  {
    var options = Options(input);
    var state = Take(docId, options);
    var known = state is not null && document is not null && Same(state.Document, document);
    var key = known ? state!.Key : NewKey();
    var nextKey = NewKey();
    var (output, size) = (default(JsonObject), 0);

    if (known)
    {
      (output, size) = await InvokeAsync(Wire(input, key, nextKey), cancellationToken);
    }

    if (output is null || IsTrue(output["documentNotKept"]))
    {
      var text = document?.ToJsonString() ?? "null";

      (output, size) = await InvokeAsync(Wire(input, key, nextKey, text), cancellationToken);
      state = document is null ? null : new Kept(docId, options, key, document, text.Length);
    }

    if (IsTrue(output["unchanged"]))
    {
      Put(state);

      return (output, document);
    }

    var after = output["document"] as JsonObject;

    if (after is not null)
    {
      Put(new Kept(docId, options, nextKey, after, size));
    }

    return (output, after);
  }

  /// <summary>
  /// Hands the kept document over: a batch that runs meanwhile sends its own whole, so no
  /// two calls read one JsonObject at once.
  /// </summary>
  internal Kept? Take(string docId, string options)
  {
    lock (gate)
    {
      var found = list.Find(kept => kept.DocId == docId && kept.Options == options);

      if (found is not null)
      {
        list.Remove(found);
      }

      return found;
    }
  }

  internal void Put(Kept? state)
  {
    if (state is null)
    {
      return;
    }

    lock (gate)
    {
      list.RemoveAll(kept => kept.DocId == state.DocId && kept.Options == state.Options);
      list.Add(state);

      while (list.Count > 1 && (list.Count > MaxDocuments || list.Sum(kept => (long)kept.Size) > MaxSize))
      {
        list.RemoveAt(0);
      }
    }
  }

  internal void Forget(string docId)
  {
    lock (gate)
    {
      list.RemoveAll(kept => kept.DocId == docId);
    }
  }

  /// <summary>Compares all but <c>time</c>: a room stamps it on every export, and no batch reads it.</summary>
  internal static bool Same(JsonObject left, JsonObject right)
  {
    try
    {
      return left.Count(IsContent) == right.Count(IsContent)
          && left.Where(IsContent).All(member => right.TryGetPropertyValue(member.Key, out var other) && JsonNode.DeepEquals(member.Value, other));
    }
    catch (Exception error) when (error is ArgumentException or InvalidOperationException)
    {
      // A repeated key or half a character cannot be compared.
      return false;
    }
  }

  private static bool IsContent(KeyValuePair<string, JsonNode?> member) => member.Key != "time";

  private static string NewKey() => Guid.NewGuid().ToString("N");

  private static string Options(JsonObject input) =>
      string.Join(',', input.Where(member => member.Key is not ("batch" or "actor"))
          .Select(member => $"\"{member.Key}\":{member.Value?.ToJsonString() ?? "null"}"));

  private async ValueTask<(JsonObject Output, int Size)> InvokeAsync(string input, CancellationToken cancellationToken)
  {
    var answer = await runtime.InvokeAsync("agentExecute", input, cancellationToken: cancellationToken);

    return (JsonNode.Parse(answer) as JsonObject
        ?? throw new InvalidOperationException("The Blok runtime returned no agent execution."), answer.Length);
  }

  // Joined as text: a JsonNode has one parent, so adding the document would copy all of it.
  private static string Wire(JsonObject input, string key, string nextKey, string? document = null) =>
      $"{input.ToJsonString()[..^1]},\"documentKey\":\"{key}\",\"nextDocumentKey\":\"{nextKey}\"{(document is null ? string.Empty : $",\"document\":{document}")}}}";

  private static bool IsTrue(JsonNode? node) =>
      node is JsonValue value && value.TryGetValue<bool>(out var flag) && flag;
}
