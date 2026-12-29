using System.Security.Cryptography;
using System.Text.Json.Nodes;
using Blok.Server.Documents;
using Blok.Server.Yjs;

namespace Blok.Server.Collab;

/// <summary>
/// Which member published an awareness client id, and the highest clock the
/// room relayed for it.
/// </summary>
/// <param name="Membership">The member whose departure retires the id.</param>
/// <param name="Clock">The clock every peer holds that client at.</param>
internal readonly record struct AwarenessOwner(CollabMembership Membership, ulong Clock);

/// <summary>One activity record the room owes the host observer.</summary>
/// <param name="Actor">The verified actor; never null, the room drops those before queueing.</param>
/// <param name="At">The server's clock when the room observed it.</param>
/// <param name="Kind">What the member did.</param>
internal readonly record struct PendingActivity(
    string Actor,
    DateTimeOffset At,
    CollabActivityKind Kind);

/// <summary>
/// A member's handle onto its room; the sync endpoint pumps inbound frames
/// through <see cref="ReceiveAsync"/> and calls <see cref="LeaveAsync"/> when
/// the connection ends.
/// </summary>
internal sealed class CollabMembership
{
  private readonly CollabRoom room;

  internal CollabMembership(
      CollabRoom room,
      ICollabMember member,
      CollabWorkingSetTag tag)
  {
    this.room = room;
    Member = member;
    Tag = tag;
  }

  internal ICollabMember Member { get; }

  /// <summary>The working-set tag the member joined under (already sent as the control frame when negotiated).</summary>
  internal CollabWorkingSetTag Tag { get; }

  /// <summary>Room-owned, touched only under the lane.</summary>
  internal int MalformedAwarenessFrames { get; set; }

  /// <summary>
  /// Distinct actors the ROOM's activity-suppression map holds — room state
  /// reached through this handle, not this member's own. Read it under the
  /// lane: every write to the map is lane-held, and this getter is not.
  /// </summary>
  internal int RoomActivityStampCount => room.ActivityStampCount;

  /// <summary>
  /// Set once the room has queued ITS SyncStep2 to this member. A v2
  /// operation before that point is refused as not-synced. Room-owned,
  /// touched only under the lane.
  /// </summary>
  internal bool Synced { get; set; }

  public ValueTask ReceiveAsync(
      byte[] frame,
      CancellationToken cancellationToken = default)
  {
    return room.ReceiveAsync(this, frame, cancellationToken);
  }

  public ValueTask LeaveAsync()
  {
    return room.LeaveAsync(this);
  }
}

/// <summary>
/// One doc's sync room: a single-lane actor around a <see cref="YDoc"/>
/// (the doc is not thread-safe, so EVERY doc access — load, seed, apply,
/// observe, export, compaction, eviction — runs inside <see cref="RunAsync{T}"/>).
/// Methods suffixed "Locked" assume the lane is held and must never re-enter it.
///
/// Echo suppression: an emitted update says whether the transaction that made
/// it was LOCAL, and only those are recorded here (the seed and edit ops).
/// Remote updates are appended and relayed by the receive path itself, which
/// knows the sender.
///
/// With an <see cref="ICollabOperationStore"/> the room holds one fenced
/// session for its whole life, and a v2 operation is journalled before anyone
/// can see it. Without one the room relays and schedules a blob write exactly
/// as it always did — the commit primitive runs only while a session is open.
/// </summary>
internal sealed class CollabRoom : IDisposable
{
  /// <summary>Malformed awareness frames one member may send before it is closed.</summary>
  private const int MalformedAwarenessLimit = 3;

  /// <summary>Consecutive checkpoint failures the room tolerates before it stops serving.</summary>
  private const int CheckpointFailureLimit = 3;

  /// <summary>
  /// Consecutive transient export failures a room retries before it gives
  /// the projection up. A field too large for the runtime's timeout
  /// fails the same way every time; without this the room would retry it,
  /// and stay loaded for it, forever. With the default backoff the last
  /// attempt is about three minutes after the first.
  /// </summary>
  private const int TransientExportFailureLimit = 8;

  /// <summary>
  /// How long one actor's Active/Edited report silences the next.
  ///
  /// SHORTER than the client's 60-second send cadence on purpose. The client
  /// measures its gap on ITS clock at the moment it sends; the server measures
  /// arrival-to-arrival on this one. Equal thresholds leave no room for the
  /// difference, so any jitter that shortens one gap below a minute drops that
  /// heartbeat, the stamp does not advance, and the next one is accepted —
  /// alternating, which halves the resolution to two minutes. The margin has
  /// to stay well under the client's 60s or two genuine heartbeats in one
  /// client window would both be reported.
  /// </summary>
  private static readonly TimeSpan ActivityWindow = TimeSpan.FromSeconds(55);

  /// <summary>
  /// Activity records the room holds for a host that is behind. Joined and
  /// Left are deliberately exempt from <see cref="ActivityWindow"/>, so
  /// nothing else bounds this: a client in a reconnect loop produces a pair
  /// per attempt for as long as it flaps. Sized comfortably past any real
  /// room's member count, so a mass disconnect is still delivered whole.
  /// </summary>
  private const int ActivityQueueLimit = 256;

  /// <summary>
  /// Distinct actors <see cref="activityStamps"/> may hold before a recorded
  /// activity sweeps the stamps <see cref="ActivityWindow"/> no longer
  /// covers. Nothing else bounds that map: dropping the LEAVER'S OWN stamp is
  /// ruled out (see <see cref="SweepActivityStampsLocked"/>), so a room that
  /// never sits empty long enough for its eviction linger would keep one
  /// entry per actor it has ever seen.
  ///
  /// It shares its value with <see cref="ActivityQueueLimit"/> above and
  /// nothing else: that one counts records the HOST has not been told about
  /// and decides which to throw away, this one counts actors and decides only
  /// when to look for inert ones. Neither is
  /// <see cref="CollabRoomOptions.MaxAwarenessClients"/> either, which counts
  /// client-supplied awareness ids inside one frame and decides what to
  /// REFUSE. Sized past any real room's concurrent membership, so the sweep
  /// only ever gives up entries that are already inert.
  ///
  /// Internal because the tests that pin the bound drive the room up to it.
  /// </summary>
  internal const int ActivityStampLimit = 256;

  private static readonly byte[] QueryAwareness =
      SyncWire.Encode(new QueryAwarenessFrame());

  private readonly ICollabWorkingSetStore store;
  private readonly ICollabOperationStore? operationStore;
  private readonly ICollabActivityObserver? activityObserver;
  private readonly CollabChangeSignalHub? signalHub;
  private readonly ICollabRecordNotes? recordNotes;
  private readonly IDocEndpointClient endpoint;
  private readonly ICollabDocConverter converter;
  private readonly CollabRoomOptions options;
  private readonly TimeProvider timeProvider;
  private readonly Action<string>? log;
  private readonly SemaphoreSlim lane = new(1, 1);
  private readonly CancellationTokenSource lifetime = new();

  /// <summary>
  /// Changed in the lane only, and under its own lock:
  /// <see cref="AfterReceivedAsync"/> reads it from outside the lane.
  /// </summary>
  private readonly HashSet<CollabMembership> members = [];

  /// <summary>
  /// Who owns each awareness client id the room has relayed, and the highest
  /// clock seen for it — so a member's presence can be withdrawn when it
  /// leaves without saying so. Room-owned, touched only under the lane.
  /// </summary>
  private readonly Dictionary<ulong, AwarenessOwner> awarenessOwners = [];

  /// <summary>
  /// When each actor's Active/Edited was last handed to the observer. One
  /// window shared by both kinds: they answer the same "was here" question,
  /// so an edit and a heartbeat in the same minute are one report. Joined and
  /// Left neither read nor write it. Room-owned, touched only under the lane.
  /// </summary>
  private readonly Dictionary<string, DateTimeOffset> activityStamps =
      new(StringComparer.Ordinal);

  /// <summary>
  /// Activity the host has not been told about yet, oldest first. Guarded by
  /// its OWN lock rather than the lane, because the pump that drains it runs
  /// off the lane and must never take it. A list rather than a queue because
  /// the record it gives up when full is not always the head — see
  /// <see cref="OldestExpendableActivity"/>.
  /// </summary>
  private readonly LinkedList<PendingActivity> activityQueue = new();

  /// <summary>Scratch for the structural walk of one inbound awareness frame; reused, never escapes the lane.</summary>
  private readonly List<AwarenessEntry> awarenessScratch = [];
  private readonly MemoryStream frameSection = new();
  private readonly ITimer exportTimer;
  private readonly ITimer evictionTimer;
  private readonly ITimer persistTimer;

  // What the last LOCAL transaction emitted, waiting for its caller to decide
  // when it becomes observable.
  private readonly List<byte[]> localUpdates = [];

  private RoomState state = RoomState.New;
  // Replaced by load-or-seed before the room turns Ready; a tag without a
  // lineage is never persisted and never announced.
  private CollabWorkingSetTag tag = new(
      CollabWorkingSetTag.CurrentFormat,
      0,
      CollabWorkingSetTag.NoLineage);
  private YDoc? doc;
  private ICollabOperationSession? session;
  private int frameCount;

  // Bytes of the full-state frame the last in-room compaction left at the
  // head of the log; 0 until one has run. Excluded when measuring the log
  // against the byte threshold, or a state that is itself over the
  // threshold would compact again on every update.
  private long baseFrameLength;

  // Highest sequence this room has committed, and the highest a checkpoint
  // covers. Both restart from the head at load: a fresh room inherits the
  // journal's position rather than counting from zero.
  private ulong committedThrough;
  private ulong checkpointedThrough;
  private int checkpointFailures;

  // What the published checkpoint does not cover, as the thresholds measure
  // it. Cleared when an attempt is MADE rather than when one succeeds: the
  // failure limit above is a count with no wait behind it, so another
  // threshold's worth of operations is the only spacing a retry gets.
  private long operationsSinceCheckpoint;
  private long bytesSinceCheckpoint;

  // The blob is behind the doc while blobVersion != persistedVersion; that
  // is the room's "persist behind" flag, and it is what keeps a room that
  // cannot write from being dropped.
  private long blobVersion;
  private long persistedVersion;
  private long persistingVersion;
  private Task? inFlightPersist;
  private int persistFailures;
  private string? version;

  // The consumer's version handle, read BESIDE the room at load. Started
  // there so the version it captures predates anything the host saved after
  // the room began diverging from the record; awaited only where a PUT is
  // built, because the load runs with the lane and the journal fence held and
  // an acknowledgement must never wait on the endpoint.
  private Task<string?>? pendingVersion;
  private bool exportDirty;

  // A checkpoint's projection, still owed. Distinct from exportDirty
  // because ScheduleExport is a no-op behind an in-flight save, so the
  // save's completion is the only place left that can arm it.
  private bool projectionOwed;
  private bool projectionRefused;
  private DateTimeOffset? dirtySince;
  private DateTimeOffset? exportRetryAt;
  private int exportFailures;
  private int transientExportFailures;
  private bool migrationFailed;
  private Task<string?>? inFlightSave;
  private int purgeRequested;
  private bool disposed;

  // The pump draining activityQueue, and whether one is running. Both guarded
  // by activityQueue's lock, never by the lane. One pump at a time is what
  // makes the host see a room's activity in the order the room produced it.
  private Task activityDispatch = Task.CompletedTask;
  private bool activityPumping;

  internal CollabRoom(
      string docId,
      ICollabWorkingSetStore store,
      IDocEndpointClient endpoint,
      ICollabDocConverter converter,
      CollabRoomOptions options,
      TimeProvider timeProvider,
      Action<string>? log,
      ICollabOperationStore? operationStore = null,
      ICollabActivityObserver? activityObserver = null,
      ICollabRecordNotes? recordNotes = null,
      CollabChangeSignalHub? signalHub = null)
  {
    DocId = docId;
    this.signalHub = signalHub;
    this.store = store;
    this.operationStore = operationStore;
    this.activityObserver = activityObserver;
    this.recordNotes = recordNotes;
    this.endpoint = endpoint;
    this.converter = converter;
    this.options = options;
    this.timeProvider = timeProvider;
    this.log = log;
    exportTimer = timeProvider.CreateTimer(
        _ => Post(TryExportLocked),
        null,
        Timeout.InfiniteTimeSpan,
        Timeout.InfiniteTimeSpan);
    evictionTimer = timeProvider.CreateTimer(
        _ => Post(EvictLocked),
        null,
        Timeout.InfiniteTimeSpan,
        Timeout.InfiniteTimeSpan);
    persistTimer = timeProvider.CreateTimer(
        _ => Post(() =>
        {
          SchedulePersistLocked();

          return Task.CompletedTask;
        }),
        null,
        Timeout.InfiniteTimeSpan,
        Timeout.InfiniteTimeSpan);
  }

  private enum RoomState
  {
    New,
    Ready,
    Closed,
  }

  /// <summary>
  /// Why a load produced no Ready room. Unavailable is "come back later" — the
  /// document is held by another process — and carries no error because
  /// nothing went wrong.
  /// </summary>
  private readonly record struct LoadFailure(
      CollabDocumentOpenOutcome? OpenOutcome,
      Exception? Error);

  /// <summary>Raised inside the lane, exactly once, when the room stops serving.</summary>
  internal event Action<CollabRoom>? Closed;

  internal string DocId { get; }

  /// <summary>
  /// True when the room stopped because it could not commit: an append that
  /// failed, one whose outcome cannot be known, or a store that could not
  /// answer at all. Read by the manager when <see cref="Closed"/> fires, to
  /// hold the document off until the store has had time to recover.
  /// </summary>
  internal bool CommitUnavailable { get; private set; }

  /// <summary>
  /// True when the load failed in a way the next open repeats after the same
  /// work: any failed format-1 migration, or a read past the runtime's
  /// timeout or allocation budget (a seed with a very large rich field). The
  /// manager then holds the document off rather than letting every reconnect
  /// spend a pooled engine on it.
  /// </summary>
  internal bool LoadHeldOff { get; private set; }

  /// <summary>Distinct actors <see cref="activityStamps"/> holds; read by its bound tests.</summary>
  internal int ActivityStampCount => activityStamps.Count;

  private bool PurgeRequested => Volatile.Read(ref purgeRequested) != 0;

  internal void RequestPurge()
  {
    Interlocked.Exchange(ref purgeRequested, 1);
  }

