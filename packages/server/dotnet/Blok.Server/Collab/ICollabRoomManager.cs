namespace Blok.Server.Collab;

/// <summary>
/// The host's handle onto the per-document sync rooms behind the
/// collaboration endpoint. <see cref="DrainAsync"/> is the shutdown path:
/// it refuses new joins, flushes every room (working set and export) and
/// closes members as draining; the token bounds the flush, not the close.
/// </summary>
public interface ICollabRoomManager
{
  /// <summary>Refuses new joins, then drains every live room.</summary>
  /// <param name="cancellationToken">
  /// Bounds the flush only. A room whose store or endpoint fails, or whose
  /// flush is cancelled, still closes — one sick room may not hold the whole
  /// shutdown open.
  /// </param>
  /// <returns>
  /// Completes once no room is left, including rooms opened by a join that
  /// raced the refusal.
  /// </returns>
  ValueTask DrainAsync(CancellationToken cancellationToken = default);

  /// <summary>
  /// Closes revoked members of a live document and returns their count. A client
  /// that offered blok-sync.access and may still read is not closed when it
  /// loses or regains write: it is told, and stays. A check that fails closes
  /// its member with 4503, and the client comes back to be checked again.
  ///
  /// When the token ends first, the members that were not asked yet keep their
  /// rights, and the call throws. Call it again then.
  /// </summary>
  ValueTask<int> RecheckAccessAsync(
      string documentId,
      CancellationToken cancellationToken = default)
  {
    throw new NotSupportedException("This room manager does not support access rechecks.");
  }

  /// <summary>
  /// Takes a right away without losing what people already sent. Waits until
  /// every message this server received for the document before the call is
  /// worked through, under the rights it came with. Then runs
  /// <paramref name="change"/>, where the host commits the new rights, and
  /// rechecks every connection as <see cref="RecheckAccessAsync"/> does. No
  /// message is served between the change and the recheck.
  ///
  /// The recheck has 5 seconds for all connections together. Who is not checked
  /// by then is closed with 4503 and comes back to be checked again. The call
  /// then throws an <see cref="OperationCanceledException"/>.
  ///
  /// What comes after the call does not lengthen the wait, and a connection
  /// that ended is not waited for. The server reads about 1 MiB ahead for each
  /// connection; more than that counts as sent later. Use
  /// <see cref="RecheckAccessAsync"/> where a right must end at once, such as
  /// a removed person. Call it on each server that serves the document.
  /// </summary>
  /// <param name="documentId">The document whose rights change.</param>
  /// <param name="change">
  /// Holds up everybody in the document. Its token ends after 5 seconds, and
  /// it must return then. It must not call this manager for the same document:
  /// that waits for the change itself. The connections are rechecked after a
  /// change that failed too, because it may have been committed.
  /// </param>
  /// <param name="cancellationToken">Bounds the wait only.</param>
  /// <returns>How many connections were closed.</returns>
  /// <exception cref="CollabStillReceivingException">
  /// The wait was given up. The change did not run.
  /// </exception>
  ValueTask<int> AfterReceivedAsync(
      string documentId,
      Func<CancellationToken, Task> change,
      CancellationToken cancellationToken = default)
  {
    throw new NotSupportedException("This room manager does not support changes after what was received.");
  }
}
