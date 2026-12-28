namespace Blok.Server.Runtime;

/// <summary>The engines no call uses now, and the engines of each document known last.</summary>
internal sealed class IdleEngines<TEngine>
    where TEngine : class
{
  /// <summary>
  /// Bounds what a pool remembers. Each state of a document has its own name, and an engine keeps
  /// only the last few.
  /// </summary>
  internal const int DocumentsKnown = 256;

  private readonly Lock turn = new();

  // The one used last is at the end.
  private readonly List<TEngine> engines = [];
  private readonly Dictionary<string, List<TEngine>> holders = new(StringComparer.Ordinal);

  // The names in holders, oldest first.
  private readonly Queue<string> known = new();

  internal int Known
  {
    get
    {
      lock (turn)
      {
        return Math.Max(known.Count, holders.Count);
      }
    }
  }

  internal void Put(TEngine engine)
  {
    lock (turn)
    {
      engines.Add(engine);
    }
  }

  /// <summary>
  /// The engine for a call on these documents: the one that holds one of them, if it is free, so that
  /// not every engine needs a copy. Null when no engine is free. A call that brings the first of them
  /// runs on an engine without that one, or the next call would lack it again. <see cref="FreeHolder"/>
  /// says first whether a free engine has it.
  /// </summary>
  internal TEngine? Take(IReadOnlyList<string> documents, bool brings = false)
  {
    lock (turn)
    {
      if (engines.Count == 0)
      {
        return null;
      }
      var at = Choose(documents, brings);
      var engine = engines[at];

      engines.RemoveAt(at);
      Remember(documents, engine);

      return engine;
    }
  }

  /// <summary>
  /// Notes that the engine holds none of the documents, and says whether one that does is free. Saying
  /// so was no work, so the engine rests on.
  /// </summary>
  internal bool Lacks(IReadOnlyList<string> documents, TEngine engine)
  {
    lock (turn)
    {
      if (engines.Remove(engine))
      {
        engines.Insert(0, engine);
      }
      foreach (var name in documents)
      {
        if (holders.TryGetValue(name, out var has))
        {
          has.Remove(engine);
        }
      }

      return FreeHolder(documents);
    }
  }

  /// <summary>Whether a free engine holds one of the documents.</summary>
  internal bool FreeHolder(IReadOnlyList<string> documents)
  {
    lock (turn)
    {
      return documents.Any(name => holders.TryGetValue(name, out var has) && has.Exists(engines.Contains));
    }
  }

  /// <summary>Drops the documents of an engine that is thrown away.</summary>
  internal void Forget(TEngine engine)
  {
    lock (turn)
    {
      for (var left = known.Count; left > 0; left--)
      {
        var name = known.Dequeue();

        holders[name].Remove(engine);
        if (holders[name].Count > 0)
        {
          known.Enqueue(name);
        }
        else
        {
          holders.Remove(name);
        }
      }
    }
  }

  // It only saves work: an engine answers for a name it holds, and asks for the document otherwise. A
  // document with no free holder goes to the engine that rests longest: the one used last would drop
  // its others.
  private int Choose(IReadOnlyList<string> documents, bool brings)
  {
    if (documents.Count == 0)
    {
      return engines.Count - 1;
    }
    if (brings)
    {
      var has = holders.GetValueOrDefault(documents[0]) ?? [];
      var without = engines.FindIndex(engine => !has.Contains(engine));

      if (without >= 0)
      {
        return without;
      }
    }
    foreach (var name in documents)
    {
      foreach (var holder in holders.GetValueOrDefault(name) ?? [])
      {
        if (engines.IndexOf(holder) is >= 0 and var at)
        {
          return at;
        }
      }
    }

    return 0;
  }

  // Adds the engine to the holders of the documents. One that helped out while the others were busy
  // comes after them.
  private void Remember(IReadOnlyList<string> documents, TEngine engine)
  {
    foreach (var name in documents)
    {
      if (holders.TryGetValue(name, out var others))
      {
        if (!others.Contains(engine))
        {
          others.Add(engine);
        }
        continue;
      }
      if (known.Count == DocumentsKnown)
      {
        holders.Remove(known.Dequeue());
      }
      holders[name] = [engine];
      known.Enqueue(name);
    }
  }
}
