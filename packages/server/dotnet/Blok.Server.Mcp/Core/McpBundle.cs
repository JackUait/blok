using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Blok.Server.Mcp.Live;
using Blok.Server.Runtime;

namespace Blok.Server.Mcp.Core;

/// <summary>The runtime bundle's mcp* operations: all pure MCP logic runs there.</summary>
internal sealed class McpBundle(IBlokRuntime runtime, long? allocationBudgetBytes = null)
{
  // Agent batches on a cold JIT can pass the runtime's 10 s default.
  private static readonly TimeSpan CallTimeout = TimeSpan.FromSeconds(60);

  // The operations a stored handle's document goes to.
  private static readonly HashSet<string> OnDocument = ["agentExecute", "agentPagesNeeded", "agentPlanHost", "mcpRead", "mcpDescribe"];

  private HeldDocument? held;

  internal IBlokRuntime Runtime => runtime;

  /// <summary>The kept documents of handles a shared store holds.</summary>
  internal HeldKeys HeldKeys { get; private init; } = new();

  /// <summary>What the last agentExecute on the held document left of it.</summary>
  internal HeldAnswer HeldAnswer { get; private set; } = new(null, null, null);

  /// <summary>This bundle for one call on a held document: an operation on a document that is given none gets this one.</summary>
  internal McpBundle Holding(HeldDocument document)
  {
    return new McpBundle(runtime, allocationBudgetBytes) { held = document, HeldKeys = HeldKeys };
  }

  internal async Task<JsonObject> CallAsync(string operation, JsonObject input, CancellationToken cancellationToken = default)
  {
    if (held is not null && OnDocument.Contains(operation) && !input.ContainsKey("document"))
    {
      return await CallHeldAsync(held, operation, input, cancellationToken);
    }
    var text = await runtime.InvokeAsync(operation, EngineNumbers(operation, McpJson.Write(input)), CallTimeout, allocationBudgetBytes, cancellationToken);

    return McpJson.Parse(text) as JsonObject
        ?? throw new InvalidOperationException($"The runtime answered {operation} with a value that is not an object.");
  }

  // The bundle's answer from an engine that does not hold the named document (src/view/server-runtime.ts).
  private const string DocumentNotKept = "{\"documentNotKept\":true}";

  private async Task<JsonObject> CallHeldAsync(HeldDocument document, string operation, JsonObject input, CancellationToken cancellationToken)
  {
    await document.Ready.WaitAsync(cancellationToken);
    var rest = McpJson.Write(input)[1..];
    var named = $"{{\"documentKey\":\"{document.Key}\",";

    var from = document.Sent
        ? document.From is null ? string.Empty : $"\"documentFrom\":\"{document.From}\","
        : await ChangeForEngineAsync(document, cancellationToken);
    string?[] names = [document.Key, document.From, document.Base?.Key, McpJson.String(input["nextDocumentKey"])];
    string[] documents = [.. names.OfType<string>()];

    string Whole() => $"{named}\"document\":{document.Document},\"history\":{document.History.Text},{rest}";

    while (true)
    {
      if (from is not null)
      {
        var answer = await CallOnAsync(documents, operation, named + from + rest, cancellationToken);

        if (answer != DocumentNotKept)
        {
          document.WasSent();

          return ReadHeld(operation, answer);
        }
      }
      var brought = await BringAsync(documents, operation, document.Length, Whole, CancellationToken.None, cancellationToken);

      if (brought != JintBlokRuntime.DocumentKept)
      {
        document.WasSent();

        return ReadHeld(operation, brought);
      }
      // Another call brought it while this one waited.
      from = string.Empty;
    }
  }

  /// <summary>
  /// What another person changed since the base, as input members. Null when no engine holds the base, or
  /// when most of the document changed.
  /// </summary>
  private static async Task<string?> ChangeForEngineAsync(HeldDocument document, CancellationToken cancellationToken)
  {
    if (document.Base is not { } known || document.Page is not { } page)
    {
      return null;
    }
    await known.Ready.WaitAsync(cancellationToken);
    if (!known.Sent)
    {
      return null;
    }
    var change = StepChange.InPlace(known.Blocks, document.Blocks, page) ?? StepChange.Between(known.Blocks, document.Blocks, page);

    return ((JsonArray)change["changed"]!).Count > document.Blocks.Count / 2
        ? null
        : $"\"documentFrom\":\"{known.Key}\",\"documentChange\":{McpJson.Write(change)},";
  }