  /// <summary>Null when the room has already closed — the caller should retry on a fresh room.</summary>
  internal Task<CollabJoinResult?> JoinAsync(
      ICollabMember member,
      CancellationToken cancellationToken)
  {
    return RunAsync(
        async () =>
        {
          if (PurgeRequested)
          {
            return new CollabJoinResult(CollabJoinStatus.Purged, null, null);
          }

          if (state == RoomState.Closed)
          {
            return null;
          }

          var access = await MemberAccessLockedAsync(member, cancellationToken);

          if (access != MemberAccess.Allowed)
          {
            if (state == RoomState.New)
            {
              await CloseRoomLocked(null);
            }

            return new CollabJoinResult(
                access == MemberAccess.Unknown ? CollabJoinStatus.Unavailable : CollabJoinStatus.Forbidden,
                null,
                null);
          }

          if (PurgeRequested)
          {
            return new CollabJoinResult(CollabJoinStatus.Purged, null, null);
          }

          if (state == RoomState.New)
          {
            if (await TryLoadLocked() is { } failure)
            {
              await CloseRoomLocked(null);

              return new CollabJoinResult(
                  failure.OpenOutcome switch
                  {
                    CollabDocumentOpenOutcome.Purged => CollabJoinStatus.Purged,
                    CollabDocumentOpenOutcome.DocumentOpenElsewhere => CollabJoinStatus.Unavailable,
                    _ => CollabJoinStatus.SeedFailed,
                  },
                  null,
                  failure.Error);
            }
          }

          if (PurgeRequested)
          {
            return new CollabJoinResult(CollabJoinStatus.Purged, null, null);
          }

          if (cancellationToken.IsCancellationRequested)
          {
            // The joiner is gone but the room is Ready: without this the
            // linger would only ever be armed by a leave that never comes.
            UpdateEvictionLocked();
            cancellationToken.ThrowIfCancellationRequested();
          }

          var membership = new CollabMembership(this, member, tag);

          lock (members)
          {
            members.Add(membership);
          }

          UpdateEvictionLocked();
          RecordActivityLocked(member.ActorId, CollabActivityKind.Joined);

          if (member.AcceptsControlFrames)
          {
            Send(membership, SyncWire.Encode(new BlokControlFrame(tag)));

            if (options.AnnouncedMaxMessageBytes is > 0)
            {
              Send(membership, SyncWire.Encode(
                  new BlokLimitsFrame(options.AnnouncedMaxMessageBytes.Value)));
            }

            // Only the lack of it: a client may write until it is told otherwise.
            if (member.FollowsAccess && !member.CanWrite)
            {
              Send(membership, SyncWire.Encode(new AccessFrame(false)));
            }
          }

          // The joiner's own first look at who else is verified — sent even
          // when it's empty, so a reconnect always overwrites whatever stale
          // map the client (a per-editor field, not per-connection) still
          // holds from before. Later changes reach it the same way everyone
          // else's do, as a broadcast.
          Send(membership, SyncWire.Encode(BuildIdentitiesFrameLocked()));

          BroadcastLocked(QueryAwareness, membership);

          return new CollabJoinResult(CollabJoinStatus.Joined, membership, null);
        },
        cancellationToken);
  }

  internal Task<int> RecheckAccessAsync(CancellationToken cancellationToken)
  {
    return RunAsync(() => RecheckAccessLockedAsync(cancellationToken), cancellationToken);
  }

  private async Task<int> RecheckAccessLockedAsync(CancellationToken cancellationToken)
  {
    if (state != RoomState.Ready)
    {
      return 0;
    }

    var expelled = 0;

    foreach (var membership in members.ToArray())
    {
      var wrote = membership.Member.CanWrite;

      var access = await MemberAccessLockedAsync(membership.Member, cancellationToken);

      if (!KeepsPlaceLocked(membership, access, wrote))
      {
        expelled++;
      }
    }

    return expelled;
  }

  /// <summary>Waits for the document without a limit: a member that is not asked would keep its old right.</summary>
  internal Task<(int Expelled, Exception? Failure)> RecheckEverybodyAsync(Exception? earlier)
  {
    return RunAsync(() => RecheckEverybodyLockedAsync(earlier), CancellationToken.None);
  }

  /// <summary>Closes every member that is not checked in time. The failure is added to an earlier one.</summary>
  private async Task<(int Expelled, Exception? Failure)> RecheckEverybodyLockedAsync(Exception? earlier)
  {
    if (state != RoomState.Ready)
    {
      return (0, earlier);
    }

    var expelled = 0;
    var failure = await CollabHostChange.RunAsync(
        async limit =>
        {
          var late = false;

          foreach (var membership in members.ToArray())
          {
            var wrote = membership.Member.CanWrite;
            var access = await MemberAccessInTimeAsync(membership.Member, limit);
            late |= access is null;

            if (!KeepsPlaceLocked(membership, access ?? MemberAccess.Unknown, wrote))
            {
              expelled++;
            }
          }

          if (late)
          {
            limit.ThrowIfCancellationRequested();
          }
        },
        timeProvider,
        earlier);

    return (expelled, failure);
  }

  /// <summary>Null when the time is over. Does not wait for a check that ignores its token.</summary>
  private async Task<MemberAccess?> MemberAccessInTimeAsync(ICollabMember member, CancellationToken limit)
  {
    if (limit.IsCancellationRequested)
    {
      return null;
    }

    try
    {
      return await MemberAccessLockedAsync(member, limit).WaitAsync(limit);
    }
    catch (OperationCanceledException) when (limit.IsCancellationRequested)
    {
      return null;
    }
  }

  /// <summary>Closes a member without access; tells one that stays when its right to write changed.</summary>
  private bool KeepsPlaceLocked(CollabMembership membership, MemberAccess access, bool wrote)
  {
    if (access != MemberAccess.Allowed)
    {
      ExpelLocked(
          membership,
          access == MemberAccess.Unknown ? CollabCloseReason.AccessUnknown : CollabCloseReason.Forbidden);

      return false;
    }

    var writes = membership.Member.CanWrite;

    if (writes != wrote && membership.Member.FollowsAccess)
    {
      Send(membership, SyncWire.Encode(new AccessFrame(writes)));
    }

    return true;
  }

  /// <summary>
  /// Runs <paramref name="change"/> once all that the members sent before the
  /// call is worked through, and rechecks every member in the same turn. The
  /// token bounds the wait only.
  /// </summary>
  internal async Task<(int Expelled, Exception? Failure)> AfterReceivedAsync(
      Func<CancellationToken, Task> change,
      CancellationToken cancellationToken)
  {
    Task[] received;

    lock (members)
    {
      received = [.. members.Select(membership => membership.Member.WorkedThroughAsync())];
    }

    try
    {
      await Task.WhenAll(received).WaitAsync(cancellationToken);
      await lane.WaitAsync(cancellationToken);
    }
    catch (OperationCanceledException error)
    {
      throw new CollabStillReceivingException(error);
    }

    try
    {
      var failure = await CollabHostChange.RunAsync(change, timeProvider);

      // Also after a failure: the change may have been made all the same.
      return await RecheckEverybodyLockedAsync(failure);
    }
    finally
    {
      lane.Release();
    }
  }

  private enum MemberAccess
  {
    Allowed,
    Denied,

    /// <summary>The check itself failed: nobody is let in, but it is no denial.</summary>
    Unknown,
  }

  private async Task<MemberAccess> MemberAccessLockedAsync(
      ICollabMember member,
      CancellationToken cancellationToken)
  {
    try
    {
      return await member.RecheckAccessAsync(cancellationToken) ? MemberAccess.Allowed : MemberAccess.Denied;
    }
    catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
    {
      throw;
    }
    catch (Exception error)
    {
      try
      {
        log?.Invoke($"collab: room \"{DocId}\" could not recheck member access: {error.Message}");
      }
      catch (Exception)
      {
        // A failed logger must not keep a revoked member active.
      }

      return MemberAccess.Unknown;
    }
  }

  internal ValueTask ReceiveAsync(
      CollabMembership membership,
      byte[] frame,
      CancellationToken cancellationToken)
  {
    ArgumentNullException.ThrowIfNull(frame);

    return new ValueTask(RunAsync(
        async () =>
        {
          if (!PurgeRequested && state == RoomState.Ready && members.Contains(membership))
          {
            await ReceiveLocked(membership, frame);
          }
        },
        cancellationToken));
  }

  internal ValueTask LeaveAsync(CollabMembership membership)
  {
    return new ValueTask(RunAsync(
        () =>
        {
          if (RemoveMemberLocked(membership))
          {
            WithdrawAwarenessLocked(membership);
            UpdateEvictionLocked();
            RecordActivityLocked(membership.Member.ActorId, CollabActivityKind.Left);
          }

          return Task.CompletedTask;
        },
        CancellationToken.None));
  }

  /// <summary>
  /// An edit whose ops are planned against the live doc, inside the lane,
  /// after the duplicate and precondition checks. The planned update must fit
  /// one sync frame, or nothing is applied and the answer is TooLarge.
  /// </summary>
  internal Task<CollabEditResult?> EditAsync(
      Func<YDoc, CancellationToken, ValueTask<IReadOnlyList<CollabEditOp>>> planOps,
      string operationId,
      ReadOnlyMemory<byte> digest,
      string? actorId,
      CollabEditPrecondition? expect,
      Func<YDoc, CollabEditReceipt?, CancellationToken, ValueTask>? applied,
      CollabRecordNote? note,
      CancellationToken cancellationToken)
  {
    ArgumentNullException.ThrowIfNull(planOps);

    return EditCoreAsync(planOps, gateFrameSize: true, operationId, digest, actorId, expect, applied, cancellationToken, note: note);
  }

  /// <summary>
  /// Block-level edits from POST /sync/{doc}/edit. Null when the room has
  /// already closed — the caller should retry on a fresh room.
  ///
  /// <c>expect</c> is the journal head the caller saw. It is checked after the
  /// op-id lookup, so a committed retry still gets its own receipt, and in the
  /// same lane hold as the apply, so nothing can land between check and write.
  /// </summary>
  internal Task<CollabEditResult?> EditAsync(
      IReadOnlyList<CollabEditOp> ops,
      string operationId,
      ReadOnlyMemory<byte> digest,
      string? actorId,
      CollabEditPrecondition? expect,
      CancellationToken cancellationToken)
  {
    ArgumentNullException.ThrowIfNull(ops);

    // Ungated: /edit keeps its own outcomes and pays for no scratch copy.
    return EditCoreAsync(
        (_, _) => ValueTask.FromResult(ops),
        gateFrameSize: false,
        operationId,
        digest,
        actorId,
        expect,
        null,
        cancellationToken);
  }

  /// <summary>
  /// Runs <paramref name="planOps"/> in the lane after the precondition check, then stops: no op-id
  /// lookup, nothing applied or journalled. A plan that ran answers
  /// <see cref="CollabEditStatus.Previewed"/> with the head it planned against.
  /// </summary>
  internal Task<CollabEditResult?> PreviewAsync(
      Func<YDoc, CancellationToken, ValueTask<IReadOnlyList<CollabEditOp>>> planOps,
      CollabEditPrecondition? expect,
      CancellationToken cancellationToken)
  {
    ArgumentNullException.ThrowIfNull(planOps);

    return EditCoreAsync(planOps, gateFrameSize: false, "", default, null, expect, null, cancellationToken, dryRun: true);
  }

  private Task<CollabEditResult?> EditCoreAsync(
      Func<YDoc, CancellationToken, ValueTask<IReadOnlyList<CollabEditOp>>> planOps,
      bool gateFrameSize,
      string operationId,
      ReadOnlyMemory<byte> digest,
      string? actorId,
      CollabEditPrecondition? expect,
      Func<YDoc, CollabEditReceipt?, CancellationToken, ValueTask>? applied,
      CancellationToken cancellationToken,
      bool dryRun = false,
      CollabRecordNote? note = null)
  {
    return RunAsync<CollabEditResult?>(
        async () =>
        {
          if (PurgeRequested)
          {
            return new CollabEditResult(CollabEditStatus.Purged, null);
          }

          if (state == RoomState.Closed)
          {
            return null;
          }

          if (state == RoomState.New)
          {
            if (await TryLoadLocked() is { } failure)
            {
              await CloseRoomLocked(null);

              return new CollabEditResult(
                  failure.OpenOutcome switch
                  {
                    CollabDocumentOpenOutcome.Purged => CollabEditStatus.Purged,
                    CollabDocumentOpenOutcome.DocumentOpenElsewhere => CollabEditStatus.Unavailable,
                    _ => CollabEditStatus.SeedFailed,
                  },
                  failure.Error);
            }
          }

          if (PurgeRequested)
          {
            return new CollabEditResult(CollabEditStatus.Purged, null);
          }

          if (session is not null && !dryRun)
          {
            CollabOperationLookup committed;

            try
            {
              using var deadline = new CancellationTokenSource(options.CommitTimeout, timeProvider);
              using var bounded = CancellationTokenSource.CreateLinkedTokenSource(
                  lifetime.Token,
                  deadline.Token);
              committed = await session.FindCommittedAsync(operationId, digest, bounded.Token);
            }
            catch (Exception error)
            {
              await FailCommitLocked("look up an operation id", error);

              return new CollabEditResult(CollabEditStatus.Unavailable, null);
            }

            // A room this request loaded has no member to arm its eviction,
            // and every early return below would otherwise keep the journal lock.
            switch (committed.Outcome)
            {
              case CollabOperationLookupOutcome.Duplicate:
                UpdateEvictionLocked();

                return new CollabEditResult(
                    CollabEditStatus.Applied,
                    null,
                    new CollabEditReceipt(tag, committed.ServerSequence));

              case CollabOperationLookupOutcome.Conflict:
                UpdateEvictionLocked();

                return new CollabEditResult(CollabEditStatus.Conflict, null);
            }
          }

          if (session is not null)
          {
            if (expect is not null &&
                (!string.Equals(expect.Lineage, tag.Lineage, StringComparison.Ordinal) ||
                 expect.Sequence != committedThrough))
            {
              UpdateEvictionLocked();

              return new CollabEditResult(
                  CollabEditStatus.PreconditionFailed,
                  null,
                  new CollabEditReceipt(tag, committedThrough));
            }
          }

          IReadOnlyList<CollabEditOp> ops;

          try
          {
            ops = await planOps(doc!, lifetime.Token);

            if (gateFrameSize && ops.Count > 0 && !await FitsOneFrameLocked(ops))
            {
              UpdateEvictionLocked();

              return new CollabEditResult(
                  CollabEditStatus.TooLarge,
                  new CollabEditException("collab: the restore is larger than one update may be."));
            }
          }
          catch (CollabEditException refusal)
          {
            UpdateEvictionLocked();

            return new CollabEditResult(RefusalStatus(refusal), refusal);
          }
          catch (CollabTransientException overloaded)
          {
            UpdateEvictionLocked();

            return new CollabEditResult(CollabEditStatus.Overloaded, overloaded);
          }
          catch
          {
            // Planning only reads the live doc, so the room stays open.
            UpdateEvictionLocked();

            throw;
          }

          if (dryRun)
          {
            UpdateEvictionLocked();

            return new CollabEditResult(CollabEditStatus.Previewed, null, new CollabEditReceipt(tag, committedThrough));
          }

          localUpdates.Clear();

          if (session is null)
          {
            try
            {
              await converter.ApplyOpsAsync(doc!, ops, lifetime.Token);
            }
            catch (CollabEditException refusal)
            {
              return new CollabEditResult(RefusalStatus(refusal), refusal);
            }
            catch (CollabTransientException overloaded)
            {
              return new CollabEditResult(CollabEditStatus.Overloaded, overloaded);
            }
            finally
            {
              PublishLocalUpdatesLocked();
              UpdateEvictionLocked();
            }

            CompactIfOversizedLocked();
            await SettleInFlightPersistLocked();

            try
            {
              await PersistLocked(lifetime.Token);
            }
            catch (Exception error) when (!lifetime.IsCancellationRequested)
            {
              log?.Invoke(
                  $"collab: room \"{DocId}\" could not persist an edit, retrying: {error.Message}");
              SchedulePersistLocked();
            }

            MarkDirtyLocked();

            if (applied is not null)
            {
              await applied(doc!, null, lifetime.Token);
            }

            return new CollabEditResult(CollabEditStatus.Applied, null);
          }

          var stateBefore = doc!.EncodeStateVector();

          try
          {
            await converter.ApplyOpsAsync(doc!, ops, lifetime.Token);

            // An edit that changed nothing (the same data again, or rich text
            // spelled differently) wrote no bytes: applied, nothing to append.
            if (localUpdates.Count == 0 && doc!.EncodeStateVector().AsSpan().SequenceEqual(stateBefore))
            {
              UpdateEvictionLocked();

              var unchanged = new CollabEditReceipt(tag, committedThrough);

              if (applied is not null)
              {
                await applied(doc!, unchanged, lifetime.Token);
              }

              return new CollabEditResult(CollabEditStatus.Applied, null, unchanged);
            }

            // One update is what the append journals; zero with a moved doc,
            // or many, means bytes the journal would never see.
            if (localUpdates.Count != 1)
            {
              throw new InvalidOperationException(
                  $"collab: applying an edit emitted {localUpdates.Count} local updates.");
            }
          }
          catch (CollabEditException refusal)
          {
            localUpdates.Clear();
            UpdateEvictionLocked();

            return new CollabEditResult(RefusalStatus(refusal), refusal);
          }
          catch (CollabTransientException overloaded)
          {
            // Thrown before the first write, so unlike the catch below it
            // holds no unjournalled state and must not close the room.
            localUpdates.Clear();
            UpdateEvictionLocked();

            return new CollabEditResult(CollabEditStatus.Overloaded, overloaded);
          }
          catch (Exception error)
          {
            // Not a refusal: the converter may have written part of the edit
            // and still failed, and a write-time failure can retain that
            // mutation without emitting an update at all (see YDocConverter).
            // The room is holding state no append can journal, so it goes
            // rather than serving an export or a later edit from it.
            localUpdates.Clear();
            await FailCommitLocked("apply an edit", error);

            return new CollabEditResult(CollabEditStatus.Unavailable, null);
          }

          var update = localUpdates[0];
          var sequence = await AppendCommittedLocked(
              operationId,
              actorId,
              CollabOperationSource.HttpEdit,
              update,
              digest,
              note);

          if (sequence is null)
          {
            return new CollabEditResult(CollabEditStatus.Unavailable, null);
          }

          PublishLocalUpdatesLocked();
          CompactIfOversizedLocked();
          SchedulePersistLocked();
          MarkDirtyLocked();
          UpdateEvictionLocked();

          var receipt = new CollabEditReceipt(tag, sequence.Value);

          // In the lane, so no peer write lands between the edit and what the caller reads here.
          if (applied is not null)
          {
            await applied(doc!, receipt, lifetime.Token);
          }

          return new CollabEditResult(CollabEditStatus.Applied, null, receipt);
        },
        cancellationToken);
  }

