namespace Blok.Server.Mcp.Core;

/// <summary>Counts the reads of opened documents that an engine makes ahead of a first call.</summary>
internal sealed class ReadsAhead
{
  /// <summary>
  /// Reads that one principal may have at once. Closing a handle frees its place among the open
  /// handles, so that limit does not bound them.
  /// </summary>
  private const int Most = 2;

  private readonly Dictionary<string, int> counts = new(StringComparer.Ordinal);

  /// <summary>The places taken now, by everyone.</summary>
  internal int Taken
  {
    get
    {
      lock (counts)
      {
        return counts.Values.Sum();
      }
    }
  }

  /// <summary>A place for one read, given back on dispose. Null when none is left: the first call then reads the document.</summary>
  internal IDisposable? Start(string principal)
  {
    lock (counts)
    {
      var count = counts.GetValueOrDefault(principal);

      if (count >= Most)
      {
        return null;
      }
      counts[principal] = count + 1;

      return new Place(this, principal);
    }
  }

  private void Leave(string principal)
  {
    lock (counts)
    {
      if (--counts[principal] == 0)
      {
        counts.Remove(principal);
      }
    }
  }

  private sealed class Place(ReadsAhead reads, string principal) : IDisposable
  {
    private int left;

    public void Dispose()
    {
      if (Interlocked.Exchange(ref left, 1) == 0)
      {
        reads.Leave(principal);
      }
    }
  }
}

/// <summary>One read ahead of the first call.</summary>
/// <param name="Place">Given back when the read ends.</param>
/// <param name="Stopping">Ends the read, also while it runs: the server stops.</param>
internal sealed record ReadAhead(IDisposable Place, CancellationToken Stopping);