  /// <summary>
  /// Lets an engine read the document before the first call on it, which then waits for no more than
  /// what is left. A failure is that call's to report.
  /// </summary>
  /// <param name="document">The document.</param>
  /// <param name="flags">The input's mcp object.</param>
  /// <param name="read">The read's place, given back here.</param>
  /// <param name="gone">Nobody will call on the document: a read that waits for an engine ends.</param>
  internal void Prepare(HeldDocument document, JsonObject flags, ReadAhead read, CancellationToken gone)
  {
    if (document.Sent || !document.Ready.IsCompleted)
    {
      read.Place.Dispose();

      return;
    }
    document.Ready = Task.Run(async () =>
    {
      using var place = read.Place;

      try
      {
        const string Operation = "agentKeepDocument";
        string Input() => $"{{\"documentKey\":\"{document.Key}\",\"mcp\":{McpJson.Write(flags)},\"document\":{document.Document}}}";

        await BringAsync([document.Key], Operation, document.Length, Input, gone, read.Stopping);
        document.WasSent();
      }
      catch (Exception)
      {
        // The first call sends the document itself.
      }
    }, CancellationToken.None);
  }

  // The document and its steps stay text: only the engine reads them.
  private JsonObject ReadHeld(string operation, string text)
  {
    var answer = McpJson.ParseMembers(text, ["document", "history"], out var texts)
        ?? throw new InvalidOperationException($"The runtime answered {operation} with a value that is not an object.");

    answer.Remove("historySteps", out var steps);
    HeldAnswer = new HeldAnswer(texts.GetValueOrDefault("document"), texts.GetValueOrDefault("history"), steps as JsonObject);

    return answer;
  }

  // On the engine that holds one of these documents, if it is free.
  private async Task<string> CallOnAsync(string[] documents, string operation, string inputJson, CancellationToken cancellationToken)
  {
    return await runtime.InvokeUntilAsync(
        operation, EngineNumbers(operation, inputJson), CallTimeout, allocationBudgetBytes, documents, brings: false, CancellationToken.None, cancellationToken);
  }

  // The document is written out once an engine needs it.
  private async Task<string> BringAsync(string[] documents, string operation, int length, Func<string> write, CancellationToken gone, CancellationToken cancellationToken)
  {
    return await runtime.BringUntilAsync(
        operation, length, () => EngineNumbers(operation, write()), CallTimeout, allocationBudgetBytes, documents, gone, cancellationToken);
  }

  internal async Task<string> CallTextAsync(string operation, string inputJson, CancellationToken cancellationToken = default)
  {
    return await runtime.InvokeAsync(operation, EngineNumbers(operation, inputJson), CallTimeout, allocationBudgetBytes, cancellationToken);
  }

  // What a number past double crosses to mcpCheckCall as, as in Rust (lenient.rs): Jint reads
  // 1e400 as Infinity, and the step it answers would carry that as null. Every other op gets
  // 1e400 back, which Jint reads as Infinity, as Node's JSON.parse does.
  private const string OverflowStandIn = "1.2345e+308";

  internal static string EngineNumbers(string operation, string text)
  {
    StringBuilder? output = null;
    var last = 0;
    var inString = false;

    for (var at = 0; at < text.Length; at++)
    {
      var c = text[at];

      if (inString)
      {
        if (c == '\\')
        {
          at++;
        }
        else if (c == '"')
        {
          inString = false;
        }
        continue;
      }
      if (c == '"')
      {
        inString = true;
        continue;
      }
      if (c != '-' && !char.IsAsciiDigit(c))
      {
        continue;
      }
      var end = at + 1;

      while (end < text.Length && (char.IsAsciiDigit(text[end]) || text[end] is '.' or 'e' or 'E' or '+' or '-'))
      {
        end++;
      }
      var token = text[at..end];
      var negative = token[0] == '-';
      var swapped = operation == "mcpCheckCall"
          ? Overflows(token) ? (negative ? "-" : string.Empty) + OverflowStandIn : null
          : token == OverflowStandIn ? "1e400" : token == "-" + OverflowStandIn ? "-1e400" : null;

      if (swapped is not null)
      {
        output ??= new StringBuilder(text.Length);
        output.Append(text, last, at - last).Append(swapped);
        last = end;
      }
      at = end - 1;
    }

    return output is null ? text : output.Append(text, last, text.Length - last).ToString();
  }

