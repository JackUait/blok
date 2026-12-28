using System.Diagnostics;

namespace Blok.Server.Runtime;

/// <summary>Gives the engines of a pool to its calls, and knows which engines hold the documents known last.</summary>
internal sealed class EngineQueue<TEngine>
    where TEngine : class
{
  /// <summary>
  /// Bounds what a pool remembers. Each state of a document has its own name, and an engine keeps
  /// only the last few.
  /// </summary>
  internal const int DocumentsKnown = 256;

  private readonly Lock turn = new();

  // The free ones. The one used last is at the end.
  private readonly List<TEngine> idle = [];
  private readonly Dictionary<TEngine, Work> busy = new(ReferenceEqualityComparer.Instance);
  private readonly Dictionary<string, List<TEngine>> holders = new(StringComparer.Ordinal);

  // The length of each document in holders, as it was brought.
  private readonly Dictionary<string, int> sizes = new(StringComparer.Ordinal);

  // The names in holders, oldest first.
  private readonly Queue<string> known = new();

  // The calls that wait for an engine, oldest first.
  private readonly List<Waiter> waiters = [];

  /// <summary>
  /// How long a call waits for a busy engine that holds its document. Such a call takes a few ms, and up
  /// to 60 after an edit; a copy for another engine takes 500 or more, all of it the caller's.
  /// </summary>
  internal TimeSpan Patience { get; set; } = TimeSpan.FromMilliseconds(100);

  /// <summary>
  /// How long a call waits for an engine that is getting its document. That copy ends before one that
  /// starts now: it takes up to 1.4 s, and 2 in a new process.
  /// </summary>
  internal TimeSpan CopyPatience { get; set; } = TimeSpan.FromSeconds(2);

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

  internal int Waiting
  {
    get
    {
      lock (turn)
      {
        return waiters.Count;
      }
    }
  }

  internal void Put(TEngine engine)
  {
    lock (turn)
    {
      busy.Remove(engine);
      idle.Add(engine);
      Serve();
    }
  }

  /// <summary>
  /// Waits for an engine for a call on these documents: one that holds one of them, so that not every
  /// engine needs a copy. A call that brings the first of them whole gets null when a free engine has it.
  /// </summary>
  /// <param name="documents">The documents.</param>
  /// <param name="brings">The length of the first of them if the call carries it, or 0.</param>
  /// <param name="since">When the call began, as a <see cref="Stopwatch"/> timestamp.</param>
  /// <param name="cancellationToken">Ends the wait.</param>
  internal async ValueTask<TEngine?> TakeAsync(IReadOnlyList<string> documents, int brings, long since, CancellationToken cancellationToken)
  {
    cancellationToken.ThrowIfCancellationRequested();

    var waiter = new Waiter(documents, documents.Count > 0 ? brings : 0, since);
    var engine = waiter.Engine.Task;

    lock (turn)
    {
      waiters.Add(waiter);
      Serve();
    }
    if (engine.IsCompleted)
    {
      return await engine;
    }
    await using var cancelled = cancellationToken.Register(() => Leave(waiter, cancellationToken));

    // No engine tells when its call has become too long to wait for.
    foreach (var limit in documents.Count > 0 ? new[] { Patience, CopyPatience } : [])
    {
      using var over = new CancellationTokenSource();
      // Up to the next ms: a delay drops the part of one, and Serve would find the limit not reached yet.
      var left = Math.Ceiling((limit - Stopwatch.GetElapsedTime(since)).TotalMilliseconds) + 1;

      if (left > 0 && await Task.WhenAny(engine, Task.Delay(TimeSpan.FromMilliseconds(left), over.Token)) == engine)
      {
        await over.CancelAsync();
        break;
      }
      lock (turn)
      {
        Serve();
      }
    }

    return await engine;
  }

  /// <summary>The engine holds the documents, after a call on them.</summary>
  internal void Keeps(IReadOnlyList<string> documents, TEngine engine)
  {
    lock (turn)
    {
      Remember(documents, engine);
    }
  }

  /// <summary>The call failed: so may have the copy it brought. A document the engine kept before stays.</summary>
  internal void Failed(TEngine engine)
  {
    lock (turn)
    {
      if (busy.TryGetValue(engine, out var work) && work.Brings is { } name)
      {
        Drop([name], engine);
      }
    }
  }

  /// <summary>
  /// Notes that the engine holds none of the documents, and says whether one that does is free, or will
  /// be soon. Saying so was no work, so the engine rests on.
  /// </summary>
  internal bool Lacks(IReadOnlyList<string> documents, TEngine engine, long since)
  {
    lock (turn)
    {
      if (idle.Remove(engine))
      {
        idle.Insert(0, engine);
      }
      Drop(documents, engine);

      return FreeHolder(documents) >= 0 || WorthWaiting(new Waiter(documents, 0, since));
    }
  }

  /// <summary>Drops the documents of an engine that is thrown away.</summary>
  internal void Forget(TEngine engine)
  {
    lock (turn)
    {
      busy.Remove(engine);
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
          sizes.Remove(name);
        }
      }
    }
  }

  private void Leave(Waiter waiter, CancellationToken cancellationToken)
  {
    lock (turn)
    {
      // Otherwise it has an engine already, and the call ends with it.
      if (waiters.Remove(waiter))
      {
        waiter.Engine.TrySetCanceled(cancellationToken);
      }
    }
  }

  // Gives the free engines to the calls that wait, the first one first. It runs whenever an engine is
  // free again and when a call has waited long enough, so no call waits for an engine that is gone.
  private void Serve()
  {
    for (var at = 0; at < waiters.Count && idle.Count > 0;)
    {
      var waiter = waiters[at];

      if (waiter.Brings > 0 && FreeHolder([waiter.Documents[0]]) >= 0)
      {
        waiters.RemoveAt(at);
        waiter.Engine.TrySetResult(null);
        continue;
      }
      var chosen = Choose(waiter);

      if (chosen < 0)
      {
        at++;
        continue;
      }
      var engine = idle[chosen];

      idle.RemoveAt(chosen);
      waiters.RemoveAt(at);
      busy[engine] = new Work(Stopwatch.GetTimestamp(), waiter.Brings > 0 ? waiter.Documents[0] : null, waiter.Brings);
      if (waiter.Brings > 0)
      {
        sizes[waiter.Documents[0]] = waiter.Brings;
        Remember([waiter.Documents[0]], engine);
      }
      waiter.Engine.TrySetResult(engine);
    }
  }

  // The place in idle of the engine for a call, or -1 to wait for a busy one. It only saves work: an
  // engine answers for a name it holds, and asks for the document otherwise. A document that no engine
  // holds goes to the one that rests longest: the one used last would drop its others.
  private int Choose(Waiter waiter)
  {
    if (waiter.Documents.Count == 0)
    {
      return idle.Count - 1;
    }
    var free = FreeHolder(waiter.Documents);

    return free >= 0 ? free : WorthWaiting(waiter) ? -1 : 0;
  }

  // The place in idle of an engine that holds one of the documents, or -1.
  private int FreeHolder(IReadOnlyList<string> documents)
  {
    foreach (var name in documents)
    {
      foreach (var holder in holders.GetValueOrDefault(name) ?? [])
      {
        if (idle.IndexOf(holder) is >= 0 and var at)
        {
          return at;
        }
      }
    }

    return -1;
  }

  // Whether a busy engine that holds one of the documents will be free sooner than another one has a copy.
  // One that reads another document may end a little later, if that one is up to twice as large. But the
  // call's own copy would keep an engine from the documents there, and their calls would then bring
  // copies too.
  private bool WorthWaiting(Waiter waiter)
  {
    return waiter.Documents.Any(name => (holders.GetValueOrDefault(name) ?? []).Exists(holder =>
    {
      if (!busy.TryGetValue(holder, out var work))
      {
        return false;
      }
      var isCopy = work.Brings == name;
      var limit = isCopy || (work.Brings is not null && work.Size / 2.0 <= sizes.GetValueOrDefault(name)) ? CopyPatience : Patience;

      return (isCopy || waiter.Brings == 0) && Stopwatch.GetElapsedTime(work.Since) < limit && Stopwatch.GetElapsedTime(waiter.Since) < limit;
    }));
  }

  private void Drop(IReadOnlyList<string> documents, TEngine engine)
  {
    foreach (var name in documents)
    {
      holders.GetValueOrDefault(name)?.Remove(engine);
    }
  }

  // Adds the engine to the holders of the documents, after those it has. A state after a write is as
  // large as the one before.
  private void Remember(IReadOnlyList<string> documents, TEngine engine)
  {
    var size = documents.Select(name => sizes.GetValueOrDefault(name)).DefaultIfEmpty().Max();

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
        var oldest = known.Dequeue();

        holders.Remove(oldest);
        sizes.Remove(oldest);
      }
      holders[name] = [engine];
      sizes[name] = size;
      known.Enqueue(name);
    }
  }

  // A call that waits for an engine. Brings is the length of the document it carries, 0 for none.
  private sealed record Waiter(IReadOnlyList<string> Documents, int Brings, long Since)
  {
    internal TaskCompletionSource<TEngine?> Engine { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
  }

  // What a busy engine does. Brings is the document it is given, and Size the length of that one.
  private readonly record struct Work(long Since, string? Brings, int Size);
}
