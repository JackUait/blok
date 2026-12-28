using System.Globalization;
using System.Text;

namespace Blok.Server.Runtime;

/// <summary>
/// canonicalJson (src/shared/agent/revision.ts) over the text JSON.stringify wrote: the same text
/// with each object's keys in the order Array.prototype.sort gives them.
/// </summary>
internal sealed class JsonKeySorter
{
  // Keeps the recursion off the end of the stack. The bundle sorts a deeper text itself.
  private const int MaxDepth = 500;

  private readonly string text;
  private readonly StringBuilder output;
  private int at;

  private JsonKeySorter(string text)
  {
    this.text = text;
    output = new StringBuilder(text.Length);
  }

  /// <summary>Null for a text that is no such JSON.</summary>
  internal static string? Sort(string text)
  {
    var sorter = new JsonKeySorter(text);

    return sorter.Value(0) && sorter.at == text.Length ? sorter.output.ToString() : null;
  }

  private bool Value(int depth)
  {
    if (at >= text.Length || depth > MaxDepth)
    {
      return false;
    }
    switch (text[at])
    {
      case '{':
        return Object(depth);
      case '[':
        return Array(depth);
      case '"':
        return String() is not null;
    }
    var from = at;

    while (at < text.Length && text[at] is not (',' or ']' or '}'))
    {
      at++;
    }
    output.Append(text, from, at - from);

    return at > from;
  }

  /// <summary>Copies a string and answers it unescaped.</summary>
  private string? String()
  {
    var from = at;
    var escaped = false;

    for (at++; at < text.Length; at++)
    {
      if (text[at] == '\\')
      {
        escaped = true;
        at++;
      }
      else if (text[at] == '"')
      {
        at++;
        output.Append(text, from, at - from);

        var raw = text[(from + 1)..(at - 1)];

        return escaped ? Unescaped(raw) : raw;
      }
    }

    return null;
  }

  private bool Take(char c)
  {
    if (at >= text.Length || text[at] != c)
    {
      return false;
    }
    at++;
    output.Append(c);

    return true;
  }

  private bool Array(int depth)
  {
    Take('[');
    if (Take(']'))
    {
      return true;
    }
    while (Value(depth + 1))
    {
      if (Take(']'))
      {
        return true;
      }
      if (!Take(','))
      {
        return false;
      }
    }

    return false;
  }

  private bool Object(int depth)
  {
    Take('{');
    if (Take('}'))
    {
      return true;
    }
    var start = output.Length;
    var members = new List<(string Key, int From, int To)>();
    var sorted = true;

    while (true)
    {
      var from = output.Length - start;

      if (at >= text.Length || text[at] != '"' || String() is not { } key || !Take(':') || !Value(depth + 1))
      {
        return false;
      }
      sorted = sorted && (members.Count == 0 || string.CompareOrdinal(members[^1].Key, key) < 0);
      members.Add((key, from, output.Length - start));
      if (Take('}'))
      {
        break;
      }
      if (!Take(','))
      {
        return false;
      }
    }
    if (sorted)
    {
      return true;
    }
    var written = output.ToString(start, output.Length - start);

    output.Length = start;
    members.Sort((left, right) => string.CompareOrdinal(left.Key, right.Key));
    foreach (var (_, from, to) in members)
    {
      if (output.Length > start)
      {
        output.Append(',');
      }
      output.Append(written, from, to - from);
    }
    output.Append('}');

    return true;
  }

  private static string Unescaped(string raw)
  {
    var key = new StringBuilder(raw.Length);

    for (var index = 0; index < raw.Length; index++)
    {
      if (raw[index] != '\\')
      {
        key.Append(raw[index]);
        continue;
      }
      var c = raw[++index];

      if (c == 'u' && index + 4 < raw.Length && ushort.TryParse(raw.AsSpan(index + 1, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var unit))
      {
        key.Append((char)unit);
        index += 4;
        continue;
      }
      key.Append(c switch { 'b' => '\b', 'f' => '\f', 'n' => '\n', 'r' => '\r', 't' => '\t', _ => c });
    }

    return key.ToString();
  }
}