  /// <summary>
  /// Without this, an update past the transport or store limit fails the
  /// commit and closes the room for every member.
  /// </summary>
  private async Task<bool> FitsOneFrameLocked(IReadOnlyList<CollabEditOp> ops)
  {
    return await PlannedFrameBytesAsync(doc!, converter, ops, lifetime.Token) <= FrameLimit(options);
  }

  /// <summary>The most bytes one planned update's frames may take.</summary>
  internal static long FrameLimit(CollabRoomOptions options)
  {
    // 0 means unset, as in the options. With no announced limit, 1 MiB, the
    // local store's default, stands in. A custom store's own limit is unknown.
    var limit = options.AnnouncedMaxMessageBytes is > 0 ? options.AnnouncedMaxMessageBytes.Value : 1 << 20;

    if (options.MaxUpdateBytes is { } storeLimit)
    {
      // The store counts update bytes and this counts frame bytes, which
      // are a few more: the gate errs on the safe side.
      limit = Math.Min(limit, storeLimit);
    }

    return limit;
  }

  /// <summary>
  /// The bytes of the update frames applying <paramref name="ops"/> to
  /// <paramref name="live"/> would broadcast, measured on a scratch copy.
  /// </summary>
  internal static async Task<long> PlannedFrameBytesAsync(
      YDoc live,
      ICollabDocConverter converter,
      IReadOnlyList<CollabEditOp> ops,
      CancellationToken cancellationToken)
  {
    return (await ApplyToScratchAsync(live, converter, ops, cancellationToken)).FrameBytes;
  }

  /// <summary>
  /// Applies <paramref name="ops"/> to a copy of <paramref name="live"/> and counts the frames it would broadcast.
  /// </summary>
  internal static async Task<(YDoc Scratch, long FrameBytes)> ApplyToScratchAsync(
      YDoc live,
      ICollabDocConverter converter,
      IReadOnlyList<CollabEditOp> ops,
      CancellationToken cancellationToken)
  {
    var scratch = new YDoc();
    long frameBytes = 0;

    scratch.ApplyUpdate(live.EncodeStateAsUpdate());
    // Same id and next clock as the live doc, so the varints match exactly.
    scratch.AdoptClientId(live.ClientId);
    // The emitted update, not a state diff: a diff carries the doc's whole
    // delete set, and the room broadcasts only the transaction's own update.
    scratch.LocalUpdateEmitted += update =>
        frameBytes += SyncWire.Encode(new SyncUpdateFrame(update)).Length;

    await converter.ApplyOpsAsync(scratch, ops, cancellationToken);

    return (scratch, frameBytes);
  }

  /// <summary>
  /// The export and the head it reflects, read in one lane hold so no edit
  /// can land between them. Null when the room has already closed.
  /// </summary>
  internal Task<CollabStateResult?> StateAsync(CancellationToken cancellationToken)
  {
    return RunAsync<CollabStateResult?>(
        async () =>
        {
          if (PurgeRequested)
          {
            return new CollabStateResult(CollabStateStatus.Purged, []);
          }

          if (state == RoomState.Closed)
          {
            return null;
          }

          if (state == RoomState.New && await TryLoadLocked() is { } failure)
          {
            await CloseRoomLocked(null);

            return new CollabStateResult(
                failure.OpenOutcome switch
                {
                  CollabDocumentOpenOutcome.Purged => CollabStateStatus.Purged,
                  CollabDocumentOpenOutcome.DocumentOpenElsewhere => CollabStateStatus.Unavailable,
                  _ => CollabStateStatus.SeedFailed,
                },
                [],
                Error: failure.Error);
          }

          if (PurgeRequested)
          {
            return new CollabStateResult(CollabStateStatus.Purged, []);
          }

          // A room this read loaded has no member to arm its eviction.
          UpdateEvictionLocked();

          byte[] json;

          try
          {
            json = DocEndpointClient.Serialize(await converter.ExportAsync(doc!, cancellationToken));
          }
          catch (Exception error)
          {
            log?.Invoke($"collab: room \"{DocId}\" could not export its state: {error.Message}");

            return new CollabStateResult(
                error is CollabTransientException ? CollabStateStatus.Overloaded : CollabStateStatus.ExportFailed,
                [],
                Error: error);
          }

          return new CollabStateResult(
              CollabStateStatus.Ready,
              json,
              session is null ? null : new CollabEditReceipt(tag, committedThrough));
        },
        cancellationToken);
  }

  /// <summary>
  /// Publishes a checkpoint through everything committed so far. The room
  /// drives this itself off the thresholds; this entry is what lets a host
  /// (and the tests) ask for one directly. False when there is nothing new to
  /// publish.
  /// </summary>
  internal Task<bool> CheckpointAsync(CancellationToken cancellationToken)
  {
    return RunAsync(CheckpointLocked, cancellationToken);
  }

  /// <summary>
  /// Refused while the engine holds pending state: a checkpoint is replayed
  /// INSTEAD of the operations it covers, and an encode taken over parked
  /// structs is not a state those operations would rebuild. The counters are
  /// left alone there on purpose, so the next commit — which is what makes
  /// the missing dependency arrive — tries again immediately.
  /// </summary>
  private async Task<bool> CheckpointLocked()
  {
    if (PurgeRequested ||
        state != RoomState.Ready ||
        session is null ||
        committedThrough == checkpointedThrough ||
        doc!.HasPending)
    {
      return false;
    }

    operationsSinceCheckpoint = 0;
    bytesSinceCheckpoint = 0;

    try
    {
      using var deadline = new CancellationTokenSource(options.CommitTimeout, timeProvider);
      using var bounded = CancellationTokenSource.CreateLinkedTokenSource(
          lifetime.Token,
          deadline.Token);

      await session.WriteCheckpointAsync(
          new CollabOperationCheckpoint(committedThrough, doc.EncodeStateAsUpdate()),
          bounded.Token);
    }
    catch (Exception error) when (
        error is CollabOperationFenceLostException or
            ArgumentOutOfRangeException or
            InvalidDataException)
    {
      // A lost fence (another process owns the document), a sequence the
      // store refused (this room's idea of what is committed is wrong)
      // and a journal it cannot read (the crash table's "fail closed;
      // never silently re-seed"). None of the three heals by retrying.
      await FailCommitLocked("publish a checkpoint", error);

      return false;
    }
    catch (Exception error)
    {
      // Everything else — a disk hiccup, a store timeout. A checkpoint
      // is only a replay accelerator, so a failed one leaves the room
      // holding nothing the journal lacks; evicting a roomful of people
      // from a document they can still edit would be the worse answer,
      // and checkpointedThrough is left alone so the next attempt
      // retries. Bounded, though: a session that can never checkpoint
      // again reads exactly like a hiccup, and the cadence would retry
      // forever.
      if (++checkpointFailures >= CheckpointFailureLimit)
      {
        await FailCommitLocked("publish a checkpoint", error);

        return false;
      }

      log?.Invoke(
          $"collab: room \"{DocId}\" could not publish a checkpoint " +
          $"({checkpointFailures} of {CheckpointFailureLimit}), retrying later: {error.Message}");

      return false;
    }

    checkpointFailures = 0;
    checkpointedThrough = committedThrough;

    // MarkDirty deliberately arms no timer on a journal room, so the
    // projection a checkpoint earns has to be armed here — and marked
    // owed, because this arming is dropped when a save is in flight.
    projectionOwed = true;
    MarkDirtyLocked();
    ScheduleExportLocked();

    return true;
  }

  internal Task<CollabResetResult?> ResetAsync(CancellationToken cancellationToken)
  {
    return RunAsync<CollabResetResult?>(
        async () =>
        {
          if (PurgeRequested)
          {
            return new CollabResetResult(CollabResetStatus.Purged, null, null);
          }

          if (state == RoomState.Closed)
          {
            return null;
          }

          if (operationStore is not null)
          {
            if (state == RoomState.New)
            {
              try
              {
                var open = await TryOpenJournalLocked();

                if (PurgeRequested)
                {
                  return new CollabResetResult(CollabResetStatus.Purged, null, null);
                }

                if (open != CollabDocumentOpenOutcome.Opened)
                {
                  await CloseRoomLocked(null);

                  return new CollabResetResult(
                      open == CollabDocumentOpenOutcome.Purged
                        ? CollabResetStatus.Purged
                        : CollabResetStatus.Unavailable,
                      null,
                      null);
                }

                // An already-journalled document is HYDRATED here, so the
                // flush below can run at all: nobody is in the room to have
                // projected, and the record this is about to be rebaselined
                // from is only as fresh as the last projection. A document
                // the journal has never held has nothing to project.
                if (session!.OpenResult.Head is not null)
                {
                  NewDocLocked();

                  try
                  {
                    await LoadFromJournalLocked(migrate: false);
                    state = RoomState.Ready;
                  }
                  catch (Exception error)
                  {
                    // A journal this engine cannot replay. The warm load fails
                    // on the same record, so nobody could have been served this
                    // history and none of it is recoverable — and the reset is
                    // about to throw it away regardless. Rebaseline without the
                    // flush rather than refuse the only door left open.
                    log?.Invoke(
                        $"collab: room \"{DocId}\" could not replay its journal before a reset, " +
                        $"so the reset drops it: {error.Message}");
                  }
                }
                else
                {
                  // A store that does not import working sets itself never
                  // seeded this document. Adopt the working copy first, as the
                  // built-in journal's import does, so the flush below sends
                  // its edits to the endpoint this reset rebaselines from.
                  NewDocLocked();

                  if (await TryAdoptWorkingSetLocked())
                  {
                    state = RoomState.Ready;
                  }
                }
              }
              catch (Exception error)
              {
                await CloseRoomLocked(null);

                return new CollabResetResult(CollabResetStatus.SeedFailed, null, error);
              }
            }

            if (PurgeRequested)
            {
              return new CollabResetResult(CollabResetStatus.Purged, null, null);
            }

            if (state == RoomState.Ready)
            {
              // The new lineage is baselined from the consumer's record, and
              // the demotion left that record only as fresh as the last
              // projection. Without this the reset drops every operation
              // acknowledged since then, and an old-lineage operation can
              // never be replayed into the new lineage. A host that saved
              // first answers this PUT 409 and its own copy still wins.
              //
              // NOT under the caller's token: a client that disconnects
              // mid-flush would leave the record stale and the rebaseline
              // would then take it, which is the loss this exists to stop.
              try
              {
                await FlushLocked(CancellationToken.None);
              }
              catch (Exception error)
              {
                log?.Invoke(
                    $"collab: room \"{DocId}\" could not flush before a reset: {error.Message}");
              }
            }

            // Strict, unlike the load path: a copy left beside the new lineage
            // holds what this reset threw away, and a lost journal would adopt
            // it again. Refused before anything is reset, so a retry is clean.
            try
            {
              await store.RetireAsync(DocId, lifetime.Token);
            }
            catch (Exception error) when (!lifetime.IsCancellationRequested)
            {
              log?.Invoke(
                  $"collab: room \"{DocId}\" could not retire its working set, so the reset is refused: {error.Message}");

              // A format-1 room loaded for this reset was not migrated, so
              // it must not go on serving.
              if (state == RoomState.Ready && tag.Format == CollabWorkingSetTag.CurrentFormat)
              {
                UpdateEvictionLocked();
              }
              else
              {
                await CloseRoomLocked(null);
              }

              return new CollabResetResult(CollabResetStatus.Unavailable, null, error);
            }

            var head = session!.OpenResult.Head;
            var current = head is null
                ? tag
                : new CollabWorkingSetTag(head.Format, head.Epoch, head.Lineage);

            try
            {
              var next = await ResetJournalLocked(current);
              await CloseRoomLocked(CollabCloseReason.Reset);

              return new CollabResetResult(CollabResetStatus.Reset, next, null);
            }
            catch (Exception error)
            {
              await FailCommitLocked("reset the document", error);

              return new CollabResetResult(CollabResetStatus.Unavailable, null, error);
            }
          }

          var legacyCurrent = tag;

          if (state == RoomState.New)
          {
            var stored = await store.ReadAsync(DocId, cancellationToken);
            legacyCurrent = stored?.Tag ?? legacyCurrent;
          }

          await SettleInFlightPersistLocked();

          if (PurgeRequested)
          {
            return new CollabResetResult(CollabResetStatus.Purged, null, null);
          }

          var legacyNext = new CollabWorkingSetTag(
              CollabWorkingSetTag.CurrentFormat,
              legacyCurrent.Epoch + 1,
              CollabWorkingSetTag.NewLineage());

          cancellationToken.ThrowIfCancellationRequested();
          await store.ResetAsync(DocId, legacyNext, lifetime.Token);
          await CloseRoomLocked(CollabCloseReason.Reset);

          return new CollabResetResult(CollabResetStatus.Reset, legacyNext, null);
        },
        cancellationToken);
  }

