namespace Blok.Server.Yjs;

/// <summary>
/// The state a transaction started from. It names only the clients the
/// transaction added structs to, so a keypress costs the same however many
/// clients the document has; for the rest the store still answers, until the
/// next transaction moves them.
/// </summary>
internal sealed class StartState(StructStore store)
{
  private readonly List<(ulong Client, ulong Clock, bool Known)> touched = [];
  private Dictionary<ulong, int>? positions;

  /// <summary>Notes a client before its first struct of this transaction lands.</summary>
  internal void Record(ulong client)
  {
    if (Find(client) < 0)
    {
      touched.Add((client, store.GetState(client), store.Clients.ContainsKey(client)));
      positions?.Add(client, touched.Count - 1);
    }
  }

  /// <summary>The client's clock when the transaction started, 0 when unknown.</summary>
  public ulong Get(ulong client)
  {
    var at = Find(client);

    return at < 0 ? store.GetState(client) : touched[at].Clock;
  }

  /// <summary>Whether the client moved, or is new.</summary>
  internal bool Changed(ulong client)
  {
    var at = Find(client);

    return at >= 0 && (!touched[at].Known || store.GetState(client) != touched[at].Clock);
  }

  /// <summary>Whether any client's clock moved.</summary>
  internal bool Advanced()
  {
    foreach (var (client, clock, _) in touched)
    {
      if (store.GetState(client) != clock)
      {
        return true;
      }
    }

    return false;
  }

  /// <summary>The clients that moved or are new, highest id first, with the clock each started at.</summary>
  internal IEnumerable<(ulong Client, ulong Clock)> Moved()
  {
    return touched
        .Where(start => !start.Known || store.GetState(start.Client) != start.Clock)
        .OrderByDescending(start => start.Client)
        .Select(start => (start.Client, start.Clock));
  }

  /// <summary>Where the store now stands, for the clients in this record.</summary>
  internal StateVector Reached()
  {
    var vector = new StateVector();

    foreach (var (client, _, _) in touched)
    {
      vector.Set(client, store.GetState(client));
    }

    return vector;
  }

  private int Find(ulong client)
  {
    // Structs arrive in runs of one client.
    if (touched.Count > 0 && touched[^1].Client == client)
    {
      return touched.Count - 1;
    }

    if (touched.Count < 2)
    {
      return -1;
    }

    if (positions is null)
    {
      positions = [];

      for (var at = 0; at < touched.Count; at++)
      {
        positions.Add(touched[at].Client, at);
      }
    }

    return positions.TryGetValue(client, out var position) ? position : -1;
  }
}