  private static bool Overflows(string token)
  {
    return double.TryParse(token, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var value)
        && double.IsInfinity(value);
  }
}

internal static partial class McpJson
{
  // Raw UTF-8 like JSON.stringify; the default encoder escapes ', <, > and non-ASCII.
  internal static readonly JsonSerializerOptions Raw = new()
  {
    Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    MaxDepth = MaxDepth,
  };

  // Documents nest past System.Text.Json's default of 64.
  private const int MaxDepth = 1000;

  private static readonly JsonDocumentOptions ReadOptions = new() { MaxDepth = MaxDepth };

  /// <summary>
  /// Parses JSON text as JSON.parse does: a repeated key keeps its last value, at its first
  /// key's place. Throws <see cref="JsonException"/> for anything JSON.parse refuses.
  /// </summary>
  internal static JsonNode? Parse(string text)
  {
    // JsonNode.Parse would throw on a repeated key only when the object is first read.
    using var document = JsonDocument.Parse(text, ReadOptions);

    return NodeOf(document.RootElement);
  }

  /// <summary>Parses an object, keeping the named members as the text they are. Null when it is no object.</summary>
  internal static JsonObject? ParseMembers(string text, string[] asText, out Dictionary<string, string> texts)
  {
    using var document = JsonDocument.Parse(text, ReadOptions);

    texts = [];
    if (document.RootElement.ValueKind != JsonValueKind.Object)
    {
      return null;
    }
    var members = new JsonObject();

    foreach (var property in document.RootElement.EnumerateObject())
    {
      if (asText.Contains(property.Name))
      {
        texts[property.Name] = property.Value.GetRawText();
      }
      else
      {
        members[property.Name] = NodeOf(property.Value);
      }
    }

    return members;
  }

  /// <summary>Each item of a list as the text it is. Null when it is no list.</summary>
  internal static List<string>? ItemTexts(string text)
  {
    using var document = JsonDocument.Parse(text, ReadOptions);

    return document.RootElement.ValueKind == JsonValueKind.Array
        ? [.. document.RootElement.EnumerateArray().Select(item => item.GetRawText())]
        : null;
  }

  // MAX_JSON_DEPTH (src/shared/mcp/wire-json.ts).
  private static readonly JsonDocumentOptions ReadDocument = new() { MaxDepth = 48 };

  /// <summary>
  /// A file's listed title as titleOfText reads it (src/shared/mcp/files.ts), null for none.
  /// False is a text for the bundle to judge.
  /// </summary>
  internal static bool TryReadTitle(string text, out string? title)
  {
    title = null;
    try
    {
      using var document = JsonDocument.Parse(text, ReadDocument);

      // The last of repeated keys, as in JSON.parse.
      if (document.RootElement.ValueKind == JsonValueKind.Object
          && document.RootElement.TryGetProperty("title", out var named) && named.ValueKind == JsonValueKind.String)
      {
        title = named.GetString();
      }

      return true;
    }
    catch (Exception error) when (error is JsonException or InvalidOperationException)
    {
      return false;
    }
  }

  /// <summary>
  /// parseDocumentText (src/shared/mcp/files.ts) for a text it takes unchanged. Null is a text for
  /// the bundle: one it refuses, or one it may have to repair.
  /// </summary>
  internal static string? PlainDocument(string text)
  {
    try
    {
      using var document = JsonDocument.Parse(text, ReadDocument);

      return document.RootElement.ValueKind == JsonValueKind.Object
          && document.RootElement.TryGetProperty("blocks", out var blocks) && blocks.ValueKind == JsonValueKind.Array
          ? Compacted(text)
          : null;
    }
    catch (JsonException)
    {
      return null;
    }
  }

  // No number of this many digits is past double.
  private const int LongestPlainNumber = 300;