  internal Task PurgeAsync(CancellationToken cancellationToken)
  {
    RequestPurge();

    return RunAsync(
        async () =>
        {
          if (state == RoomState.Closed)
          {
            return;
          }

          if (inFlightSave is { } save)
          {
            try
            {
              await save;
            }
            catch (Exception)
            {
              // A failed export does not block deletion.
            }

            inFlightSave = null;
          }

          await SettleInFlightPersistLocked();
          await CloseRoomLocked(CollabCloseReason.Forbidden);
        },
        cancellationToken);
  }

  /// <summary>
  /// The token bounds the FLUSH, not the close: the server is going down, so
  /// a room whose store or endpoint fails still closes — otherwise one sick
  /// room would hold the shutdown open forever.
  /// </summary>
  internal async Task DrainAsync(CancellationToken cancellationToken)
  {
    await RunAsync(
        async () =>
        {
          if (state == RoomState.Ready)
          {
            try
            {
              await FlushLocked(cancellationToken);
            }
            catch (Exception error)
            {
              log?.Invoke(
                  $"collab: room \"{DocId}\" could not flush while draining: {error.Message}");
            }
          }

          if (state != RoomState.Closed)
          {
            await CloseRoomLocked(CollabCloseReason.Draining);
          }
        },
        CancellationToken.None);

    // The close above emits the last Left of every session and the pump runs
    // OFF the lane, so waiting is what makes a graceful shutdown deliver them.
    // TWO independent escapes, because they answer different failures: the
    // timeout bounds a host that hangs — no dependency holds the shutdown
    // open, in the shape of the session release in CloseRoomLocked — and the
    // token is the caller aborting its own shutdown, which nothing here should
    // be able to outlast. The token bounding this wait does not make it bound
    // the CLOSE; the close is already done above.
    var settling = SettleAsync();

    try
    {
      await settling.WaitAsync(options.CommitTimeout, timeProvider, cancellationToken);
    }
    catch (TimeoutException)
    {
      AbandonActivityDispatch(settling, "the observer is past its bound");
    }
    catch (OperationCanceledException)
    {
      AbandonActivityDispatch(settling, "the drain was cancelled");
    }
  }

  /// <summary>
  /// The drain's wait ended and the settle did not. Nothing will await that
  /// task again, so its outcome is observed here: an unobserved fault on a
  /// task nobody holds is a process-level event, not a room-level one.
  /// </summary>
  private void AbandonActivityDispatch(Task settling, string why)
  {
    _ = settling.ContinueWith(
        static settled => { _ = settled.Exception; },
        CancellationToken.None,
        TaskContinuationOptions.OnlyOnFaulted | TaskContinuationOptions.ExecuteSynchronously,
        TaskScheduler.Default);

    log?.Invoke(
        $"collab: room \"{DocId}\" abandoned its activity dispatch while draining: {why}");
  }

  /// <summary>
  /// Test hook: whether a working-set write runs beside the lane. Its finish
  /// is posted back to the lane later, and a finish that lands during a drain
  /// queues the drain's settle behind it.
  /// </summary>
  internal Task<bool> PersistInFlightAsync()
  {
    return RunAsync(() => Task.FromResult(inFlightPersist is not null), CancellationToken.None);
  }

  /// <summary>
  /// Completes once every lane operation queued before it has run AND the
  /// activity those operations handed to the host has been delivered. That
  /// second half awaits HOST code and carries no bound of its own, so a caller
  /// that must not hang has to bound it. <see cref="DrainAsync"/> bounds it
  /// twice — by <see cref="CollabRoomOptions.CommitTimeout"/> for a host that
  /// hangs, and by its caller's token for a shutdown that is itself aborted —
  /// and abandons the wait either way.
  /// </summary>
  internal async Task SettleAsync()
  {
    await RunAsync(() => Task.CompletedTask, CancellationToken.None);

    Task pending;

    // Read AFTER the lane pass: every enqueue a queued operation makes has
    // happened by then, so this is the pump that will drain them.
    lock (activityQueue)
    {
      pending = activityDispatch;
    }

    await pending;
  }

  /// <summary>
  /// Idempotent; also runs when the room closes itself. The lane is left
  /// alone on purpose: a late timer or save continuation may still enter it,
  /// and a SemaphoreSlim holds no unmanaged resources until its wait handle
  /// is read.
  /// </summary>
  public void Dispose()
  {
    if (disposed)
    {
      return;
    }

    disposed = true;
    exportTimer.Dispose();
    evictionTimer.Dispose();
    persistTimer.Dispose();
    lifetime.Cancel();
    lifetime.Dispose();
    frameSection.Dispose();

    if (doc is not null)
    {
      doc.LocalUpdateEmitted -= OnLocalUpdate;
      doc = null;
    }
  }

  private async Task<T> RunAsync<T>(
      Func<Task<T>> operation,
      CancellationToken cancellationToken)
  {
    await lane.WaitAsync(cancellationToken);

    try
    {
      return await operation();
    }
    finally
    {
      lane.Release();
    }
  }

  private async Task RunAsync(Func<Task> operation, CancellationToken cancellationToken)
  {
    await RunAsync<object?>(
        async () =>
        {
          await operation();

          return null;
        },
        cancellationToken);
  }

  /// <summary>Fire-and-forget lane entry for timer callbacks; nothing here may throw past the lane.</summary>
  private void Post(Func<Task> operation)
  {
    _ = PostAsync(operation);
  }

  private async Task PostAsync(Func<Task> operation)
  {
    try
    {
      await RunAsync(operation, CancellationToken.None);
    }
    catch (ObjectDisposedException)
    {
      // A timer or save continuation that outlived the room.
    }
    catch (Exception error)
    {
      log?.Invoke($"collab: room \"{DocId}\" background work failed: {error.Message}");
    }
  }

  /// <summary>
  /// Hands one moment of a member's presence to the host's observer.
  ///
  /// Called with the lane HELD, and it must stay that way: the decision needs
  /// the room's state. The CALL does not, so it is dispatched off the lane —
  /// an observer is not the operation store. A slow one must not stall the
  /// document and a throwing one must not close it, which is the opposite of
  /// what <see cref="FailCommitLocked"/> does for a failed append. Failures
  /// reach the log and nowhere else.
  ///
  /// The token is None on purpose: the room's lifetime is cancelled AND
  /// disposed when it closes, and a report the room already decided to make
  /// should still be attempted after that.
  /// </summary>
  private void RecordActivityLocked(string? actorId, CollabActivityKind kind)
  {
    // A connection with no verified identity produces no call of any kind: an
    // unknown person stays unknown rather than getting a fabricated key.
    // Bound as non-null locals, because both are captured by the dispatch
    // below and a lambda does not inherit a narrowed flow state.
    if (actorId is not { } actor)
    {
      return;
    }

    if (activityObserver is not { } observer)
    {
      return;
    }

    var at = timeProvider.GetUtcNow();

    // Ahead of every branch below, so the bound does not depend on which kind
    // arrived or on the heartbeat being REPORTED: a suppressed one returns
    // without stamping, and a room whose heartbeats have stopped altogether
    // still sees the joins and leaves of whoever arrives after it. Sweeping
    // before the suppression test rather than after cannot change its answer:
    // the test silences an actor only while its stamp is YOUNGER than the
    // window, and the sweep only drops stamps at or past it, so the two can
    // never contend for the same entry.
    if (activityStamps.Count > ActivityStampLimit)
    {
      SweepActivityStampsLocked(at);
    }

    if (kind is CollabActivityKind.Active or CollabActivityKind.Edited)
    {
      if (activityStamps.TryGetValue(actor, out var reported) &&
          at - reported < ActivityWindow)
      {
        return;
      }

      // Stamped only where a call is actually made. Stamping a SUPPRESSED one
      // would slide the window along with the traffic and silence a busy
      // actor for as long as it kept sending.
      activityStamps[actor] = at;
    }

    PendingActivity? dropped = null;

    lock (activityQueue)
    {
      if (activityQueue.Count == ActivityQueueLimit)
      {
        // HEARTBEATS are sacrificed first, oldest of them, and a session
        // boundary only when no heartbeat is left to give up. The two classes
        // cost different things: a lost Active or Edited costs the host one
        // stale "last seen", which the next heartbeat corrects, while a lost
        // Left strands its Joined and leaves that person in the document for
        // good — the very outcome Joined and Left are exempt from
        // ActivityWindow to prevent. Oldest within each class, because the
        // newest records are the ones that say who is here now.
        var victim = OldestExpendableActivity();
        dropped = victim.Value;
        activityQueue.Remove(victim);
      }

      activityQueue.AddLast(new PendingActivity(actor, at, kind));

      if (!activityPumping)
      {
        activityPumping = true;
        activityDispatch = Task.Run(() => PumpActivityAsync(observer));
      }
    }

    if (dropped is { } lost)
    {
      try
      {
        log?.Invoke(
            $"collab: room \"{DocId}\" dropped an activity record ({lost.Kind}) " +
            $"for \"{lost.Actor}\"; the activity observer is behind");
      }
      catch (Exception)
      {
        // A failed logger must not stop member cleanup.
      }
    }
  }

  /// <summary>
  /// Drops every stamp <see cref="ActivityWindow"/> no longer covers. The
  /// suppression test above is the map's ONLY reader and it admits anything
  /// that old, so those entries can no longer change an outcome — the map
  /// records who must stay quiet, not who was here. Call with the lane HELD.
  ///
  /// AGE is the only test allowed to drop a stamp. Dropping the LEAVER'S OWN
  /// on its way out looks like the obvious alternative and is wrong: a
  /// reconnect inside the window would be reported Active a second time.
  ///
  /// The map may still sit above the limit afterwards. Past this many actors
  /// all active within ONE window there is nothing inert left to give up, and
  /// a live stamp is never sacrificed for the count.
  ///
  /// One residue remains, and a timer is the only thing that would close it:
  /// a room that records NO further activity of any kind — nobody joins,
  /// leaves, edits or heartbeats again — holds what it has until it is
  /// evicted. That costs a bounded amount of memory for as long as the room
  /// stays loaded, which is not worth a wakeup per room.
  /// </summary>
  private void SweepActivityStampsLocked(DateTimeOffset at)
  {
    foreach (var (actor, reported) in activityStamps)
    {
      if (at - reported >= ActivityWindow)
      {
        activityStamps.Remove(actor);
      }
    }
  }

  /// <summary>
  /// The record a full queue gives up: the oldest heartbeat if it holds one,
  /// else the oldest record of any kind. Call with activityQueue's lock held,
  /// and only when the queue is full, so the fallback is never null.
  /// </summary>
  private LinkedListNode<PendingActivity> OldestExpendableActivity()
  {
    for (var node = activityQueue.First; node is not null; node = node.Next)
    {
      if (node.Value.Kind is CollabActivityKind.Active or CollabActivityKind.Edited)
      {
        return node;
      }
    }

    return activityQueue.First!;
  }

  /// <summary>
  /// Drains <see cref="activityQueue"/> on the pool, one call at a time so the
  /// host sees a room's activity in the order the room produced it. It NEVER
  /// takes the lane — that is the entire point of the seam, and a host that
  /// blocks in here must not stop the document.
  /// </summary>
  private async Task PumpActivityAsync(ICollabActivityObserver observer)
  {
    // The restart goes round in this same task, never a nested one: a
    // settle holding activityDispatch still waits for every record, and a
    // steady backlog holds no task per restart.
    while (!await DrainActivityAsync(observer))
    {
    }
  }

  /// <summary>
  /// Delivers records until the queue is empty. False if the host's own
  /// logger threw first: nothing else here is meant to, and it cannot be
  /// trusted to report itself. Left set, the pumping flag would make this
  /// room's activity dead for the rest of its life, so the pump goes round
  /// again now rather than leaving the records for whenever the next enqueue
  /// happens — a wait SettleAsync would otherwise return in front of.
  /// </summary>
  private async Task<bool> DrainActivityAsync(ICollabActivityObserver observer)
  {
    try
    {
      while (true)
      {
        PendingActivity next;

        lock (activityQueue)
        {
          if (activityQueue.Count == 0)
          {
            // Cleared under the same lock that would start the next pump, or
            // an enqueue racing this exit would find the flag set and queue
            // its record with nothing left to drain it.
            activityPumping = false;

            return true;
          }

          next = activityQueue.First!.Value;
          activityQueue.RemoveFirst();
        }

        try
        {
          await observer.RecordAsync(
              DocId,
              next.Actor,
              next.At,
              next.Kind,
              CancellationToken.None);
        }
        catch (Exception error)
        {
          log?.Invoke(
              $"collab: room \"{DocId}\" activity observer failed: {error.Message}");
        }
      }
    }
    catch (Exception)
    {
      return false;
    }
  }

  /// <summary>
  /// A random uint32 client id by construction, as a browser draws: two
  /// replicas sharing an id would corrupt the doc.
  /// </summary>
  private void NewDocLocked()
  {
    doc = new YDoc();
    doc.LocalUpdateEmitted += OnLocalUpdate;
  }

  private async Task<CollabDocumentOpenOutcome> TryOpenJournalLocked()
  {
    var open = await operationStore!.OpenAsync(DocId, lifetime.Token);

    if (open.Outcome == CollabDocumentOpenOutcome.Purged)
    {
      return CollabDocumentOpenOutcome.Purged;
    }

    if (open.Session is null)
    {
      log?.Invoke($"collab: document \"{DocId}\" is open in another process");

      return CollabDocumentOpenOutcome.DocumentOpenElsewhere;
    }

    session = open.Session;

    return CollabDocumentOpenOutcome.Opened;
  }

  /// <summary>Load-or-seed. Returns the failure instead of throwing so the join can report it.</summary>
  private async Task<LoadFailure?> TryLoadLocked()
  {
    try
    {
      NewDocLocked();

      if (operationStore is not null)
      {
        var open = await TryOpenJournalLocked();

        if (open != CollabDocumentOpenOutcome.Opened)
        {
          return new LoadFailure(open, null);
        }

        await LoadFromJournalLocked();
        state = RoomState.Ready;

        return null;
      }

      var stored = await store.ReadAsync(DocId, lifetime.Token);

      if (stored is not null)
      {
        RequireReadableFormat(stored.Tag.Format);
        tag = stored.Tag;
        HydrateLocked(stored.Updates);
      }

      if (frameCount == 0)
      {
        if (tag.Format != CollabWorkingSetTag.CurrentFormat)
        {
          // Nothing to migrate; the seed below writes the current format.
          tag = new CollabWorkingSetTag(
              CollabWorkingSetTag.CurrentFormat, tag.Epoch + 1, CollabWorkingSetTag.NewLineage());
        }

        await SeedLocked();
      }
      else if (tag.Format != CollabWorkingSetTag.CurrentFormat)
      {
        await MigrateWorkingSetLocked();
      }
      else if (CompactIfOversizedLocked())
      {
        try
        {
          await PersistLocked(lifetime.Token);
        }
        catch (Exception error) when (!lifetime.IsCancellationRequested)
        {
          // The doc and the stored blob are both fine; the compacted log is
          // retried like any other write once the room is Ready.
          log?.Invoke(
              $"collab: room \"{DocId}\" could not write its compacted working set, retrying: {error.Message}");
          persistFailures++;
          persistTimer.Change(Backoff(persistFailures), Timeout.InfiniteTimeSpan);
        }
      }

      state = RoomState.Ready;

      return null;
    }
    catch (Exception error)
    {
      log?.Invoke($"collab: room \"{DocId}\" could not load: {error.Message}");
      LoadHeldOff = migrationFailed || IsRuntimeLimit(error);

      return new LoadFailure(null, error);
    }
  }

