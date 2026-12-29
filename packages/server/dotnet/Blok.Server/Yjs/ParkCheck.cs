namespace Blok.Server.Yjs;

/// <summary>
/// Whether an update would leave a part of itself waiting for changes the
/// document does not hold. It follows <see cref="Integrator"/> but writes
/// nothing, and costs what the update and the waiting parts hold.
/// </summary>
internal sealed class ParkCheck
{
  private readonly StructStore store;
  private readonly DecodedUpdate update;

  /// <summary>How far each client's clock would get.</summary>
  private readonly Dictionary<ulong, ulong> clocks = [];
  private readonly Dictionary<ulong, Line> lines = [];

  /// <summary>What waits in the store. Ends grow with clocks (MergeParked).</summary>
  private readonly Dictionary<ulong, List<Part>> parked = [];

  public ParkCheck(StructStore store, DecodedUpdate update)
  {
    this.store = store;
    this.update = update;

    foreach (var (client, structs) in update.Structs)
    {
      var parts = new List<Part>(structs.Count);

      foreach (var arriving in structs)
      {
        if (arriving.Kind != DecodedStructKind.Skip)
        {
          parts.Add(new Part(
              arriving.Id.Clock,
              arriving.Id.Clock + (ulong)arriving.Length,
              arriving.Origin,
              arriving.RightOrigin,
              arriving.ParentId));
        }
      }

      lines[client] = new Line(parts);
    }

    if (store.PendingStructs is { } waiting)
    {
      AddParked(waiting);
    }
  }

  /// <summary>Counts the parts and clocks read.</summary>
  public int Looked { get; private set; }

  /// <summary>
  /// A part that waits here already does not count: a peer sends back what it
  /// was sent.
  /// </summary>
  public bool ParksNew()
  {
    foreach (var (client, structs) in update.Structs)
    {
      var from = Settled(client);

      if (!lines[client].Stuck)
      {
        continue;
      }

      foreach (var arriving in structs)
      {
        var start = Math.Max(arriving.Id.Clock, from);
        var end = arriving.Id.Clock + (ulong)arriving.Length;

        if (arriving.Kind != DecodedStructKind.Skip && start < end && !Waits(client, start, end))
        {
          return true;
        }
      }
    }

    return ParksNewDeletes();
  }

  private bool ParksNewDeletes()
  {
    Dictionary<ulong, List<DeleteRange>>? waiting = null;

    foreach (var (client, ranges) in update.DeleteSet.Clients)
    {
      var from = Settled(client);

      foreach (var range in ranges)
      {
        Looked++;
        var start = Math.Max(range.Clock, from);
        var end = range.Clock + range.Length;

        if (start >= end)
        {
          continue;
        }

        if (store.PendingDs is null)
        {
          return true;
        }

        waiting ??= Merged(store.PendingDs);

        if (!waiting.TryGetValue(client, out var known))
        {
          return true;
        }

        var at = LastFrom(known.Count, index => known[index].Clock, start);

        if (at < 0 || end > known[at].Clock + known[at].Length)
        {
          return true;
        }
      }
    }

    return false;
  }

  /// <summary>
  /// Whether ONE parked struct holds all these clocks. Only then does
  /// MergeParked drop the arriving one: a wider one would take the place of
  /// the words that wait.
  /// </summary>
  private bool Waits(ulong client, ulong start, ulong end)
  {
    if (!parked.TryGetValue(client, out var known))
    {
      return false;
    }

    var at = LastFrom(known.Count, index => known[index].Clock, start);

    return at >= 0 && end <= known[at].End;
  }

  /// <summary>Index of the last clock that is not past <paramref name="start"/>, or -1.</summary>
  private static int LastFrom(int count, Func<int, ulong> clockAt, ulong start)
  {
    var left = 0;
    var right = count;

    while (left < right)
    {
      var middle = left + ((right - left) / 2);

      if (clockAt(middle) <= start)
      {
        left = middle + 1;
      }
      else
      {
        right = middle;
      }
    }

    return left - 1;
  }