  // Valid JSON without its whitespace. Null for a surrogate escape, and for a number that may be
  // past double: the bundle repairs the one and saves the other as null.
  private static string? Compacted(string text)
  {
    var output = new System.Text.StringBuilder(text.Length);
    var kept = 0;
    var digits = 0;

    for (var at = 0; at < text.Length; at++)
    {
      var c = text[at];

      switch (c)
      {
        case '"':
          for (at++; text[at] != '"'; at++)
          {
            if (text[at] == '\\' && text[++at] == 'u' && text[at + 1] is 'd' or 'D')
            {
              return null;
            }
          }
          break;
        case ' ' or '\n' or '\r' or '\t':
          output.Append(text, kept, at - kept);
          kept = at + 1;
          break;
        case 'e' or 'E' when digits > 0:
          return null;
      }
      digits = char.IsAsciiDigit(c) ? digits + 1 : 0;
      if (digits > LongestPlainNumber)
      {
        return null;
      }
    }

    return output.Append(text, kept, text.Length - kept).ToString();
  }

  /// <summary>JSON.stringify's compact text as JSON.stringify(value, null, 2) writes it.</summary>
  internal static string Indent(string compact)
  {
    var text = new System.Text.StringBuilder(compact.Length * 2);
    var depth = 0;

    for (var at = 0; at < compact.Length; at++)
    {
      var c = compact[at];

      switch (c)
      {
        case '"':
          var end = at + 1;

          while (compact[end] != '"')
          {
            end += compact[end] == '\\' ? 2 : 1;
          }
          text.Append(compact, at, end + 1 - at);
          at = end;
          break;
        case '{' or '[' when compact[at + 1] is '}' or ']':
          text.Append(c).Append(compact[++at]);
          break;
        case '{' or '[':
          text.Append(c).Append('\n').Append(' ', ++depth * 2);
          break;
        case '}' or ']':
          text.Append('\n').Append(' ', --depth * 2).Append(c);
          break;
        case ',':
          text.Append(",\n").Append(' ', depth * 2);
          break;
        case ':':
          text.Append(": ");
          break;
        default:
          text.Append(c);
          break;
      }
    }

    return text.ToString();
  }

  private static JsonNode? NodeOf(JsonElement element)
  {
    switch (element.ValueKind)
    {
      case JsonValueKind.Object:
        var node = new JsonObject();

        foreach (var property in element.EnumerateObject())
        {
          node[property.Name] = NodeOf(property.Value);
        }

        return node;
      case JsonValueKind.Array:
        var list = new JsonArray();

        foreach (var item in element.EnumerateArray())
        {
          list.Add(NodeOf(item));
        }

        return list;
      case JsonValueKind.Null:
        return null;
      case JsonValueKind.True:
        return JsonValue.Create(true);
      case JsonValueKind.False:
        return JsonValue.Create(false);
      case JsonValueKind.String:
        return JsonValue.Create(TryString(element, out var text) ? text : Unescape(element.GetRawText()));
      default:
        // A clone outlives the document and keeps the number's text.
        return JsonValue.Create(element.Clone());
    }
  }

  /// <summary>Whether JSON text may hold a \\uD800-\\uDFFF escape (a pair also counts).</summary>
  internal static bool HasLoneSurrogateEscape(string text)
  {
    return SurrogateEscape().IsMatch(text);
  }

  [System.Text.RegularExpressions.GeneratedRegex(@"\\[uU][dD][89a-fA-F]", System.Text.RegularExpressions.RegexOptions.CultureInvariant)]
  private static partial System.Text.RegularExpressions.Regex SurrogateEscape();

  private static bool TryString(JsonElement element, out string? value)
  {
    try
    {
      value = element.GetString();

      return true;
    }
    catch (InvalidOperationException)
    {
      // A lone surrogate escape, which System.Text.Json will not read.
      value = null;

      return false;
    }
  }

  // A JSON string token as JSON.parse reads it, each lone surrogate as U+FFFD.
  private static string Unescape(string token)
  {
    var text = UnescapeExact(token);
    var clean = new System.Text.StringBuilder(text.Length);

    for (var at = 0; at < text.Length; at++)
    {
      if (char.IsHighSurrogate(text[at]) && at + 1 < text.Length && char.IsLowSurrogate(text[at + 1]))
      {
        clean.Append(text[at]).Append(text[++at]);
      }
      else
      {
        clean.Append(char.IsSurrogate(text[at]) ? '\uFFFD' : text[at]);
      }
    }

    return clean.ToString();
  }