  /// <summary>
  /// Committed data only: the baseline, then the checkpoint covering every
  /// operation through its sequence, then the tail that came after it. A
  /// document with no head has never been seeded, and seeding it is what mints
  /// its lineage.
  /// </summary>
  /// <param name="migrate">
  /// False only before a reset, which rebaselines from the endpoint in the
  /// current format anyway.
  /// </param>
  private async Task LoadFromJournalLocked(bool migrate = true)
  {
    var opened = session!.OpenResult;

    if (opened.Head is null)
    {
      await SeedJournalLocked();

      return;
    }

    RequireReadableFormat(opened.Head.Format);
    tag = new CollabWorkingSetTag(
        opened.Head.Format,
        opened.Head.Epoch,
        opened.Head.Lineage);
    committedThrough = opened.Head.DurableThrough;
    checkpointedThrough = opened.Checkpoint?.Through ?? 0;

    // The threshold counts what the checkpoint does not cover, so a room
    // inherits the uncovered tail rather than starting at zero. Counting only
    // this room's own commits would leave a document edited in short bursts
    // with a tail that grows across every reload and is never checkpointed.
    // The COUNT alone bounds that growth, so the inherited bytes are
    // deliberately not added: it would only make the first checkpoint of a
    // reloaded room come sooner, at the cost of a second thing to keep true.
    // Both operands are ulong and nothing on the LOAD path validates a custom
    // store's Checkpoint.Through against its Head.DurableThrough, so a store
    // answering with a checkpoint ahead of durable wraps this to a small
    // negative. Benign — the room just waits longer for its first checkpoint
    // — and unreachable through the built-in store, which refuses that write.
    operationsSinceCheckpoint = (long)(committedThrough - checkpointedThrough);
    StartVersionReadLocked();
    HydrateCommittedLocked(opened.Baseline);

    if (opened.Checkpoint is { } checkpoint)
    {
      HydrateCommittedLocked([checkpoint.State]);
    }

    HydrateCommittedLocked(
        [.. opened.Tail.Select(record => record.Update)]);

    if (migrate && tag.Format != CollabWorkingSetTag.CurrentFormat)
    {
      await MigrateJournalLocked();
    }

    // The journal is the record now, so a working set beside it is stale: a
    // lost journal or a swapped store would otherwise adopt it again.
    await DropWorkingSetLocked();

    // The previous room may have died with a projection owed — a crash, a
    // drain the endpoint refused, a converter refusal — and nothing else
    // would ever notice. This load-time PUT buys the record catching up
    // whenever a document is opened, and it is what a reset rebaselines
    // from. A SEED does not come through here: its record IS the source.
    MarkDirtyLocked();
  }

  /// <summary>
  /// The consumer's optimistic-concurrency handle, for a room whose content
  /// came from the journal instead of a seed. Nothing else sets it there, and
  /// nothing re-reads it afterwards — so without this GET no write-back the
  /// room ever makes carries Blok-Doc-Version, and a consumer has no basis to
  /// refuse a projection built before its own save. A journal-backed room
  /// writes back once per published checkpoint, and on eviction or drain.
  /// The BODY is discarded: the journal is what the document is.
  /// </summary>
  private void StartVersionReadLocked()
  {
    var reading = ReadProjectionVersionAsync();
    pendingVersion = reading;
    _ = ObserveVersionAsync(reading);
  }

  /// <summary>
  /// Best effort. The endpoint being unreachable must cost the write-back its
  /// header and nothing else — never the join the journal can serve on its own.
  /// </summary>
  private async Task<string?> ReadProjectionVersionAsync()
  {
    try
    {
      return (await endpoint.LoadAsync(DocId, lifetime.Token)).Version;
    }
    catch (Exception error) when (!lifetime.IsCancellationRequested)
    {
      log?.Invoke(
          $"collab: room \"{DocId}\" could not read the document version, so its write-back " +
          $"will carry none: {error.Message}");

      return null;
    }
  }

  private async Task ObserveVersionAsync(Task<string?> reading)
  {
    string? answered = null;

    try
    {
      answered = await reading;
    }
    catch (Exception)
    {
      // Only the room's own lifetime ends this read; there is nothing to apply.
    }

    Post(() =>
    {
      ApplyVersionLocked(reading, answered);

      return Task.CompletedTask;
    });
  }

  /// <summary>
  /// Idempotent: whichever of the observer and the settle gets there first
  /// wins. A read may only FILL the handle, never replace one — a projection
  /// the settle gave up waiting for goes out bare, and the version its answer
  /// carries is then newer than anything this read saw. Writing over it would
  /// be permanent: nothing re-reads the endpoint's version after load, so
  /// every later projection would be refusable and the room would sit on its
  /// journal fence retrying a PUT that can never land.
  /// </summary>
  private void ApplyVersionLocked(Task<string?> reading, string? answered)
  {
    if (!ReferenceEquals(reading, pendingVersion))
    {
      return;
    }

    pendingVersion = null;

    if (answered is not null && version is null)
    {
      version = answered;
    }
  }

  /// <summary>
  /// Waits out the load-time version read, where a PUT is about to be built.
  /// It has normally landed long before any projection — the earliest is a
  /// debounce away — so this is usually an already-completed task. Bounded
  /// because the lane is held: past the bound the projection goes without the
  /// header rather than holding the whole document up for it.
  /// </summary>
  private async Task SettleVersionLocked()
  {
    if (pendingVersion is not { } reading)
    {
      return;
    }

    try
    {
      ApplyVersionLocked(reading, await reading.WaitAsync(options.CommitTimeout, timeProvider));
    }
    catch (Exception error)
    {
      log?.Invoke(
          $"collab: room \"{DocId}\" is projecting before its version read finished: {error.Message}");
    }
  }

  private void HydrateCommittedLocked(IReadOnlyList<ReadOnlyMemory<byte>> updates)
  {
    foreach (var update in updates)
    {
      var bytes = update.ToArray();

      if (ApplyRemoteLocked(bytes) is null)
      {
        throw new InvalidDataException(
            $"collab: committed data for \"{DocId}\" could not be applied.");
      }

      AppendLocked(bytes);
    }
  }

  /// <summary>
  /// A document the journal has never held. The doc endpoint's JSON becomes the
  /// sequence-zero baseline under a fresh lineage, and the reset is awaited:
  /// a seed the journal did not take must fail the join rather than serve a
  /// history nothing recorded.
  /// </summary>
  private async Task SeedJournalLocked()
  {
    if (await TryAdoptWorkingSetLocked())
    {
      return;
    }

    var loaded = await endpoint.LoadAsync(DocId, lifetime.Token);
    version = loaded.Version;
    localUpdates.Clear();

    if (loaded.Data is not null)
    {
      await converter.SeedAsync(doc!, loaded.Data, lifetime.Token);
    }

    var baseline = new List<ReadOnlyMemory<byte>>();

    foreach (var update in localUpdates)
    {
      AppendLocked(update);
      baseline.Add(update);
    }

    localUpdates.Clear();

    var head = await session!.ResetAsync(
        new CollabOperationReset(
            CollabWorkingSetTag.CurrentFormat,
            Epoch: 0,
            CollabWorkingSetTag.NewLineage(),
            baseline),
        lifetime.Token);
    tag = new CollabWorkingSetTag(head.Format, head.Epoch, head.Lineage);
  }

  /// <summary>
  /// A working set left by a room that ran without the journal can hold edits
  /// the endpoint never got (a failed write-back, a hard kill). Its own frames
  /// and tag become the journal's baseline, so cached clients still merge.
  /// False when there is nothing to adopt. A copy in another format, or one
  /// that decodes but will not apply, throws and stays in place. A copy the
  /// store cannot decode reads as absent: the local store moves it aside as
  /// <c>.unreadable-*</c>, S3 leaves it, and neither is ever retired, so the
  /// room seeds from the endpoint and the bytes are kept for repair.
  /// </summary>
  private async Task<bool> TryAdoptWorkingSetLocked()
  {
    var stored = await store.ReadAsync(DocId, lifetime.Token);

    if (stored is null)
    {
      return false;
    }

    RequireReadableFormat(stored.Tag.Format);

    if (!CollabWorkingSetCodec.TryDecodeFrames(stored.Updates, out var frames))
    {
      throw new InvalidDataException(
          $"collab: the stored working set for \"{DocId}\" is not a valid update log.");
    }

    if (frames.Count == 0)
    {
      return false;
    }

    foreach (var frame in frames)
    {
      if (ApplyRemoteLocked(frame) is null)
      {
        throw new InvalidDataException(
            $"collab: a stored update for \"{DocId}\" could not be applied.");
      }
    }

    var adopted = stored.Tag.IsAnnounceable()
      ? stored.Tag
      : new CollabWorkingSetTag(CollabWorkingSetTag.CurrentFormat, 0, CollabWorkingSetTag.NewLineage());
    List<ReadOnlyMemory<byte>> baseline = [.. frames.Select(frame => (ReadOnlyMemory<byte>)frame)];

    // The STORED format: the fallback above stamps the current one on a
    // copy whose lineage is unusable, and that copy is still format 1.
    if (stored.Tag.Format != CollabWorkingSetTag.CurrentFormat)
    {
      await MigrateRichTextLocked();
      baseline = [doc!.EncodeStateAsUpdate()];
      adopted = new CollabWorkingSetTag(
          CollabWorkingSetTag.CurrentFormat, adopted.Epoch + 1, CollabWorkingSetTag.NewLineage());
    }

    var head = await session!.ResetAsync(
        new CollabOperationReset(
            adopted.Format,
            adopted.Epoch,
            adopted.Lineage,
            baseline),
        lifetime.Token);
    tag = new CollabWorkingSetTag(head.Format, head.Epoch, head.Lineage);

    // The endpoint may be behind what was adopted, so a projection is owed,
    // and write-backs need its version handle.
    StartVersionReadLocked();
    MarkDirtyLocked();

    // Only after the reset is durable: before it, the working set is the only copy.
    await DropWorkingSetLocked();

    return true;
  }

  /// <summary>
  /// Best effort: the journal already holds the content, so a failed retire
  /// costs no open, and the next load retries it. Retire, never delete: a
  /// delete is purge and would take quarantined bytes with it.
  /// </summary>
  private async Task DropWorkingSetLocked()
  {
    try
    {
      await store.RetireAsync(DocId, lifetime.Token);
    }
    catch (Exception error) when (!lifetime.IsCancellationRequested)
    {
      log?.Invoke($"collab: room \"{DocId}\" could not drop its stale working set: {error.Message}");
    }
  }

  /// <summary>Builds a standalone baseline; seeding the old doc would only make a diff.</summary>
  private async Task<CollabWorkingSetTag> ResetJournalLocked(CollabWorkingSetTag current)
  {
    var loaded = await endpoint.LoadAsync(DocId, lifetime.Token);
    var baseline = new List<ReadOnlyMemory<byte>>();
    var resetDoc = new YDoc();
    resetDoc.LocalUpdateEmitted += update => baseline.Add(update);

    if (loaded.Data is not null)
    {
      await converter.SeedAsync(resetDoc, loaded.Data, lifetime.Token);
    }

    var head = await session!.ResetAsync(
        new CollabOperationReset(
            CollabWorkingSetTag.CurrentFormat,
            current.Epoch + 1,
            CollabWorkingSetTag.NewLineage(),
            baseline),
        lifetime.Token);
    tag = new CollabWorkingSetTag(head.Format, head.Epoch, head.Lineage);

    return tag;
  }

  /// <summary>
  /// The runtime's own timeout or allocation budget, anywhere in the chain.
  /// Not a wait for a pooled engine: that says the host is busy, not that
  /// this document is too large.
  /// </summary>
  private static CollabEditStatus RefusalStatus(CollabEditException refusal)
  {
    return CollabDocConverter.IsTooLarge(refusal.InnerException)
      ? CollabEditStatus.TooLarge
      : CollabEditStatus.Invalid;
  }

  private static bool IsRuntimeLimit(Exception error)
  {
    for (var cause = error; cause is not null; cause = cause.InnerException)
    {
      if (cause is BlokDocumentConversionException
        {
          Reason: BlokConversionFailure.TimedOut or BlokConversionFailure.DocumentTooLarge,
        })
      {
        return true;
      }
    }

    return false;
  }

  /// <summary>
  /// Format 1 is read only to be migrated. Anything newer was written by a
  /// newer server, and reading it as ours could lose what that one stored.
  /// </summary>
  private void RequireReadableFormat(int format)
  {
    if (format is not (CollabWorkingSetTag.HtmlRichTextFormat or CollabWorkingSetTag.CurrentFormat))
    {
      throw new InvalidDataException(
          $"collab: the stored document \"{DocId}\" has format {format}; this server reads format " +
          $"{CollabWorkingSetTag.CurrentFormat} and migrates format {CollabWorkingSetTag.HtmlRichTextFormat}.");
    }
  }

  /// <summary>
  /// The doc half of a migration. Its update is never published: the caller
  /// commits the whole state instead.
  /// </summary>
  private async Task MigrateRichTextLocked()
  {
    try
    {
      await converter.MigrateRichTextAsync(doc!, lifetime.Token);
    }
    catch (Exception error) when (!lifetime.IsCancellationRequested)
    {
      migrationFailed = true;

      throw new InvalidDataException(
          $"collab: room \"{DocId}\" could not migrate its format-1 rich text, so the store keeps " +
          "format 1 and the next open tries again (for a very large field, raise the runtime's " +
          $"timeout): {error.Message}",
          error);
    }

    localUpdates.Clear();
  }

  /// <summary>
  /// Format 1 → 2 on a hydrated journal room. The whole migrated state becomes
  /// the baseline of a NEW lineage, so format-1 clients and their offline
  /// operations can never write into it. The reset is the commit point: until
  /// it lands the journal still holds format 1, and the next open migrates
  /// again.
  /// </summary>
  private async Task MigrateJournalLocked()
  {
    await MigrateRichTextLocked();

    var whole = doc!.EncodeStateAsUpdate();
    var head = await session!.ResetAsync(
        new CollabOperationReset(
            CollabWorkingSetTag.CurrentFormat,
            tag.Epoch + 1,
            CollabWorkingSetTag.NewLineage(),
            [whole]),
        lifetime.Token);

    tag = new CollabWorkingSetTag(head.Format, head.Epoch, head.Lineage);

    // The reset emptied the journal; counting from the old head would name
    // a checkpoint past what is durable.
    committedThrough = head.DurableThrough;
    checkpointedThrough = 0;
    operationsSinceCheckpoint = 0;
    bytesSinceCheckpoint = 0;
    ReplaceLogLocked(whole);
  }

