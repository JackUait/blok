namespace Blok.Server.Collab;

/// <summary>
/// Bounds a host's change, and the recheck after it: the document serves
/// nobody meanwhile. The caller's token is not taken, because a change that is
/// made needs its recheck.
/// </summary>
internal static class CollabHostChange
{
  private static readonly TimeSpan Limit = TimeSpan.FromSeconds(5);

  /// <summary>Runs one step. Its failure is added to an earlier one, and returned.</summary>
  internal static async Task<Exception?> RunAsync(
      Func<CancellationToken, Task> step,
      TimeProvider timeProvider,
      Exception? earlier = null)
  {
    using var limit = new CancellationTokenSource(Limit, timeProvider);

    try
    {
      await step(limit.Token);

      return earlier;
    }
    catch (Exception error)
    {
      return earlier is null ? error : new AggregateException(earlier, error);
    }
  }
}