  /// <summary>A sorted copy: the store's own set must stay as it is.</summary>
  private static Dictionary<ulong, List<DeleteRange>> Merged(DeleteSet source)
  {
    var copy = new DeleteSet();

    foreach (var (client, ranges) in source.Clients)
    {
      foreach (var range in ranges)
      {
        copy.Add(client, range.Clock, range.Length);
      }
    }

    copy.SortAndMerge();

    return copy.Clients.ToDictionary(entry => entry.Key, entry => entry.Value.ToList());
  }

  /// <summary>The update may bring what a waiting part needs, and need that part.</summary>
  private void AddParked(List<YStruct> waiting)
  {
    foreach (var current in waiting)
    {
      var item = current as YItem;

      if (!parked.TryGetValue(current.Id.Client, out var known))
      {
        known = [];
        parked[current.Id.Client] = known;
      }

      known.Add(new Part(
          current.Id.Clock,
          current.Id.Clock + (ulong)current.Length,
          item?.Origin,
          item?.RightOrigin,
          item?.Parent is YId parent ? parent : null));
    }

    foreach (var (client, known) in parked)
    {
      var arriving = lines.TryGetValue(client, out var line) ? line.Parts : [];

      // Stable, as in MergeParked.
      lines[client] = new Line([.. arriving.Concat(known).OrderBy(part => part.Clock)]);
    }
  }

  private ulong Reach(ulong client)
  {
    Looked++;

    if (!clocks.TryGetValue(client, out var clock))
    {
      clock = store.GetState(client);
      clocks[client] = clock;
    }

    return clock;
  }

  /// <summary>The first id the part needs that is not there yet.</summary>
  private YId? Missing(ulong client, Part part)
  {
    if (part.Clock > Reach(client))
    {
      return new YId(client, part.Clock - 1);
    }

    return Absent(part.Origin) ?? Absent(part.RightOrigin) ?? Absent(part.Parent);
  }

  private YId? Absent(YId? need)
  {
    return need is { } id && id.Clock >= Reach(id.Client) ? id : null;
  }

  /// <summary>How far the client gets with the update in place.</summary>
  private ulong Settled(ulong client)
  {
    if (lines.TryGetValue(client, out var line) && !line.Stuck)
    {
      Walk(client, line);
    }

    return Reach(client);
  }

  /// <summary>
  /// Takes a line as far as it goes. It leaves a line for the one it needs,
  /// and comes back as soon as the need is met.
  /// </summary>
  private void Walk(ulong client, Line first)
  {
    var steps = new Stack<(ulong Client, Line Line, YId? Until)>();

    steps.Push((client, first, null));
    first.Open = true;

    while (steps.Count > 0)
    {
      var (at, line, until) = steps.Peek();

      if (line.Next == line.Parts.Count ||
          (until is { } met && Reach(met.Client) > met.Clock))
      {
        line.Open = false;
        steps.Pop();

        continue;
      }

      var part = line.Parts[line.Next];

      Looked++;

      if (Missing(at, part) is not { } need)
      {
        clocks[at] = Math.Max(Reach(at), part.End);
        line.Next++;

        continue;
      }

      if (!lines.TryGetValue(need.Client, out var carrier) ||
          carrier.Open ||
          carrier.Stuck ||
          carrier.Next == carrier.Parts.Count)
      {
        // Each line here waits for the next one, so none can go on.
        foreach (var step in steps)
        {
          step.Line.Open = false;
          step.Line.Stuck = true;
        }

        return;
      }

      carrier.Open = true;
      steps.Push((need.Client, carrier, need));
    }
  }

  /// <summary>One struct: its clocks, and the ids it needs first.</summary>
  private readonly record struct Part(
      ulong Clock, ulong End, YId? Origin, YId? RightOrigin, YId? Parent);

  /// <summary>All the parts of one client, by clock.</summary>
  private sealed class Line(List<Part> parts)
  {
    public List<Part> Parts { get; } = parts;

    public int Next { get; set; }

    /// <summary>True while the walk stands on it.</summary>
    public bool Open { get; set; }

    /// <summary>True once it cannot go on.</summary>
    public bool Stuck { get; set; }
  }
}