  /// <summary>
  /// Format 1 → 2 on a hydrated working set: its frames are replaced by the
  /// migrated state under a new lineage. A write, never a store reset, which
  /// stores an empty log and would drop edits the endpoint never got. Awaited
  /// so a failed write fails the open and leaves format 1 for the next one.
  /// </summary>
  private async Task MigrateWorkingSetLocked()
  {
    await MigrateRichTextLocked();
    CompactLocked();
    tag = new CollabWorkingSetTag(
        CollabWorkingSetTag.CurrentFormat, tag.Epoch + 1, CollabWorkingSetTag.NewLineage());
    await PersistLocked(lifetime.Token);

    // The host record still holds HTML.
    MarkDirtyLocked();
  }

  private void HydrateLocked(byte[] storedFrames)
  {
    if (!CollabWorkingSetCodec.TryDecodeFrames(storedFrames, out var frames))
    {
      throw new InvalidDataException(
          $"collab: the stored working set for \"{DocId}\" is not a valid update log.");
    }

    foreach (var frame in frames)
    {
      if (ApplyRemoteLocked(frame) is null)
      {
        throw new InvalidDataException(
            $"collab: a stored update for \"{DocId}\" could not be applied.");
      }
    }

    frameSection.Write(storedFrames);
    frameCount = frames.Count;
  }

  private async Task SeedLocked()
  {
    var loaded = await endpoint.LoadAsync(DocId, lifetime.Token);
    version = loaded.Version;

    // A seed is a brand-new CRDT history, so it gets a new lineage — the
    // epoch alone cannot tell it apart from the history a client cached
    // before the blob was lost or reset (see CollabWorkingSetTag). A null
    // document re-seeded under a lineage the store still holds creates no
    // history: minting one there would make every client that synced under
    // it throw away its offline edits.
    if (loaded.Data is not null || tag.Lineage == CollabWorkingSetTag.NoLineage)
    {
      tag = tag with { Lineage = CollabWorkingSetTag.NewLineage() };
    }

    // A null document is the endpoint's "nothing saved yet": an empty doc
    // with an empty log, which re-seeds on the next open. Never seed empty
    // on a failure — that path throws out of LoadAsync.
    localUpdates.Clear();

    if (loaded.Data is not null)
    {
      await converter.SeedAsync(doc!, loaded.Data, lifetime.Token);
    }

    PublishLocalUpdatesLocked();

    // Awaited on purpose: a seed that cannot be written must fail the join
    // closed rather than serve a doc the store has never seen.
    await PersistLocked(lifetime.Token);
  }

  /// <summary>
  /// Captures what a LOCAL transaction produced; its caller decides when that
  /// becomes observable, which is what lets a journal-backed path commit
  /// first. A remote update is appended and relayed by the receive path, which
  /// knows who sent it; echoing it here would send it back to its own author.
  /// </summary>
  private void OnLocalUpdate(byte[] update)
  {
    localUpdates.Add(update);
  }

  /// <summary>Appends and relays everything the last local transaction emitted.</summary>
  private void PublishLocalUpdatesLocked()
  {
    foreach (var update in localUpdates)
    {
      AppendLocked(update);
      BroadcastLocked(SyncWire.Encode(new SyncUpdateFrame(update)), null);
    }

    localUpdates.Clear();
  }

  /// <summary>
  /// The pre-apply screen and the apply. Only Malformed and TooDeep are
  /// refused, and refusing is a log-and-DROP with no close; a NUL-bearing
  /// update is applied like any other (Locked Decision 9). Answers the
  /// engine's own account of what the apply did, or null when nothing was
  /// applied.
  ///
  /// <paramref name="whole"/> also refuses an update that would only wait: a
  /// v2 client drops its copy on the acknowledgement. A v1 peer gets none,
  /// and may send the base later.
  /// </summary>
  private ApplyResult? ApplyRemoteLocked(byte[] update, bool whole = false)
  {
    var inspection = UpdateInspector.Inspect(update);

    if (inspection.Verdict != UpdateVerdict.Ok || inspection.Decoded is null)
    {
      log?.Invoke(
          $"collab: room \"{DocId}\" dropped an update it could not read: {inspection.Reason}");

      return null;
    }

    try
    {
      if (whole && doc!.ParksNew(inspection.Decoded))
      {
        log?.Invoke(
            $"collab: room \"{DocId}\" dropped an update that needs changes it does not have");

        return null;
      }

      var applied = doc!.ApplyUpdate(inspection.Decoded);

      return applied.Outcome == ApplyOutcome.Applied ? applied : null;
    }
    catch (Exception error)
    {
      log?.Invoke($"collab: room \"{DocId}\" dropped an update it could not apply: {error.Message}");

      return null;
    }
  }

  /// <summary>
  /// The working-set log. A journal-backed room keeps none: the fenced
  /// session is the only writer of its document bytes, and a second copy
  /// nothing reads would only be a copy no fence covers. Every blob path is
  /// driven by the two counters below — persist scheduling and the flush's
  /// write by <c>blobVersion</c>, compaction and the flush's compaction by
  /// <c>frameCount</c>, and the eviction hold by <c>blobVersion</c> again —
  /// so leaving them at zero is what skips all of them. The LOAD skip is a
  /// different mechanism and predates this guard: `TryLoadLocked` branches on
  /// <c>operationStore</c>, not on a counter.
  /// </summary>
  private void AppendLocked(byte[] update)
  {
    if (session is not null)
    {
      return;
    }

    CollabWorkingSetCodec.AppendFrame(frameSection, update);
    frameCount++;
    blobVersion++;
  }

  /// <summary>Writes the blob INSIDE the lane; only the seed and the flush may pay that.</summary>
  private async Task PersistLocked(CancellationToken cancellationToken)
  {
    var pending = blobVersion;
    await store.WriteAsync(DocId, frameSection.ToArray(), tag, cancellationToken);
    persistedVersion = pending;
    persistFailures = 0;
  }

  /// <summary>
  /// Starts the blob write BESIDE the lane, single-flight: the frame section
  /// is snapshotted while the lane is held and the store call runs outside
  /// it, so a slow store never stalls sync. Edits made while a write is in
  /// flight are coalesced into the next one.
  /// </summary>
  private void SchedulePersistLocked()
  {
    if (PurgeRequested ||
        state != RoomState.Ready ||
        inFlightPersist is not null ||
        blobVersion == persistedVersion)
    {
      return;
    }

    persistingVersion = blobVersion;
    var write = WritePersistAsync(frameSection.ToArray(), tag);
    inFlightPersist = write;
    _ = ObservePersistAsync(write);
  }

  /// <summary>Waits out the off-lane write so nothing written after it can be overtaken.</summary>
  private async Task SettleInFlightPersistLocked()
  {
    if (inFlightPersist is null)
    {
      return;
    }

    var write = inFlightPersist;
    inFlightPersist = null;

    try
    {
      await write;
      persistedVersion = persistingVersion;
      persistFailures = 0;
    }
    catch (Exception error) when (!lifetime.IsCancellationRequested)
    {
      log?.Invoke(
          $"collab: room \"{DocId}\" could not persist the working set: {error.Message}");
    }
  }

  private async Task WritePersistAsync(byte[] frames, CollabWorkingSetTag written)
  {
    await store.WriteAsync(DocId, frames, written, lifetime.Token);
  }

  private async Task ObservePersistAsync(Task write)
  {
    Exception? failure = null;

    try
    {
      await write;
    }
    catch (Exception error)
    {
      failure = error;
    }

    Post(() =>
    {
      OnPersistFinishedLocked(write, failure);

      return Task.CompletedTask;
    });
  }

  private void OnPersistFinishedLocked(Task write, Exception? failure)
  {
    if (!ReferenceEquals(write, inFlightPersist))
    {
      return;
    }

    inFlightPersist = null;

    if (failure is null)
    {
      persistedVersion = persistingVersion;
      persistFailures = 0;
      SchedulePersistLocked();

      return;
    }

    if (lifetime.IsCancellationRequested)
    {
      return;
    }

    // The update lives in memory and in every member; the doc stays the
    // authority and the whole log is written again on the retry.
    log?.Invoke(
        $"collab: room \"{DocId}\" could not persist the working set: {failure.Message}");
    persistFailures++;
    persistTimer.Change(Backoff(persistFailures), Timeout.InfiniteTimeSpan);
  }

  private TimeSpan Backoff(int failures)
  {
    return options.Backoff(failures);
  }

  /// <summary>True when the log was replaced by one full-state frame.</summary>
  private bool CompactIfOversizedLocked()
  {
    if (frameCount < 2 ||
        (frameCount < options.CompactionFrameThreshold &&
            frameSection.Length - baseFrameLength < options.CompactionByteThreshold))
    {
      return false;
    }

    CompactLocked();

    return true;
  }

  /// <summary>
  /// Replaces the log with the doc's whole state, which INCLUDES whatever the
  /// engine is still holding pending (Locked Decisions 4 and 5): an update
  /// that arrived before the one it depends on survives compaction and lands
  /// on a late joiner, which converges once the dependency arrives.
  /// </summary>
  private void CompactLocked()
  {
    ReplaceLogLocked(doc!.EncodeStateAsUpdate());
  }

  private void ReplaceLogLocked(byte[] whole)
  {
    frameSection.SetLength(0);
    frameCount = 0;
    AppendLocked(whole);
    baseFrameLength = frameSection.Length;
  }

  private async Task ReceiveLocked(CollabMembership membership, byte[] frame)
  {
    if (!SyncWire.TryDecode(frame, out var message, out var error))
    {
      log?.Invoke($"collab: room \"{DocId}\" dropped a frame: {error}");

      return;
    }

    // Protocol §7: only an operation frame may carry a v2 client's write. A
    // raw SyncStep2/Update has no operation id, so it can be answered with
    // neither an acknowledgement nor a rejection — nothing is applied,
    // journalled or relayed, and the member goes. The gate is the NEGOTIATED
    // protocol: v1 and stock y-websocket members still write this way.
    if (message is SyncStep2Frame or SyncUpdateFrame &&
        membership.Member.ProtocolSource == CollabOperationSource.ClientV2)
    {
      log?.Invoke($"collab: room \"{DocId}\" closed a v2 member that sent a raw write");
      ExpelLocked(membership, CollabCloseReason.RawWriteOnV2);

      return;
    }

    switch (message)
    {
      case SyncStep1Frame step1:
        AnswerSyncStep1Locked(membership, step1.StateVector);
        break;
      case SyncStep2Frame step2:
        await ApplyFromMemberLocked(membership, step2.Update);
        break;
      case SyncUpdateFrame update:
        await ApplyFromMemberLocked(membership, update.Update);
        break;
      case OperationFrame operation:
        await CommitFromMemberLocked(membership, operation);
        break;
      case AwarenessFrame awareness:
        RelayAwarenessLocked(membership, awareness);
        break;
      case QueryAwarenessFrame:
        BroadcastLocked(SyncWire.Encode(message), membership);
        break;
      case ActivityFrame:
        // Payload-free by design: identity comes from the handshake and the
        // time from this server's clock, so there is nothing here to read.
        RecordActivityLocked(membership.Member.ActorId, CollabActivityKind.Active);
        break;
      default:
        break;
    }
  }

  /// <summary>
  /// Presence is relayed verbatim and never interpreted (plan decision 11) —
  /// from read-only members too, because a viewer belongs in the presence
  /// stack. It is still walked before the relay, because the frame is what
  /// every OTHER member pays: a stock client parses each entry and ends its
  /// session on one it cannot, and y-protocols never checks that a sender
  /// owns the client ids it encodes, so one member could fabricate a hundred
  /// thousand peers inside a frame under the message cap.
  ///
  /// Over the cap the frame is dropped, not the connection: presence is
  /// best-effort, so a genuinely huge room degrades to no presence instead
  /// of a reconnect loop, and the log keeps it visible. A MALFORMED frame is
  /// something no stock client sends, so it counts against the sender and
  /// the third one closes it.
  /// </summary>
  private void RelayAwarenessLocked(CollabMembership membership, AwarenessFrame awareness)
  {
    if (SyncWire.TryValidateAwarenessUpdate(
          awareness.Update,
          options.MaxAwarenessClients,
          out var clients,
          awarenessScratch))
    {
      RecordAwarenessOwnersLocked(membership, awarenessScratch);
      BroadcastLocked(SyncWire.Encode(awareness), membership);

      return;
    }

    if (clients > options.MaxAwarenessClients)
    {
      log?.Invoke(
          $"collab: room \"{DocId}\" dropped an awareness frame claiming {clients} clients " +
          $"(the cap is {options.MaxAwarenessClients})");

      return;
    }

    membership.MalformedAwarenessFrames++;
    log?.Invoke(
        $"collab: room \"{DocId}\" dropped a malformed awareness frame " +
        $"({membership.MalformedAwarenessFrames} of {MalformedAwarenessLimit} from this member)");

    if (membership.MalformedAwarenessFrames >= MalformedAwarenessLimit)
    {
      ExpelLocked(membership, CollabCloseReason.BadAwareness);
    }
  }

  private void AnswerSyncStep1Locked(CollabMembership membership, byte[] peerStateVector)
  {
    byte[] diff;
    byte[] stateVector;

    try
    {
      diff = doc!.EncodeStateAsUpdate(peerStateVector);
      stateVector = doc.EncodeStateVector();
    }
    catch (FormatException error)
    {
      // The peer's state vector is the only thing here that can be malformed.
      log?.Invoke($"collab: room \"{DocId}\" dropped a SyncStep1 it could not answer: {error.Message}");

      return;
    }

    if (diff is not { Length: > 0 } || stateVector is not { Length: > 0 })
    {
      log?.Invoke($"collab: room \"{DocId}\" dropped a SyncStep1 with an unusable state vector");

      return;
    }

    Send(membership, SyncWire.Encode(new SyncStep2Frame(diff)));
    Send(membership, SyncWire.Encode(new SyncStep1Frame(stateVector)));

    // After the send, not before: the drop branches above leave the member
    // holding a state this room never gave it, which is what not-synced means.
    membership.Synced = true;
  }