  /// <summary>A JSON string token exactly as JSON.parse reads it: a lone surrogate escape stays a lone surrogate.</summary>
  internal static string UnescapeExact(string token)
  {
    var units = new System.Text.StringBuilder(token.Length);

    for (var at = 1; at < token.Length - 1; at++)
    {
      var c = token[at];

      if (c != '\\')
      {
        units.Append(c);
        continue;
      }
      var escape = token[++at];

      units.Append(escape switch
      {
        'b' => '\b',
        'f' => '\f',
        'n' => '\n',
        'r' => '\r',
        't' => '\t',
        'u' => (char)Convert.ToUInt16(token.Substring(at + 1, 4), 16),
        _ => escape,
      });
      if (escape == 'u')
      {
        at += 4;
      }
    }

    return units.ToString();
  }

  /// <summary>JSON text with JSON.stringify's bytes; a lone surrogate becomes U+FFFD.</summary>
  internal static string Write(JsonNode? node)
  {
    var text = new System.Text.StringBuilder();

    WriteTo(text, node);

    return text.ToString();
  }

  internal static void WriteTo(System.Text.StringBuilder text, JsonNode? node)
  {
    switch (node)
    {
      case null:
        text.Append("null");
        break;
      case JsonObject members:
        text.Append('{');
        var first = true;

        foreach (var (name, value) in members)
        {
          if (!first)
          {
            text.Append(',');
          }
          first = false;
          Quote(text, name);
          text.Append(':');
          WriteTo(text, value);
        }
        text.Append('}');
        break;
      case JsonArray items:
        text.Append('[');
        for (var at = 0; at < items.Count; at++)
        {
          if (at > 0)
          {
            text.Append(',');
          }
          WriteTo(text, items[at]);
        }
        text.Append(']');
        break;
      default:
        var kind = node.GetValueKind();

        if (kind == JsonValueKind.String)
        {
          Quote(text, String(node)!);
        }
        else if (kind is JsonValueKind.Object or JsonValueKind.Array)
        {
          // A JsonValue over an element that holds an object or array.
          WriteTo(text, Parse(node.ToJsonString()));
        }
        else
        {
          // Numbers keep their text; true, false and null have one spelling.
          text.Append(node.ToJsonString(Raw));
        }
        break;
    }
  }

  // JSON.stringify's escapes: " and \, the short forms, other controls as lower-case \u00xx.
  internal static void Quote(System.Text.StringBuilder text, string value)
  {
    text.Append('"');
    for (var at = 0; at < value.Length; at++)
    {
      var c = value[at];

      switch (c)
      {
        case '"':
          text.Append("\\\"");
          break;
        case '\\':
          text.Append("\\\\");
          break;
        case '\b':
          text.Append("\\b");
          break;
        case '\f':
          text.Append("\\f");
          break;
        case '\n':
          text.Append("\\n");
          break;
        case '\r':
          text.Append("\\r");
          break;
        case '\t':
          text.Append("\\t");
          break;
        default:
          if (c < ' ')
          {
            text.Append("\\u00").Append(((int)c).ToString("x2", System.Globalization.CultureInfo.InvariantCulture));
          }
          else if (char.IsHighSurrogate(c) && at + 1 < value.Length && char.IsLowSurrogate(value[at + 1]))
          {
            text.Append(c).Append(value[++at]);
          }
          else if (char.IsSurrogate(c))
          {
            text.Append('\uFFFD');
          }
          else
          {
            text.Append(c);
          }
          break;
      }
    }
    text.Append('"');
  }

  internal static JsonNode? Clone(JsonNode? node)
  {
    return node?.DeepClone();
  }

  internal static string? String(JsonNode? node)
  {
    return node is JsonValue value && value.TryGetValue<string>(out var text) ? text : null;
  }

  internal static bool? Bool(JsonNode? node)
  {
    return node is JsonValue value && value.TryGetValue<bool>(out var flag) ? flag : null;
  }

  internal static double? Number(JsonNode? node)
  {
    if (node is not JsonValue value || value.GetValueKind() != JsonValueKind.Number)
    {
      return null;
    }
    // A value built in C# holds its CLR type, which GetValue<double> will not convert.
    if (value.TryGetValue<double>(out var number))
    {
      return number;
    }
    if (value.TryGetValue<int>(out var small))
    {
      return small;
    }
    if (value.TryGetValue<long>(out var large))
    {
      return large;
    }

    return double.Parse(value.ToJsonString(), System.Globalization.CultureInfo.InvariantCulture);
  }
}