  /// <summary>
  /// A v2 operation. Settle the id, apply provisionally, journal it INSIDE the
  /// lane, and only then let anyone see it: no broadcast, no acknowledgement,
  /// no export and no checkpoint may precede the append returning.
  /// </summary>
  private async Task CommitFromMemberLocked(
      CollabMembership membership,
      OperationFrame operation)
  {
    if (session is null)
    {
      // No journal to commit to. v2 is never negotiated against such a room,
      // so this is a frame no client of this room should have sent.
      log?.Invoke(
          $"collab: room \"{DocId}\" dropped an operation frame; it has no operation store");

      return;
    }

    if (membership.Member.ProtocolSource != CollabOperationSource.ClientV2)
    {
      // Both answers a 102 earns are v2 frames. Sending one to a member that
      // negotiated v1 hands a stock client a frame its provider ends the
      // session on, so this is a drop rather than a rejection.
      log?.Invoke(
          $"collab: room \"{DocId}\" dropped an operation frame from a member that did not negotiate v2");

      return;
    }

    if (!membership.Member.CanWrite)
    {
      RejectLocked(membership, operation, "read-only");

      return;
    }

    if (!membership.Synced)
    {
      // Transient, and the connection stays: the client redrives the same
      // operation once the sync exchange has completed.
      RejectLocked(membership, operation, "not-synced");

      return;
    }

    // Ahead of the lookup: FindCommittedAsync answers for the CURRENT lineage
    // only, so an operation naming an older one would read as uncommitted and
    // be journalled into a history it never belonged to.
    if (!string.Equals(operation.Lineage, tag.Lineage, StringComparison.Ordinal))
    {
      RejectLocked(membership, operation, "lineage-mismatch");

      return;
    }

    var digest = SHA256.HashData(operation.Update);
    CollabOperationLookup committed;

    try
    {
      // Bounded like the append below, and for the same reason: this runs with
      // the lane held, so a store that never answers wedges the document with
      // nothing to end the wait — and the drain waits on that lane too.
      using var deadline = new CancellationTokenSource(options.CommitTimeout, timeProvider);
      using var bounded = CancellationTokenSource.CreateLinkedTokenSource(
          lifetime.Token,
          deadline.Token);

      committed = await session.FindCommittedAsync(
          operation.OperationId,
          digest,
          bounded.Token);
    }
    catch (Exception error)
    {
      // Nothing was applied, but a store that cannot answer cannot commit
      // either; serving on would mean accepting writes it can never journal.
      await FailCommitLocked("look up an operation id", error);

      return;
    }

    switch (committed.Outcome)
    {
      case CollabOperationLookupOutcome.Duplicate:
        // A retry of work that is already durable. The bytes are in the
        // document, so every member has them from the broadcast or from its
        // own sync; only the lost receipt is re-sent.
        AcknowledgeLocked(membership, operation, committed.ServerSequence);

        return;

      case CollabOperationLookupOutcome.Conflict:
        // THIS is why the lookup precedes the apply. Learning it from the
        // append would leave the document holding bytes the journal refuses,
        // whose only cure is discarding the room — so any writer could close
        // the room for everyone by re-sending one id with different bytes.
        RejectLocked(membership, operation, "operation-id-conflict");

        return;

      default:
        break;
    }

    if (ApplyRemoteLocked(operation.Update, whole: true) is not { } applied)
    {
      RejectLocked(membership, operation, "invalid-update");

      return;
    }

    // A reload's residual round resends the whole delete set (see the v1
    // path). Ack it at the head and journal nothing. With no head yet an ack
    // has no sequence to name (it must be at least 1), so that one is still
    // journalled.
    if (!applied.Changed && committedThrough > 0)
    {
      AcknowledgeLocked(membership, operation, committedThrough);

      return;
    }

    if (await AppendCommittedLocked(
          operation.OperationId,
          membership.Member.ActorId,
          membership.Member.ProtocolSource,
          operation.Update,
          digest) is not { } serverSequence)
    {
      return;
    }

    AppendLocked(operation.Update);

    // The submitter included: on v2 the relayed update is how a writer sees
    // what the server accepted, and the acknowledgement follows it.
    BroadcastLocked(SyncWire.Encode(new SyncUpdateFrame(operation.Update)), null);
    AcknowledgeLocked(membership, operation, serverSequence);
    CompactIfOversizedLocked();
    SchedulePersistLocked();
    MarkDirtyLocked();
  }

  /// <summary>
  /// Stores who wrote the record just journalled. Not atomic with the
  /// journal: a crash, a timeout or a throw here loses only this note, and
  /// never fails the edit or closes the room.
  /// </summary>
  private async Task WriteNoteLocked(ulong sequence, CollabRecordNote? note)
  {
    if (recordNotes is null || note is null)
    {
      return;
    }

    try
    {
      using var deadline = new CancellationTokenSource(options.CommitTimeout, timeProvider);
      using var bounded = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token, deadline.Token);

      await recordNotes.WriteAsync(DocId, tag.Lineage, sequence, note, bounded.Token);
    }
    catch (Exception error)
    {
      log?.Invoke($"collab: the record note of {sequence} in \"{DocId}\" was not written: {error.Message}");
    }
  }

  /// <summary>
  /// The durable step journal-backed write paths share. It answers the sequence
  /// or closes the room before anything is published.
  /// </summary>
  private async Task<ulong?> AppendCommittedLocked(
      string operationId,
      string? actorId,
      CollabOperationSource source,
      byte[] update,
      ReadOnlyMemory<byte> digest,
      CollabRecordNote? note = null)
  {
    CollabOperationAppendResult appended;

    try
    {
      // Its own budget, like the v2 lookup's and like the session disposal in
      // CloseRoomLocked: each store call this path makes while holding the
      // lane is bounded by CommitTimeout. By OUR token, which is the only
      // cancellation the seam permits us to cause; the lane is held for the
      // whole wait, so a slow store backpressures this document.
      using var deadline = new CancellationTokenSource(options.CommitTimeout, timeProvider);
      using var bounded = CancellationTokenSource.CreateLinkedTokenSource(
          lifetime.Token,
          deadline.Token);

      appended = await session!.AppendAsync(
          new CollabOperationCandidate(
              operationId,
              actorId,
              source,
              update,
              digest),
          bounded.Token);
    }
    catch (Exception error)
    {
      // Including a timeout: the write may still land, so the outcome is
      // unknown rather than failed, and both are handled the same way.
      await FailCommitLocked("journal an operation", error);

      return null;
    }

    if (appended.Outcome != CollabOperationAppendOutcome.Committed)
    {
      // The lookup said the id was free, so the document already holds bytes
      // this outcome cannot prove are journalled. A duplicate is no safer than
      // a conflict here: an HTTP edit digests the canonical request, not the
      // update it generates, so equal digests say the same request was asked
      // for twice — not that the journal holds THESE bytes, which carry this
      // room's random client id.
      await FailCommitLocked(
          "journal an operation",
          new InvalidOperationException(
              $"collab: the store returned {appended.Outcome} for new operation \"{operationId}\"."));

      return null;
    }

    committedThrough = appended.ServerSequence;

    var written = note ?? CollabActorKinds.Classify(actorId);

    await WriteNoteLocked(appended.ServerSequence, written);
    signalHub?.Committed(DocId, tag.Lineage, appended.ServerSequence, actorId, written);

    // After the append, never before: an edit is reported once it is durable.
    RecordActivityLocked(actorId, CollabActivityKind.Edited);

    operationsSinceCheckpoint++;
    bytesSinceCheckpoint += update.Length;

    if (operationsSinceCheckpoint >= options.CheckpointOperationThreshold ||
        bytesSinceCheckpoint >= options.CheckpointByteThreshold)
    {
      // POSTED, not awaited. This operation still owes its caller a broadcast
      // and an exact acknowledgement, and a checkpoint that failed between
      // the append and those would close the room over work that is already
      // durable. The lane makes the posted attempt run straight after them.
      Post(() => CheckpointLocked());
    }

    return appended.ServerSequence;
  }

  private void AcknowledgeLocked(
      CollabMembership membership,
      OperationFrame operation,
      ulong serverSequence)
  {
    Send(membership, SyncWire.Encode(new AcknowledgementFrame(
        tag.Lineage,
        operation.OperationId,
        serverSequence)));
  }

  /// <summary>
  /// The refusal carries the lineage the client named, not the room's: on a
  /// lineage mismatch those differ, and the client matches the answer to the
  /// row it sent.
  /// </summary>
  private void RejectLocked(
      CollabMembership membership,
      OperationFrame operation,
      string code)
  {
    log?.Invoke(
        $"collab: room \"{DocId}\" refused operation \"{operation.OperationId}\": {code}");
    Send(membership, SyncWire.Encode(new RejectionFrame(
        operation.Lineage,
        operation.OperationId,
        code)));
  }

  /// <summary>
  /// A commit the room could not complete. The document may already hold bytes
  /// the journal does not, so the room stops here rather than guess: it closes
  /// every member with the retryable close and discards itself, and a fresh
  /// room reloads committed data only.
  /// </summary>
  private async Task FailCommitLocked(string what, Exception error)
  {
    log?.Invoke($"collab: room \"{DocId}\" could not {what}, closing: {error.Message}");
    CommitUnavailable = true;
    await CloseRoomLocked(CollabCloseReason.CommitUnavailable);
  }

  /// <summary>
  /// A SyncStep2 or SyncUpdate: what a blok-sync.v1 member sends, and what a
  /// stock y-websocket member sends having negotiated no subprotocol at all.
  /// A journal-backed room journals it through the same append a v2 operation
  /// uses, under an id the server mints, and sends the writer no receipt.
  /// </summary>
  private async Task ApplyFromMemberLocked(CollabMembership membership, byte[] update)
  {
    if (!membership.Member.CanWrite)
    {
      return;
    }

    // A working-set-only room (S3) has no journal, so nothing here may wait
    // on one: it relays straight off the apply.
    if (session is null)
    {
      if (ApplyRemoteLocked(update) is not null)
      {
        PublishFromMemberLocked(membership, update);
      }

      return;
    }

    if (ApplyRemoteLocked(update) is not { } applied)
    {
      return;
    }

    // The ENGINE decides this, never the bytes. An idle client answering
    // SyncStep1 sends the document's whole deletion history back (yjs writes
    // the delete set undiffed), so "it carries something" journals a no-op
    // per reconnect that grows with the document; and "the state vector
    // moved" is blind to deletions, which move no clock. Both were tried
    // here, and both were wrong. See ApplyResult.Changed.
    if (!applied.Changed)
    {
      return;
    }

    if (await AppendCommittedLocked(
          NewOperationId(),
          membership.Member.ActorId,
          membership.Member.ProtocolSource,
          update,
          SHA256.HashData(update)) is null)
    {
      return;
    }

    // No acknowledgement follows: 103 is a v2 frame, and a v1 provider ends
    // its session on one it cannot parse. A v1 write is journalled and earns
    // no receipt.
    PublishFromMemberLocked(membership, update);
  }

  /// <summary>
  /// The tail of a v1 write: log the frame, relay it to the OTHERS — v1 bytes
  /// do not change, so the submitter is not in the broadcast — and let the
  /// blob catch up.
  /// </summary>
  private void PublishFromMemberLocked(CollabMembership membership, byte[] update)
  {
    AppendLocked(update);
    BroadcastLocked(SyncWire.Encode(new SyncUpdateFrame(update)), membership);
    CompactIfOversizedLocked();
    SchedulePersistLocked();
    MarkDirtyLocked();
  }

  /// <summary>
  /// A v1 member carries no operation id, so the server mints one per update.
  /// The client never re-sends it, so this id names the write in history
  /// rather than keying a retry, and a freshly minted id has nothing to look
  /// up.
  /// </summary>
  private static string NewOperationId()
  {
    return Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
  }

  private bool RemoveMemberLocked(CollabMembership membership)
  {
    lock (members)
    {
      return members.Remove(membership);
    }
  }

  /// <summary>Stops serving one member and closes it; the room may be left empty, so the linger is re-armed.</summary>
  private void ExpelLocked(CollabMembership membership, CollabCloseReason reason)
  {
    // Removing it from the set IS the never-twice guard: LeaveAsync runs when
    // the socket closes a moment later and finds nothing to remove, so it
    // reports no second Left. Without the report here that session never ends
    // at all and the host holds an expelled person in the document for good.
    if (!RemoveMemberLocked(membership))
    {
      return;
    }

    WithdrawAwarenessLocked(membership);
    UpdateEvictionLocked();
    CloseMember(membership, reason);
    RecordActivityLocked(membership.Member.ActorId, CollabActivityKind.Left);
  }

  /// <summary>
  /// Attribute the ids in one relayed frame.
  ///
  /// OWNERSHIP FOLLOWS THE CLOCK, never the sender: every member answers
  /// queryAwareness with the whole room, so "last sender wins" would let one
  /// member's departure evict everybody. Only advancing a client's clock takes
  /// ownership, and only the client that owns an id advances it — a relay
  /// carries the clock it received. A null state is that client saying goodbye
  /// for itself, which retires the entry.
  ///
  /// An UNKNOWN id is claimed only from a single-entry frame. A frame carrying
  /// more than one client is somebody replaying the room — a queryAwareness
  /// reply encodes everything the sender holds, its own state included, so a
  /// reply that can teach the room about a peer always carries at least two
  /// entries. Without that test a member whose replay reached the room first
  /// (the map had been at its cap when the real owner published, say) would
  /// evict a live client by leaving.
  ///
  /// The map is capped like a frame is: past the cap a new id is simply not
  /// tracked, and its owner's departure falls back to the peers' own 30s
  /// sweep. Presence is best-effort; unbounded server memory is not.
  /// </summary>
  private void RecordAwarenessOwnersLocked(CollabMembership membership, List<AwarenessEntry> entries)
  {
    var ownPublish = entries.Count == 1;

    // At most ONE identities broadcast per relayed frame. Broadcasting inside
    // the loop let one 256-entry frame encode and send the whole map 256 times
    // to every member, which is an amplification the inbound budget does not
    // price: it charges an awareness frame for one verbatim relay per member.
    var changed = false;

    // Counted here, logged ONCE below. A frame carrying 256 fabricated ids is
    // well-formed, is relayed normally and trips no expel path, so a per-entry
    // log is the same amplification the coalesced broadcast just removed — one
    // 3.6 KB frame would buy 256 lines, and the awareness-byte budget admits
    // dozens of those a second.
    var skipped = 0;

    foreach (var entry in entries)
    {
      // Fabricated ids never reach the map. The frame itself is still relayed
      // verbatim — presence is not interpreted — but an id past the ceiling
      // would be encoded into every later identities frame, and a JavaScript
      // client refuses the whole frame over it, so the room's verified map
      // would go dark permanently. A stock Yjs client id is uint32.
      if (entry.ClientId > SyncWire.MaxAwarenessClientId)
      {
        skipped++;

        continue;
      }

      var known = awarenessOwners.TryGetValue(entry.ClientId, out var owner);

      if (entry.Removed)
      {
        if (known && entry.Clock >= owner.Clock)
        {
          awarenessOwners.Remove(entry.ClientId);
        }

        continue;
      }

      if (known)
      {
        if (entry.Clock > owner.Clock)
        {
          var previousActorId = owner.Membership.Member.ActorId;
          awarenessOwners[entry.ClientId] = new AwarenessOwner(membership, entry.Clock);
          changed |= membership.Member.ActorId != previousActorId;
        }

        continue;
      }

      if (ownPublish && awarenessOwners.Count < options.MaxAwarenessClients)
      {
        awarenessOwners[entry.ClientId] = new AwarenessOwner(membership, entry.Clock);
        changed |= membership.Member.ActorId is not null;
      }
    }

    if (skipped > 0)
    {
      log?.Invoke(
          $"collab: room \"{DocId}\" ignored {skipped} awareness client id(s) past the " +
          $"safe-integer ceiling in one frame");
    }

    // Only a change to the VERIFIED view is worth a frame: an
    // anonymous-to-anonymous transfer, or a reconnect under the same ActorId,
    // leaves the map the receivers hold exactly as it was.
    if (changed)
    {
      BroadcastLocked(SyncWire.Encode(BuildIdentitiesFrameLocked()), null);
    }
  }

  /// <summary>
  /// Tell the room the departing member's clients are gone.
  ///
  /// The client sends this itself when it gets the chance, but a crash, a
  /// killed tab or a dropped network never does — and a peer that hears
  /// nothing keeps drawing that client for the 30s its own sweep takes. Since
  /// a reload returns under a NEW client id, the stale entry reads as a second
  /// person in the room.
  /// </summary>
  private void WithdrawAwarenessLocked(CollabMembership membership)
  {
    var gone = new List<AwarenessEntry>();

    foreach (var (clientId, owner) in awarenessOwners)
    {
      if (ReferenceEquals(owner.Membership, membership))
      {
        gone.Add(new AwarenessEntry(clientId, owner.Clock, true));
      }
    }

    if (gone.Count == 0)
    {
      return;
    }

    foreach (var entry in gone)
    {
      awarenessOwners.Remove(entry.ClientId);
    }

    BroadcastLocked(
        SyncWire.Encode(new AwarenessFrame(SyncWire.EncodeAwarenessRemoval(gone))),
        membership);

    // Every id just withdrawn shared this one owner, so one ActorId check
    // covers all of them.
    if (membership.Member.ActorId is not null)
    {
      BroadcastLocked(SyncWire.Encode(BuildIdentitiesFrameLocked()), null);
    }
  }

  /// <summary>
  /// The room's client-id-to-actor map right now, entries whose owner
  /// carries a verified identity only. Always the WHOLE map: the wire has no
  /// way to name a single removed entry, so every send — first look or
  /// later change alike — lets the receiver replace what it had wholesale.
  /// </summary>
  private IdentitiesFrame BuildIdentitiesFrameLocked()
  {
    var identities = new List<AwarenessIdentity>();

    foreach (var (clientId, owner) in awarenessOwners)
    {
      if (owner.Membership.Member.ActorId is { } actorId)
      {
        identities.Add(new AwarenessIdentity(clientId, actorId));
      }
    }

    return new IdentitiesFrame(identities);
  }

  private void CloseMember(CollabMembership membership, CollabCloseReason reason)
  {
    try
    {
      membership.Member.Close(reason);
    }
    catch (Exception error)
    {
      log?.Invoke($"collab: room \"{DocId}\" could not close a member: {error.Message}");
    }
  }

  private void BroadcastLocked(byte[] frame, CollabMembership? except)
  {
    foreach (var membership in members)
    {
      if (!ReferenceEquals(membership, except))
      {
        Send(membership, frame);
      }
    }
  }

  private void Send(CollabMembership membership, byte[] frame)
  {
    try
    {
      membership.Member.Send(frame);
    }
    catch (Exception error)
    {
      log?.Invoke($"collab: room \"{DocId}\" could not hand a frame to a member: {error.Message}");
    }
  }

  /// <summary>
  /// The one place the linger is armed or disarmed: EVERY path that can leave
  /// the room empty (join, cancelled join, leave, a retried eviction) ends
  /// here, so a Ready room without members always has a timer.
  /// </summary>
  private void UpdateEvictionLocked(TimeSpan? linger = null)
  {
    if (state != RoomState.Ready)
    {
      return;
    }

    evictionTimer.Change(
        members.Count == 0
          ? linger ?? options.EvictionLinger
          : Timeout.InfiniteTimeSpan,
        Timeout.InfiniteTimeSpan);
  }

  /// <summary>
  /// Records that the consumer's JSON is behind the document. A journal-backed
  /// room stops there: the journal is what the write is durable in, so its
  /// projection is scheduled by a published checkpoint and by eviction/drain,
  /// never once per edit window.
  /// </summary>
  private void MarkDirtyLocked()
  {
    exportDirty = true;
    dirtySince ??= timeProvider.GetUtcNow();

    if (session is null)
    {
      ScheduleExportLocked();
    }
  }

  /// <summary>
  /// An export failure a retry may heal, which backs off instead of being
  /// refused: <see cref="CollabTransientException"/> (reading rich text HTML
  /// ran past the runtime's timeout or allocation budget, or an engine wait
  /// was cancelled) or a cancelled export.
  /// </summary>
  private static bool IsTransientExportFailure(Exception error)
  {
    return error is CollabTransientException or OperationCanceledException;
  }

  /// <summary>
  /// The converter refusing the room's own document — an unreadable block
  /// shape, a depth the JSON writer will not take. Retrying cannot heal it,
  /// and on a journal-backed room every operation is already durable, so the
  /// room stops holding itself loaded for a PUT it can never build. Logged
  /// once per room: it takes an operator reset, not a wait.
  /// </summary>
  private void RefuseProjectionLocked(Exception error, string? why = null)
  {
    if (projectionRefused)
    {
      return;
    }

    projectionRefused = true;

    // Says only what is true: no retry produces this JSON. A reset, or a
    // client repairing the block, would — the room cannot tell which.
    log?.Invoke(
        (why ?? $"collab: room \"{DocId}\" cannot export its document, so the consumer's record " +
            "stays behind and no retry will change that") + $": {error.Message}");
  }

  /// <summary>
  /// What a projection names. Null on a working-set-only room: it has no
  /// committed sequence, so it has nothing for a consumer to order by.
  /// </summary>
  private DocProjection? ProjectionLocked()
  {
    return session is null ? null : new DocProjection(tag.Lineage, committedThrough);
  }

  private void ScheduleExportLocked()
  {
    if (inFlightSave is not null || dirtySince is null)
    {
      return;
    }

    var now = timeProvider.GetUtcNow();
    var due = now + options.ExportDebounce;
    var latest = dirtySince.Value + options.ExportMaxDelay;

    if (latest < due)
    {
      due = latest;
    }

    // A failed export waits out its backoff instead of retrying on every
    // tick for as long as the endpoint stays down.
    if (exportRetryAt is { } retry && retry > due)
    {
      due = retry;
    }

    var delay = due - now;
    exportTimer.Change(
        delay < TimeSpan.Zero ? TimeSpan.Zero : delay,
        Timeout.InfiniteTimeSpan);
  }

  private async Task TryExportLocked()
  {
    if (PurgeRequested || state != RoomState.Ready || !exportDirty || inFlightSave is not null)
    {
      return;
    }

    await SettleVersionLocked();
    Task<string?> save;

    // The JSON snapshot is taken under the lane and the PUT runs beside it,
    // so a slow endpoint does not stall sync for the length of a write-back.
    // The settle above is the ONE endpoint-dependent wait still inside the
    // lane: bounded by CommitTimeout and only while a load-time version read
    // is outstanding, but an edit does queue behind it. Single flight keeps
    // PUTs ordered. On a working-set-only room a converter refusal (a peer
    // wrote a shape it cannot read) is a failed export like any other: backed
    // off and retried, never left for the next edit to re-arm.
    try
    {
      var snapshot = await converter.ExportAsync(doc!, lifetime.Token);
      transientExportFailures = 0;

      // Cleared at the SNAPSHOT, not at the save's completion: this document
      // is what the checkpoint owed, and clearing on completion would re-arm
      // for work that arrived after it and owes nothing.
      projectionOwed = false;
      save = endpoint.SaveAsync(DocId, snapshot, version, ProjectionLocked(), lifetime.Token);
    }
    catch (Exception error)
    {
      if (session is not null && !IsTransientExportFailure(error))
      {
        RefuseProjectionLocked(error);

        return;
      }

      if (lifetime.IsCancellationRequested)
      {
        return;
      }

      // Not reset by a refusal: after the give-up, the next checkpoint (or,
      // on a working copy, the next edit) gets one attempt, not another full
      // round. A working copy gives up too: its working set holds every edit,
      // so only the projection is lost, and the room may then unload.
      if (IsRuntimeLimit(error) && ++transientExportFailures >= TransientExportFailureLimit)
      {
        RefuseProjectionLocked(
            error,
            $"collab: room \"{DocId}\" gave up exporting after {transientExportFailures} attempts " +
            "that ran past the runtime's limits, so the consumer's record stays behind until the " +
            (session is null ? "next edit" : "next checkpoint") +
            " retries it (raise the runtime's timeout for documents this large)");

        return;
      }

      log?.Invoke($"collab: room \"{DocId}\" could not export, retrying: {error.Message}");
      exportFailures++;
      exportRetryAt = timeProvider.GetUtcNow() + Backoff(exportFailures);
      ScheduleExportLocked();

      return;
    }

    exportDirty = false;
    dirtySince = null;
    inFlightSave = save;
    _ = ObserveSaveAsync(save);
  }

  private async Task ObserveSaveAsync(Task<string?> save)
  {
    string? answered = null;
    Exception? failure = null;

    try
    {
      answered = await save;
    }
    catch (Exception error)
    {
      failure = error;
    }

    Post(() =>
    {
      OnSaveFinishedLocked(save, answered, failure);

      return Task.CompletedTask;
    });
  }

  private void OnSaveFinishedLocked(Task<string?> save, string? answered, Exception? failure)
  {
    if (!ReferenceEquals(save, inFlightSave))
    {
      return;
    }

    inFlightSave = null;

    if (state != RoomState.Ready)
    {
      return;
    }

    if (failure is not null)
    {
      log?.Invoke($"collab: room \"{DocId}\" export failed, retrying: {failure.Message}");
      exportDirty = true;
      dirtySince ??= timeProvider.GetUtcNow();
      exportFailures++;
      exportRetryAt = timeProvider.GetUtcNow() + Backoff(exportFailures);
    }
    else
    {
      exportFailures = 0;
      exportRetryAt = null;
      projectionRefused = false;

      if (answered is not null)
      {
        version = answered;
      }
    }

    // Work that arrived while the PUT was in flight. A journal-backed room
    // does not re-arm for a plain edit: that would put the per-edit-window PUT
    // back through the coalescing path. It DOES re-arm for a failure (the
    // projection was never made) and for a checkpoint published mid-flight,
    // whose own arming ScheduleExport dropped.
    if (exportDirty && (failure is not null || projectionOwed || session is null))
    {
      ScheduleExportLocked();
    }
  }

  private async Task EvictLocked()
  {
    if (state != RoomState.Ready || members.Count > 0)
    {
      return;
    }

    try
    {
      await FlushLocked(CancellationToken.None);
    }
    catch (Exception error)
    {
      log?.Invoke(
          $"collab: room \"{DocId}\" could not flush before eviction: {error.Message}");
    }

    if (blobVersion != persistedVersion)
    {
      // Dropping the room now would leave the store holding a blob that is
      // missing these edits — and a blob with any frame in it is
      // authoritative on the next open, so the doc endpoint would never be
      // consulted to fill the gap. The doc stays in memory as the authority
      // until the write lands.
      persistFailures++;
      log?.Invoke(
          $"collab: room \"{DocId}\" is staying loaded until its working set is written");
      UpdateEvictionLocked(Backoff(persistFailures));

      return;
    }

    if (exportDirty && !projectionRefused)
    {
      // Same reasoning for the consumer's record: a room dropped with an
      // export owed hydrates clean from the blob next time and never exports
      // what the endpoint missed. A refused projection is the exception —
      // waiting cannot produce it, so holding the room only wastes memory.
      exportFailures++;
      log?.Invoke(
          $"collab: room \"{DocId}\" is staying loaded until its export lands");
      UpdateEvictionLocked(Backoff(exportFailures));
      // A member who joins stops the eviction timer, so the export keeps
      // its own retry, as a failed save does.
      dirtySince ??= timeProvider.GetUtcNow();
      exportRetryAt = timeProvider.GetUtcNow() + Backoff(exportFailures);
      ScheduleExportLocked();

      return;
    }

    await CloseRoomLocked(null);
  }

  /// <summary>
  /// Compact + persist + export, all awaited; the blob is written even when
  /// the export fails. Failures are logged, not thrown: the caller decides
  /// what an unwritten blob means (eviction retries, a drain closes anyway).
  /// </summary>
  private async Task FlushLocked(CancellationToken cancellationToken)
  {
    using var deadline = CancellationTokenSource.CreateLinkedTokenSource(
        lifetime.Token,
        cancellationToken);

    if (inFlightSave is not null)
    {
      try
      {
        version = await inFlightSave ?? version;
      }
      catch (Exception error)
      {
        log?.Invoke($"collab: room \"{DocId}\" export failed during flush: {error.Message}");
        exportDirty = true;
      }

      inFlightSave = null;
    }

    // The in-flight write carries an older snapshot, so it has to land
    // before the final one — otherwise it could overwrite it.
    await SettleInFlightPersistLocked();

    if (frameCount > 1)
    {
      CompactLocked();
    }

    if (blobVersion != persistedVersion)
    {
      try
      {
        await PersistLocked(deadline.Token);
      }
      catch (Exception error) when (!lifetime.IsCancellationRequested)
      {
        log?.Invoke($"collab: room \"{DocId}\" could not flush the working set: {error.Message}");
      }
    }

    if (!exportDirty)
    {
      return;
    }

    await SettleVersionLocked();
    JsonNode snapshot;

    try
    {
      snapshot = await converter.ExportAsync(doc!, deadline.Token);
      projectionOwed = false;
    }
    catch (Exception error) when (!lifetime.IsCancellationRequested)
    {
      if (session is not null && !IsTransientExportFailure(error))
      {
        RefuseProjectionLocked(error);
      }
      else
      {
        log?.Invoke($"collab: room \"{DocId}\" could not export during flush: {error.Message}");
      }

      return;
    }

    try
    {
      version = await endpoint.SaveAsync(
          DocId,
          snapshot,
          version,
          ProjectionLocked(),
          deadline.Token) ?? version;
      exportDirty = false;
      dirtySince = null;
      exportFailures = 0;
      exportRetryAt = null;
      projectionRefused = false;
    }
    catch (Exception error) when (!lifetime.IsCancellationRequested)
    {
      log?.Invoke($"collab: room \"{DocId}\" could not export during flush: {error.Message}");
    }
  }

  /// <summary>
  /// Releases the fence with the room: a session left open keeps the document
  /// locked to a process that has stopped serving it. Disposed first, and
  /// never while one of its calls is in flight — every caller here has awaited
  /// its own, the failure path included.
  ///
  /// The wait is bounded because <see cref="IAsyncDisposable"/> carries no
  /// token, so not even the room's lifetime ends it, and this runs with the
  /// lane held — which <see cref="DrainAsync"/> waits on with no token of its
  /// own. Past the bound the session is ABANDONED rather than waited out: it
  /// keeps the fence until its liveness signal lapses, so a fresh room sees
  /// DocumentOpenElsewhere for a bounded time and then recovers, which beats
  /// never recovering.
  /// </summary>
  private async Task CloseRoomLocked(CollabCloseReason? reason)
  {
    if (session is { } closing)
    {
      session = null;

      try
      {
        await closing.DisposeAsync().AsTask().WaitAsync(options.CommitTimeout, timeProvider);
      }
      catch (Exception error)
      {
        log?.Invoke(
            $"collab: room \"{DocId}\" could not release its operation session: {error.Message}");
      }
    }

    CloseLocked(reason);
  }

  private void CloseLocked(CollabCloseReason? reason)
  {
    state = RoomState.Closed;

    foreach (var membership in members)
    {
      if (reason is not null)
      {
        CloseMember(membership, reason.Value);
      }

      // The clear below is the only end these sessions get. Without this a
      // drain, a reset or a commit failure leaves every Joined unpaired, and a
      // host reconstructing "who is here" holds those people in the document
      // for good. A member that left on its own is already out of this set.
      RecordActivityLocked(membership.Member.ActorId, CollabActivityKind.Left);
    }

    lock (members)
    {
      members.Clear();
    }

    Dispose();
    Closed?.Invoke(this);
  }
}
