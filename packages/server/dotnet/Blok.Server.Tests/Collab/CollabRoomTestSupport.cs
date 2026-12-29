using System.Runtime.CompilerServices;
using System.Text.Json.Nodes;
using Blok.Server.Collab;
using Blok.Server.Yjs;
using Xunit;

namespace Blok.Server.Tests.Collab;

/// <summary>
/// Deterministic clock for the room's debounce/linger timers. Advance fires
/// due callbacks synchronously, in due order, so a test that advances the
/// clock and then settles the room lane has observed everything the timer
/// posted — no real-time waits, no absence windows.
/// </summary>
internal sealed class ManualTimeProvider : TimeProvider
{
  private readonly List<ManualTimer> timers = [];
  private DateTimeOffset now = new(2026, 1, 2, 3, 4, 5, TimeSpan.Zero);

  /// <summary>Runs once, on the next clock read, before it answers.</summary>
  internal Action? BeforeNextRead
  {
    get => beforeNextRead;
    set => beforeNextRead = value;
  }

  private Action? beforeNextRead;

  public override DateTimeOffset GetUtcNow()
  {
    Interlocked.Exchange(ref beforeNextRead, null)?.Invoke();

    lock (timers)
    {
      return now;
    }
  }

  public override long GetTimestamp()
  {
    lock (timers)
    {
      return now.UtcTicks;
    }
  }

  public override ITimer CreateTimer(
      TimerCallback callback,
      object? state,
      TimeSpan dueTime,
      TimeSpan period)
  {
    var timer = new ManualTimer(this, callback, state);
    timer.Change(dueTime, period);

    lock (timers)
    {
      timers.Add(timer);
    }

    return timer;
  }

  internal int ArmedTimerCount
  {
    get
    {
      lock (timers)
      {
        return timers.Count(timer => timer.DueAt is not null);
      }
    }
  }

  /// <summary>
  /// Selects and claims the next due timer under one lock hold (so a
  /// concurrent Change/Dispose can never land between the two), then fires
  /// it unlocked — a fired callback may itself call Change/CreateTimer,
  /// which must be free to re-take the lock without this frame still
  /// holding it. `now` only ever moves forward, even across concurrent
  /// Advance calls racing on the same clock.
  /// </summary>
  internal void Advance(TimeSpan by)
  {
    DateTimeOffset target;

    lock (timers)
    {
      target = now + by;
    }

    while (true)
    {
      ManualTimer? next;

      lock (timers)
      {
        next = timers
            .Where(timer => timer.DueAt is not null && timer.DueAt <= target)
            .OrderBy(timer => timer.DueAt)
            .FirstOrDefault();

        if (next is null)
        {
          break;
        }

        var dueAt = next.DueAt!.Value;
        next.Claim();

        if (dueAt > now)
        {
          now = dueAt;
        }
      }

      next.InvokeCallback();
    }

    lock (timers)
    {
      if (target > now)
      {
        now = target;
      }
    }
  }

  private sealed class ManualTimer(
      ManualTimeProvider owner,
      TimerCallback callback,
      object? state) : ITimer
  {
    // Guarded by owner.timers, the same lock Advance takes: every read and
    // write of DueAt (and of owner.now) goes through it, or Advance's
    // outside-the-lock dereference races Change/Dispose again.
    internal DateTimeOffset? DueAt { get; private set; }

    public bool Change(TimeSpan dueTime, TimeSpan period)
    {
      lock (owner.timers)
      {
        DueAt = dueTime == Timeout.InfiniteTimeSpan
          ? null
          : owner.now + dueTime;
      }

      return true;
    }

    public void Dispose()
    {
      lock (owner.timers)
      {
        DueAt = null;
        owner.timers.Remove(this);
      }
    }

    public ValueTask DisposeAsync()
    {
      Dispose();

      return ValueTask.CompletedTask;
    }

    /// <summary>Marks this timer fired. Caller must hold owner.timers.</summary>
    internal void Claim()
    {
      DueAt = null;
    }

    /// <summary>Runs the callback. Caller must NOT hold owner.timers — the callback may re-enter Change/CreateTimer.</summary>
    internal void InvokeCallback()
    {
      callback(state);
    }
  }
}

/// <summary>
/// Working-set tags for tests. Stored fixtures use one fixed lineage so a
/// hydrated tag can be compared whole; a lineage the ROOM minted is random by
/// design, so it is asserted by shape.
/// </summary>
internal static class Tags
{
  internal const string Lineage = "00112233445566778899aabbccddeeff";

  internal static CollabWorkingSetTag At(long epoch, string lineage = Lineage)
  {
    return new CollabWorkingSetTag(CollabWorkingSetTag.CurrentFormat, epoch, lineage);
  }

  /// <summary>Asserts a freshly minted tag and returns its lineage for comparison.</summary>
  internal static string AssertMinted(long epoch, CollabWorkingSetTag tag)
  {
    Assert.Equal(CollabWorkingSetTag.CurrentFormat, tag.Format);
    Assert.Equal(epoch, tag.Epoch);
    Assert.Matches("^[0-9a-f]{32}$", tag.Lineage);
    Assert.NotEqual(Lineage, tag.Lineage);

    return tag.Lineage;
  }
}

/// <summary>A directory of its own for one test, removed on dispose.</summary>
internal sealed class TemporaryDirectory : IDisposable
{
  internal string Path { get; } = System.IO.Path.Combine(
      System.IO.Path.GetTempPath(),
      $"blok-collab-{Guid.NewGuid():N}");

  public void Dispose()
  {
    if (Directory.Exists(Path))
    {
      Directory.Delete(Path, recursive: true);
    }
  }
}

internal sealed record StoredWorkingSet(byte[] Frames, CollabWorkingSetTag Tag);

/// <summary>
/// In-memory working-set store. WriteAsync yields once so that two
/// unserialized callers could interleave — which is what the lane proof
/// counts on. Concurrent entries are tracked as a second witness.
///
/// Every field is guarded: one store serves every doc, and rooms for
/// DIFFERENT docs do run at the same time (off-lane writes, a parallel
/// drain). Only same-doc access is serialized, and that is what the lane
/// proof measures.
/// </summary>
internal sealed class FakeWorkingSetStore : ICollabWorkingSetStore
{
  /// <summary>Throw on a cancelled token as the real store does; off by default.</summary>
  internal bool RefusesCancelledWrites { get; set; }

  private readonly Dictionary<string, StoredWorkingSet> documents = new(StringComparer.Ordinal);
  private readonly Lock guard = new();
  private readonly List<string> journal = [];
  private int inFlight;
  private int reads;
  private int writes;
  private int resets;
  private int deletes;
  private int retires;
  private int maxConcurrentEntries;
  private long writtenBytes;
  private int largestWriteBytes;
  private int mostFramesWritten;

  internal int Reads => Volatile.Read(ref reads);

  internal int Writes => Volatile.Read(ref writes);

  internal int Resets => Volatile.Read(ref resets);

  internal int Deletes => Volatile.Read(ref deletes);

  internal int MaxConcurrentEntries => Volatile.Read(ref maxConcurrentEntries);

  /// <summary>Total bytes handed to WriteAsync, failed attempts included.</summary>
  internal long WrittenBytes => Interlocked.Read(ref writtenBytes);

  internal int LargestWriteBytes => Volatile.Read(ref largestWriteBytes);

  internal int MostFramesWritten => Volatile.Read(ref mostFramesWritten);

  /// <summary>Every write and reset in the order it LANDED, as "write:{epoch}" / "reset:{epoch}".</summary>
  internal List<string> Journal
  {
    get
    {
      lock (guard)
      {
        return [.. journal];
      }
    }
  }

  internal Func<Task>? BeforeWrite { get; set; }

  internal Func<Task>? BeforeDelete { get; set; }

  internal Func<string, Exception?>? FailDeletes { get; set; }

  /// <summary>When it answers non-null for a doc, that doc's WriteAsync throws it instead of storing.</summary>
  internal Func<string, Exception?>? FailWrites { get; set; }

  /// <summary>
  /// Runs after a reset has been stored and before ResetAsync honours its
  /// token — the way a PUT can land and the awaiting task still throw for a
  /// token that flipped meanwhile.
  /// </summary>
  internal Action? AfterReset { get; set; }

  internal void Seed(string docId, IReadOnlyList<byte[]> updates, CollabWorkingSetTag tag)
  {
    lock (guard)
    {
      documents[docId] = new StoredWorkingSet(CollabWorkingSetCodec.EncodeFrames(updates), tag);
    }
  }

  internal bool Holds(string docId)
  {
    lock (guard)
    {
      return documents.ContainsKey(docId);
    }
  }

  internal StoredWorkingSet Stored(string docId)
  {
    lock (guard)
    {
      return documents[docId];
    }
  }

  internal List<byte[]> FramesOf(string docId)
  {
    Assert.True(CollabWorkingSetCodec.TryDecodeFrames(Stored(docId).Frames, out var updates));

    return updates;
  }

  public async Task<CollabWorkingSet?> ReadAsync(string docId, CancellationToken cancellationToken = default)
  {
    using var entry = Enter();
    Interlocked.Increment(ref reads);
    await Task.Yield();

    lock (guard)
    {
      return documents.TryGetValue(docId, out var stored)
        ? new CollabWorkingSet(stored.Frames, stored.Tag)
        : null;
    }
  }

  public async Task WriteAsync(
      string docId,
      byte[] updates,
      CollabWorkingSetTag tag,
      CancellationToken cancellationToken = default)
  {
    // LocalCollabStore's answer to a token already cancelled.
    if (RefusesCancelledWrites && cancellationToken.IsCancellationRequested)
    {
      throw new TaskCanceledException();
    }

    using var entry = Enter();
    Interlocked.Increment(ref writes);
    Interlocked.Add(ref writtenBytes, updates.Length);
    Assert.True(CollabWorkingSetCodec.TryDecodeFrames(updates, out var frames));

    lock (guard)
    {
      largestWriteBytes = Math.Max(largestWriteBytes, updates.Length);
      mostFramesWritten = Math.Max(mostFramesWritten, frames.Count);
    }

    if (BeforeWrite is not null)
    {
      await BeforeWrite();
    }

    await Task.Yield();

    if (FailWrites?.Invoke(docId) is { } failure)
    {
      throw failure;
    }

    lock (guard)
    {
      documents[docId] = new StoredWorkingSet(updates, tag);
      journal.Add($"write:{tag.Epoch}");
    }
  }

  public async Task ResetAsync(
      string docId,
      CollabWorkingSetTag newTag,
      CancellationToken cancellationToken = default)
  {
    using var entry = Enter();
    Interlocked.Increment(ref resets);
    await Task.Yield();

    lock (guard)
    {
      documents[docId] = new StoredWorkingSet([], newTag);
      journal.Add($"reset:{newTag.Epoch}");
    }

    AfterReset?.Invoke();
    cancellationToken.ThrowIfCancellationRequested();
  }

  /// <summary>When it answers non-null for a doc, that doc's RetireAsync throws it.</summary>
  internal Func<string, Exception?>? FailRetires { get; set; }

  internal int Retires => Volatile.Read(ref retires);

  public Task RetireAsync(string docId, CancellationToken cancellationToken = default)
  {
    Interlocked.Increment(ref retires);
    cancellationToken.ThrowIfCancellationRequested();

    if (FailRetires?.Invoke(docId) is { } failure)
    {
      throw failure;
    }

    lock (guard)
    {
      documents.Remove(docId);
      journal.Add("retire");
    }

    return Task.CompletedTask;
  }

  public async Task DeleteAsync(string docId, CancellationToken cancellationToken = default)
  {
    using var entry = Enter();
    Interlocked.Increment(ref deletes);

    if (BeforeDelete is not null)
    {
      await BeforeDelete();
    }

    cancellationToken.ThrowIfCancellationRequested();

    if (FailDeletes?.Invoke(docId) is { } failure)
    {
      throw failure;
    }

    lock (guard)
    {
      documents.Remove(docId);
      journal.Add("delete");
    }
  }

  private Entry Enter()
  {
    var depth = Interlocked.Increment(ref inFlight);

    lock (guard)
    {
      maxConcurrentEntries = Math.Max(maxConcurrentEntries, depth);
    }

    return new Entry(this);
  }

  private sealed class Entry(FakeWorkingSetStore owner) : IDisposable
  {
    public void Dispose()
    {
      Interlocked.Decrement(ref owner.inFlight);
    }
  }
}

internal sealed record RecordedSave(
    string DocId,
    JsonNode Data,
    string? Version,
    DocProjection? Projection);

internal sealed class FakeDocEndpoint : IDocEndpointClient
{
  private readonly Dictionary<string, LoadedDocument> documents = new(StringComparer.Ordinal);
  private readonly List<RecordedSave> saves = [];
  private readonly Lock guard = new();
  private int loads;

  internal int Loads => Volatile.Read(ref loads);

  /// <summary>A snapshot: a drain saves every room at once.</summary>
  internal List<RecordedSave> Saves
  {
    get
    {
      lock (guard)
      {
        return [.. saves];
      }
    }
  }

  internal Exception? LoadFailure { get; set; }

  internal Exception? NextSaveFailure { get; set; }

  /// <summary>How many saves after the next one fail the same way.</summary>
  internal int MoreSaveFailures { get; set; }

  internal string? NextSaveVersion { get; set; }

  /// <summary>When set, LoadAsync waits for it before answering.</summary>
  internal TaskCompletionSource? LoadGate { get; set; }

  /// <summary>When set, SaveAsync waits for it before answering.</summary>
  internal TaskCompletionSource? SaveGate { get; set; }

  /// <summary>
  /// Makes a save land in the record a later load answers with, the way a real
  /// consumer's endpoint behaves. Opt-in: most tests want the seeded document
  /// back no matter what was written over it.
  /// </summary>
  internal bool EchoesSaves { get; set; }

  internal void Holds(string docId, string text, string? version = null)
  {
    documents[docId] = new LoadedDocument(new JsonObject { ["text"] = text }, version);
  }

  /// <summary>A real OutputData object, for a room running the real converter.</summary>
  internal void HoldsDocument(string docId, JsonObject document, string? version = null)
  {
    documents[docId] = new LoadedDocument(document, version);
  }

  internal void HoldsNothing(string docId, string? version = null)
  {
    documents[docId] = new LoadedDocument(null, version);
  }

  public async Task<LoadedDocument> LoadAsync(string docId, CancellationToken cancellationToken)
  {
    Interlocked.Increment(ref loads);

    if (LoadGate is not null)
    {
      await LoadGate.Task.WaitAsync(cancellationToken);
    }

    if (LoadFailure is not null)
    {
      throw LoadFailure;
    }

    return documents.TryGetValue(docId, out var loaded)
      ? loaded
      : throw new DocEndpointException("collab: the doc endpoint GET returned 404.", 404);
  }

  public async Task<string?> SaveAsync(
      string docId,
      JsonNode outputData,
      string? version,
      DocProjection? projection,
      CancellationToken cancellationToken)
  {
    lock (guard)
    {
      saves.Add(new RecordedSave(docId, outputData.DeepClone(), version, projection));
    }

    if (SaveGate is not null)
    {
      // Cancels with HttpClient's texts (DocEndpointClientTests pins them):
      // a token cancelled before the call, then one cancelled during it.
      if (cancellationToken.IsCancellationRequested)
      {
        throw new TaskCanceledException();
      }

      try
      {
        await SaveGate.Task.WaitAsync(cancellationToken);
      }
      catch (TaskCanceledException error) when (cancellationToken.IsCancellationRequested)
      {
        throw new TaskCanceledException("The operation was canceled.", error, cancellationToken);
      }
    }

    if (NextSaveFailure is not null)
    {
      var failure = NextSaveFailure;

      if (MoreSaveFailures > 0)
      {
        MoreSaveFailures--;
      }
      else
      {
        NextSaveFailure = null;
      }

      throw failure;
    }

    var answer = NextSaveVersion;
    NextSaveVersion = null;

    // Only a save that COMPLETED reaches the record. A cancelled or refused
    // PUT leaves the consumer holding what it had, which is what makes a
    // failed write-back observable at all.
    if (EchoesSaves)
    {
      lock (guard)
      {
        documents[docId] = new LoadedDocument(outputData.DeepClone(), answer ?? version);
      }
    }

    return answer;
  }
}

/// <summary>
/// Stand-in for YDocConverter: the document is one "content" text root and
/// the OutputData shape is {"text": ...}.
/// </summary>
internal sealed class FakeDocConverter : ICollabDocConverter
{
  public ValueTask SeedAsync(YDoc doc, JsonNode outputData, CancellationToken cancellationToken = default)
  {
    Seed(doc, outputData);

    return ValueTask.CompletedTask;
  }

  public ValueTask<JsonNode> ExportAsync(YDoc doc, CancellationToken cancellationToken = default)
  {
    return ValueTask.FromResult(Export(doc));
  }

  public ValueTask ApplyOpsAsync(
      YDoc doc, IReadOnlyList<CollabEditOp> ops, CancellationToken cancellationToken = default)
  {
    ApplyOps(doc, ops);

    return ValueTask.CompletedTask;
  }

  /// <summary>Its "content" root holds no rich fields, so there is nothing to migrate.</summary>
  public ValueTask<int> MigrateRichTextAsync(YDoc doc, CancellationToken cancellationToken = default)
  {
    return ValueTask.FromResult(0);
  }

  internal int Seeds { get; private set; }

  internal int Exports { get; private set; }

  internal List<ulong> SeededClientIds { get; } = [];

  internal int Edits { get; private set; }

  /// <summary>Set to make the next ApplyOps refuse, as an invalid op would.</summary>
  internal CollabEditException? EditFailure { get; set; }

  internal Exception? EditFailureAfterApply { get; set; }

  /// <summary>Makes ApplyOps write nothing, as a real edit that changes nothing does.</summary>
  internal bool EditWritesNothing { get; set; }

  /// <summary>
  /// Makes ApplyOps move the doc by a NON-local update: bytes the room's
  /// local-update capture never sees, so the journal could not hold them.
  /// </summary>
  internal bool EditMovesTheDocUnseen { get; set; }

  internal bool EmitSecondEditUpdate { get; set; }

  /// <summary>Thrown by the next Export only, as the real converter does on a block whose shape a peer broke.</summary>
  internal Exception? NextExportFailure { get; set; }

  /// <summary>Thrown by EVERY Export: a document whose own data the converter cannot read.</summary>
  internal Exception? ExportFailure { get; set; }

  public void Seed(YDoc doc, JsonNode outputData)
  {
    Seeds++;
    SeededClientIds.Add(doc.ClientId);
    var text = doc.GetText("content");

    doc.Transact(transaction =>
    {
      var length = text.ToString().Length;

      if (length > 0)
      {
        text.Delete(transaction, 0, length);
      }

      text.Insert(transaction, 0, outputData["text"]?.GetValue<string>() ?? "");
    });
  }

  /// <summary>
  /// Enough of the real op semantics for the room's sake: an insert appends
  /// its text, an update replaces the whole root, a remove empties it. A
  /// refusal is expressed the way the real converter expresses one.
  /// </summary>
  public void ApplyOps(YDoc doc, IReadOnlyList<CollabEditOp> ops)
  {
    Edits++;

    if (EditFailure is not null)
    {
      throw EditFailure;
    }

    if (EditWritesNothing)
    {
      return;
    }

    if (EditMovesTheDocUnseen)
    {
      var foreign = new YDoc();

      foreign.Transact(transaction => foreign.GetText("content").Insert(transaction, 0, "unseen"));
      doc.ApplyUpdate(foreign.EncodeStateAsUpdate());

      return;
    }

    var text = doc.GetText("content");

    foreach (var op in ops)
    {
      doc.Transact(transaction =>
      {
        switch (op)
        {
          case CollabEditOp.Insert insert:
            text.Insert(
                transaction,
                text.ToString().Length,
                insert.Block["data"]?["text"]?.GetValue<string>() ?? "");

            break;

          case CollabEditOp.Update update:
            text.Delete(transaction, 0, text.ToString().Length);
            text.Insert(transaction, 0, update.Data["text"]?.GetValue<string>() ?? "");

            break;

          default:
            text.Delete(transaction, 0, text.ToString().Length);

            break;
        }
      });
    }

    if (EmitSecondEditUpdate)
    {
      doc.Transact(transaction => text.Insert(transaction, text.ToString().Length, "."));
    }

    if (EditFailureAfterApply is not null)
    {
      throw EditFailureAfterApply;
    }
  }

  public JsonNode Export(YDoc doc)
  {
    Exports++;

    if (ExportFailure is not null)
    {
      throw ExportFailure;
    }

    if (NextExportFailure is not null)
    {
      var failure = NextExportFailure;
      NextExportFailure = null;

      throw failure;
    }

    return new JsonObject { ["text"] = YDocs.Text(doc) };
  }
}

internal sealed class FakeMember(
    bool canWrite = true,
    bool acceptsControlFrames = false,
    string? actorId = null,
    CollabOperationSource protocolSource = CollabOperationSource.ClientV1) : ICollabMember
{
  public bool CanWrite => canWrite;

  public bool AcceptsControlFrames => acceptsControlFrames;

  public string? ActorId => actorId;

  public CollabOperationSource ProtocolSource => protocolSource;

  internal List<SyncWireMessage> Received { get; } = [];

  internal List<CollabCloseReason> Closes { get; } = [];

  internal bool Allowed { get; set; } = true;

  internal Exception? RecheckFailure { get; set; }

  internal TaskCompletionSource? RecheckEntered { get; set; }

  internal TaskCompletionSource? RecheckGate { get; set; }

  /// <summary>When set, the gate is awaited without the caller's token.</summary>
  internal bool RecheckIgnoresCancellation { get; set; }

  /// <summary>While set, what the member received is not worked through yet.</summary>
  internal TaskCompletionSource? Reading { get; set; }

  public Task WorkedThroughAsync() => Reading?.Task ?? Task.CompletedTask;

  public async ValueTask<bool> RecheckAccessAsync(CancellationToken cancellationToken)
  {
    RecheckEntered?.TrySetResult();

    if (RecheckGate is not null)
    {
      await RecheckGate.Task.WaitAsync(
          RecheckIgnoresCancellation ? CancellationToken.None : cancellationToken);
    }

    if (RecheckFailure is not null)
    {
      throw RecheckFailure;
    }

    return Allowed;
  }

  public void Send(byte[] frame)
  {
    Assert.True(SyncWire.TryDecode(frame, out var message, out var error), error);
    Received.Add(message);
  }

  public void Close(CollabCloseReason reason)
  {
    Closes.Add(reason);
  }
}

/// <summary>One call the room made to the activity observer.</summary>
internal readonly record struct CollabActivityRecord(
    string DocumentId,
    string ActorId,
    DateTimeOffset At,
    CollabActivityKind Kind);

/// <summary>
/// A host observer that keeps what it was told. The room dispatches OFF its
/// lane, so calls land on pool threads and the list is locked; the room chains
/// them, so the order read back is the order the room made them. Settle the
/// manager before asserting — that is what waits for the dispatch.
/// </summary>
internal sealed class RecordingActivityObserver : ICollabActivityObserver
{
  private readonly List<CollabActivityRecord> records = [];
  private TaskCompletionSource awaited =
      new(TaskCreationOptions.RunContinuationsAsynchronously);

  private int awaitedCount = int.MaxValue;

  /// <summary>While set, every call throws it. The room must survive that.</summary>
  internal Exception? Failure { get; set; }

  /// <summary>
  /// While set, every call stays inside <see cref="RecordAsync"/> until it is
  /// completed. This is how a SLOW host is modelled; a throwing one returns in
  /// microseconds and proves nothing about the lane.
  /// </summary>
  internal TaskCompletionSource? Gate { get; set; }

  internal IReadOnlyList<CollabActivityRecord> Records
  {
    get
    {
      lock (records)
      {
        return [.. records];
      }
    }
  }

  public ValueTask RecordAsync(
      string documentId,
      string actorId,
      DateTimeOffset at,
      CollabActivityKind kind,
      CancellationToken cancellationToken = default)
  {
    lock (records)
    {
      records.Add(new CollabActivityRecord(documentId, actorId, at, kind));

      if (records.Count >= awaitedCount)
      {
        awaited.TrySetResult();
      }
    }

    // Thrown SYNCHRONOUSLY, before any ValueTask exists: a dispatch that only
    // guards the awaited fault would still be taken down by this one.
    if (Failure is { } failure)
    {
      throw failure;
    }

    return Gate is { } gate ? new ValueTask(gate.Task) : ValueTask.CompletedTask;
  }

  /// <summary>
  /// Completes once <paramref name="count"/> records have arrived. Only for a
  /// close that DISCARDS the room: the manager has forgotten it by then, so
  /// its settle has nothing left to drain and cannot be the seam.
  /// </summary>
  internal Task WaitForAsync(int count)
  {
    lock (records)
    {
      if (records.Count >= count)
      {
        return Task.CompletedTask;
      }

      awaitedCount = count;
      awaited = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

      return awaited.Task;
    }
  }
}

/// <summary>Client-side Yjs helpers over the same "content" text root.</summary>
internal static class YDocs
{
  private static long nextClientId = 1_000_000;

  /// <summary>
  /// A doc with a unique client id. A random one would collide across a long
  /// run, and yjs drops a second update carrying an already-seen
  /// (client, clock) pair — which would silently hide room bugs.
  /// </summary>
  internal static YDoc NewClient()
  {
    return new YDoc((uint)Interlocked.Increment(ref nextClientId));
  }

  internal static byte[] UpdateAppending(YDoc doc, string value)
  {
    var text = doc.GetText("content");

    return doc.Transact(
            transaction => text.Insert(transaction, text.ToString().Length, value)) ??
        throw new InvalidOperationException("no update was emitted");
  }

  /// <summary>
  /// The other fundamental edit shape. A deletion creates NO structs — it
  /// marks existing items deleted and names them in the delete set — so the
  /// state vector is byte-identical across it. Nothing else in this harness
  /// produces one, which is how a skip keyed on the state vector went unseen.
  /// </summary>
  internal static byte[] UpdateDeleting(YDoc doc, int index, int length)
  {
    var text = doc.GetText("content");

    return doc.Transact(transaction => text.Delete(transaction, index, length)) ??
        throw new InvalidOperationException("no update was emitted");
  }

  internal static byte[] StateVector(YDoc doc)
  {
    return doc.EncodeStateVector();
  }

  internal static byte[] FullState(YDoc doc)
  {
    return doc.EncodeStateAsUpdate();
  }

  internal static void Apply(YDoc doc, byte[] update)
  {
    Assert.Equal(ApplyOutcome.Applied, doc.ApplyUpdate(update).Outcome);
  }

  internal static string Text(YDoc doc)
  {
    return doc.GetText("content").ToString();
  }

  internal static YDoc DocWith(string value)
  {
    var doc = NewClient();
    UpdateAppending(doc, value);

    return doc;
  }

  /// <summary>The text a fresh replica reads after applying <paramref name="frames"/> in order.</summary>
  internal static string Replay(IReadOnlyList<byte[]> frames)
  {
    var replica = NewClient();

    foreach (var frame in frames)
    {
      Apply(replica, frame);
    }

    return Text(replica);
  }
}

/// <summary>
/// Frames from test/unit/server-conformance/fixtures/sync-frames.json, as a
/// stock y-websocket + y-protocols client wrote them.
/// </summary>
internal static class SyncFrames
{
  internal static byte[] Payload(string name)
  {
    var fixture = JsonNode.Parse(File.ReadAllText(FixturePath())) ??
        throw new InvalidDataException("sync-frames.json is empty");

    foreach (var frame in fixture["frames"]!.AsArray())
    {
      if (frame?["name"]?.GetValue<string>() == name)
      {
        return Convert.FromHexString(frame["payloadHex"]!.GetValue<string>());
      }
    }

    throw new InvalidDataException($"sync-frames.json has no frame named {name}");
  }

  private static string FixturePath()
  {
    for (var current = new DirectoryInfo(AppContext.BaseDirectory);
         current is not null;
         current = current.Parent)
    {
      if (File.Exists(Path.Combine(current.FullName, "Blok.Server.slnx")))
      {
        return Path.GetFullPath(Path.Combine(
            current.FullName,
            "..", "..", "..",
            "test", "unit", "server-conformance", "fixtures",
            "sync-frames.json"));
      }
    }

    throw new DirectoryNotFoundException("Could not locate the Blok.Server solution root.");
  }
}

internal static class Waits
{
  private static readonly TimeSpan Deadline = TimeSpan.FromSeconds(10);

  /// <summary>
  /// Waits for work a RETRY timer will do. The retry is armed inside a posted
  /// lane callback, so the test cannot know the clock reading it was armed
  /// from — advancing once may miss it. Advancing on every poll cannot.
  /// </summary>
  internal static Task UntilAdvancingAsync(
      ManualTimeProvider time,
      TimeSpan step,
      Func<bool> condition,
      string what)
  {
    return UntilAsync(
        () =>
        {
          if (condition())
          {
            return true;
          }

          time.Advance(step);

          return condition();
        },
        what);
  }

  internal static async Task UntilAsync(Func<bool> condition, string what)
  {
    var deadline = DateTime.UtcNow + Deadline;

    while (!condition())
    {
      if (DateTime.UtcNow > deadline)
      {
        Assert.Fail($"timed out waiting for {what}");
      }

      await Task.Delay(10);
    }
  }
}

/// <summary>
/// In-memory <see cref="ICollabOperationStore"/>. Appends really do deduplicate
/// by operation id and really do assign sequences from 1, so a test that drives
/// it exercises the contract rather than a stub; the knobs reproduce the three
/// store behaviours a room has to survive — slow, failing, and "committed but
/// could not say so".
/// </summary>
internal sealed class FakeCollabOperationStore :
    ICollabOperationStore,
    ICollabOperationPurgeStore,
    ICollabOperationHistoryStore
{
  private readonly Dictionary<string, FakeOperationDocument> documents =
      new(StringComparer.Ordinal);
  private readonly Lock guard = new();
  private int opens;
  private int purges;

  /// <summary>
  /// Awaited inside every append before it commits — a slow store. The wait
  /// honours the caller's token, the way a store that is handed a cancelled
  /// token stops rather than committing: without that, a caller's commit
  /// timeout could never end the wait.
  /// </summary>
  internal Func<Task>? BeforeAppend { get; set; }

  /// <summary>
  /// Awaited inside every lookup before it answers, and token-aware for the
  /// same reason <see cref="BeforeAppend"/> is: a lookup runs in the room's
  /// lane too, so a store that hangs there wedges the document.
  /// </summary>
  internal Func<Task>? BeforeLookup { get; set; }

  /// <summary>
  /// Awaited inside DisposeAsync. Deliberately token-free, because
  /// IAsyncDisposable is: the caller has no token to hand it, which is what
  /// makes an unbounded dispose a lane wedge.
  /// </summary>
  internal Func<Task>? BeforeDispose { get; set; }

  /// <summary>Documents opened, so a test can see what a rejoin did NOT re-read.</summary>
  internal int Opens => Volatile.Read(ref opens);

  internal int Purges => Volatile.Read(ref purges);

  internal Func<string, Exception?>? FailPurgeAfterTombstone { get; set; }

  internal Action<string>? OnPurge { get; set; }

  /// <summary>
  /// When it answers non-null for a doc, that doc's AppendAsync throws it. An
  /// id that is already committed still answers Duplicate/Conflict: the lookup
  /// succeeds even where the write would not.
  /// </summary>
  internal Func<string, Exception?>? FailAppends { get; set; }

  /// <summary>
  /// When it answers non-null for a doc, that doc's WriteCheckpointAsync throws
  /// it. A checkpoint is only a replay accelerator, so a room has to survive
  /// this differently from a failed append.
  /// </summary>
  internal Func<string, Exception?>? FailCheckpoints { get; set; }

  /// <summary>When it answers non-null for a doc, that doc's ResetAsync throws it and changes nothing.</summary>
  internal Func<string, Exception?>? FailResets { get; set; }

  /// <summary>Resets record no created-at for the new lineage, as a backfilled store entry does.</summary>
  internal bool ResetsWithUnknownCreatedAt { get; set; }

  /// <summary>Record N is committed at the Unix epoch plus N times this.</summary>
  internal TimeSpan RecordSpacing { get; set; } = TimeSpan.FromSeconds(1);

  /// <summary>Cuts a current record's update short, so a replay cannot read it.</summary>
  internal void CorruptRecord(string docId, ulong sequence)
  {
    lock (guard)
    {
      var records = Document(docId).Records;
      var index = records.FindIndex(record => record.ServerSequence == sequence);
      var record = records[index];

      records[index] = record with { Update = record.Update[..(record.Update.Length / 2)] };
    }
  }

  /// <summary>The baseline a doc's head was reset with.</summary>
  internal IReadOnlyList<ReadOnlyMemory<byte>> Baseline(string docId)
  {
    lock (guard)
    {
      return documents.TryGetValue(docId, out var document) ? [.. document.Baseline] : [];
    }
  }

  /// <summary>
  /// With <see cref="FailAppends"/> set, journal the record before throwing:
  /// the UNKNOWN outcome — durable to the store, failed to the caller. Retrying
  /// the same operation id must then read as a duplicate.
  /// </summary>
  internal bool CommitBeforeFailing { get; set; }

  /// <summary>Committed records for a doc, oldest first.</summary>
  internal IReadOnlyList<CollabOperationRecord> Committed(string docId)
  {
    lock (guard)
    {
      return documents.TryGetValue(docId, out var document)
        ? [.. document.Records]
        : [];
    }
  }

  internal CollabDocumentHead? Head(string docId)
  {
    lock (guard)
    {
      return documents.TryGetValue(docId, out var document) ? document.Head : null;
    }
  }

  /// <summary>The published checkpoint for a doc, or null when none exists.</summary>
  internal CollabOperationCheckpoint? Checkpoint(string docId)
  {
    lock (guard)
    {
      return documents.TryGetValue(docId, out var document) ? document.Checkpoint : null;
    }
  }

  /// <summary>Another process takes the fence while a session is still live.</summary>
  internal void StealFence(string docId)
  {
    lock (guard)
    {
      Document(docId).Fence++;
    }
  }

  public ValueTask<CollabDocumentOpen> OpenAsync(
      string documentId,
      CancellationToken cancellationToken = default)
  {
    cancellationToken.ThrowIfCancellationRequested();
    Interlocked.Increment(ref opens);

    lock (guard)
    {
      var document = Document(documentId);

      if (document.Purged)
      {
        return ValueTask.FromResult(CollabDocumentOpen.Purged);
      }

      if (document.IsOpen)
      {
        return ValueTask.FromResult(CollabDocumentOpen.DocumentOpenElsewhere);
      }

      document.IsOpen = true;
      document.Fence++;

      var openResult = new CollabOperationOpenResult(
          document.Head,
          [.. document.Baseline],
          document.Checkpoint,
          [.. document.Records.Where(record =>
              record.ServerSequence > (document.Checkpoint?.Through ?? 0))]);

      return ValueTask.FromResult(
          CollabDocumentOpen.Opened(
              new FakeOperationSession(this, documentId, document.Fence, openResult)));
    }
  }

  public ValueTask<CollabDocumentPurgeOutcome> PurgeAsync(
      string documentId,
      CancellationToken cancellationToken = default)
  {
    cancellationToken.ThrowIfCancellationRequested();
    Interlocked.Increment(ref purges);

    lock (guard)
    {
      var document = Document(documentId);

      if (document.IsOpen)
      {
        return ValueTask.FromResult(CollabDocumentPurgeOutcome.DocumentOpenElsewhere);
      }

      document.Purged = true;
      OnPurge?.Invoke(documentId);

      if (FailPurgeAfterTombstone?.Invoke(documentId) is { } failure)
      {
        throw failure;
      }

      document.Baseline.Clear();
      document.Records.Clear();
      document.Superseded.Clear();
      document.Checkpoint = null;
      document.Head = null;

      return ValueTask.FromResult(CollabDocumentPurgeOutcome.Purged);
    }
  }

  /// <summary>When it answers non-null for a doc, that doc's lineage listing throws it.</summary>
  internal Func<string, Exception?>? FailListings { get; set; }

  public ValueTask<bool> IsPurgedAsync(
      string documentId,
      CancellationToken cancellationToken = default)
  {
    cancellationToken.ThrowIfCancellationRequested();

    lock (guard)
    {
      return ValueTask.FromResult(documents.TryGetValue(documentId, out var document) && document.Purged);
    }
  }

  public ValueTask<IReadOnlyList<CollabLineageInfo>> ListLineagesAsync(
      string documentId,
      CancellationToken cancellationToken = default)
  {
    cancellationToken.ThrowIfCancellationRequested();

    if (FailListings?.Invoke(documentId) is { } failure)
    {
      throw failure;
    }

    lock (guard)
    {
      var lineages = Lineages(Document(documentId));

      return ValueTask.FromResult<IReadOnlyList<CollabLineageInfo>>([.. lineages.Select(
          lineage => new CollabLineageInfo(
              lineage.Head.Lineage,
              lineage.Head.Epoch,
              lineage.Head.Format,
              lineage.CreatedAt,
              lineage.IsCurrent))]);
    }
  }

  public ValueTask<IReadOnlyList<ReadOnlyMemory<byte>>?> ReadBaselineAsync(
      string documentId,
      string lineage,
      CancellationToken cancellationToken = default)
  {
    cancellationToken.ThrowIfCancellationRequested();

    lock (guard)
    {
      return ValueTask.FromResult<IReadOnlyList<ReadOnlyMemory<byte>>?>(
          Find(Document(documentId), lineage)?.Baseline);
    }
  }

  public async IAsyncEnumerable<CollabRecordHeader> ReadHeadersAsync(
      string documentId,
      string lineage,
      [EnumeratorCancellation] CancellationToken cancellationToken = default)
  {
    await foreach (var record in ReadRecordsAsync(documentId, lineage, ulong.MaxValue, cancellationToken))
    {
      yield return new CollabRecordHeader(record.ServerSequence, record.CommittedAt, record.ActorId);
    }
  }

  public async IAsyncEnumerable<CollabOperationRecord> ReadRecordsAsync(
      string documentId,
      string lineage,
      ulong through,
      [EnumeratorCancellation] CancellationToken cancellationToken = default)
  {
    List<CollabOperationRecord> records;

    lock (guard)
    {
      records = [.. Find(Document(documentId), lineage)?.Records
          .Where(record => record.ServerSequence <= through) ?? []];
    }

    foreach (var record in records)
    {
      cancellationToken.ThrowIfCancellationRequested();
      await Task.Yield();

      yield return record;
    }
  }

  public ValueTask<CollabLineageDeleteOutcome> DeleteLineageAsync(
      string documentId,
      string lineage,
      CancellationToken cancellationToken = default)
  {
    cancellationToken.ThrowIfCancellationRequested();

    lock (guard)
    {
      var document = Document(documentId);

      if (document.Purged)
      {
        return ValueTask.FromResult(CollabLineageDeleteOutcome.Purged);
      }

      if (document.Head?.Lineage == lineage)
      {
        return ValueTask.FromResult(CollabLineageDeleteOutcome.Current);
      }

      // Every superseded copy goes, so an older one sharing the id is not
      // listed in its place. The local store hides those the same way.
      return ValueTask.FromResult(
          document.Superseded.RemoveAll(old => old.Head.Lineage == lineage) > 0
            ? CollabLineageDeleteOutcome.Deleted
            : CollabLineageDeleteOutcome.NotFound);
    }
  }

  /// <summary>Oldest first, current last, one per lineage id (the newest).</summary>
  private static List<FakeLineage> Lineages(FakeOperationDocument document)
  {
    if (document.Purged)
    {
      return [];
    }

    var all = new List<FakeLineage>(document.Superseded);

    if (document.Head is { } head)
    {
      all.Add(new FakeLineage(head, [.. document.Baseline], [.. document.Records], document.CreatedAt, IsCurrent: true));
    }

    return [.. all.Where((lineage, index) =>
        !all.Skip(index + 1).Any(newer => newer.Head.Lineage == lineage.Head.Lineage))];
  }

  private static FakeLineage? Find(FakeOperationDocument document, string lineage)
  {
    return Lineages(document).FirstOrDefault(entry => entry.Head.Lineage == lineage);
  }

  private FakeOperationDocument Document(string docId)
  {
    if (!documents.TryGetValue(docId, out var document))
    {
      document = new FakeOperationDocument();
      documents[docId] = document;
    }

    return document;
  }

  private sealed class FakeOperationDocument
  {
    internal CollabDocumentHead? Head { get; set; }

    internal List<ReadOnlyMemory<byte>> Baseline { get; set; } = [];

    internal CollabOperationCheckpoint? Checkpoint { get; set; }

    internal List<CollabOperationRecord> Records { get; } = [];

    internal long Fence { get; set; }

    internal bool IsOpen { get; set; }

    internal bool Purged { get; set; }

    /// <summary>Lineages a reset replaced, oldest first, kept as history.</summary>
    internal List<FakeLineage> Superseded { get; } = [];

    internal DateTimeOffset? CreatedAt { get; set; }
  }

  private sealed record FakeLineage(
      CollabDocumentHead Head,
      List<ReadOnlyMemory<byte>> Baseline,
      List<CollabOperationRecord> Records,
      DateTimeOffset? CreatedAt,
      bool IsCurrent = false);

  private sealed class FakeOperationSession(
      FakeCollabOperationStore store,
      string documentId,
      long fence,
      CollabOperationOpenResult openResult) : ICollabOperationSession
  {
    private bool disposed;

    public CollabOperationOpenResult OpenResult => openResult;

    public async ValueTask<CollabOperationLookup> FindCommittedAsync(
        string operationId,
        ReadOnlyMemory<byte> digest,
        CancellationToken cancellationToken = default)
    {
      ArgumentNullException.ThrowIfNull(operationId);
      cancellationToken.ThrowIfCancellationRequested();

      var pause = store.BeforeLookup;

      if (pause is not null)
      {
        await pause().WaitAsync(cancellationToken);
      }

      lock (store.guard)
      {
        var existing = Committed(Fenced(), operationId);

        return existing is null
          ? new CollabOperationLookup(CollabOperationLookupOutcome.NotCommitted, 0)
          : new CollabOperationLookup(
              digest.Span.SequenceEqual(existing.Digest.Span)
                ? CollabOperationLookupOutcome.Duplicate
                : CollabOperationLookupOutcome.Conflict,
              existing.ServerSequence);
      }
    }

    public async ValueTask<CollabOperationAppendResult> AppendAsync(
        CollabOperationCandidate candidate,
        CancellationToken cancellationToken = default)
    {
      ArgumentNullException.ThrowIfNull(candidate);
      cancellationToken.ThrowIfCancellationRequested();

      var pause = store.BeforeAppend;

      if (pause is not null)
      {
        await pause().WaitAsync(cancellationToken);
      }

      var failure = store.FailAppends?.Invoke(documentId);

      lock (store.guard)
      {
        var document = Fenced();
        var existing = Committed(document, candidate.OperationId);

        if (existing is not null)
        {
          return new CollabOperationAppendResult(
              candidate.Digest.Span.SequenceEqual(existing.Digest.Span)
                ? CollabOperationAppendOutcome.Duplicate
                : CollabOperationAppendOutcome.Conflict,
              existing.ServerSequence);
        }

        if (failure is not null && !store.CommitBeforeFailing)
        {
          throw failure;
        }

        var head = document.Head ?? throw new InvalidOperationException(
            $"collab: \"{documentId}\" was never seeded; reset it first");
        var sequence = head.DurableThrough + 1;

        document.Records.Add(new CollabOperationRecord(
            candidate.OperationId,
            sequence,
            DateTimeOffset.UnixEpoch + (store.RecordSpacing * sequence),
            candidate.ActorId,
            candidate.Source,
            candidate.Update,
            candidate.Digest));
        document.Head = head with { DurableThrough = sequence };

        return failure is not null
          ? throw failure
          : new CollabOperationAppendResult(
              CollabOperationAppendOutcome.Committed,
              sequence);
      }
    }

    public ValueTask WriteCheckpointAsync(
        CollabOperationCheckpoint checkpoint,
        CancellationToken cancellationToken = default)
    {
      ArgumentNullException.ThrowIfNull(checkpoint);
      cancellationToken.ThrowIfCancellationRequested();

      var failure = store.FailCheckpoints?.Invoke(documentId);

      lock (store.guard)
      {
        var document = Fenced();

        if (failure is not null)
        {
          throw failure;
        }

        if (checkpoint.Through == 0 ||
            checkpoint.Through > (document.Head?.DurableThrough ?? 0) ||
            checkpoint.Through < (document.Checkpoint?.Through ?? 0))
        {
          throw new ArgumentOutOfRangeException(
              nameof(checkpoint),
              checkpoint.Through,
              "a checkpoint must name a committed sequence at or above the published one");
        }

        // Republishing the sequence already published is an accepted no-op.
        if (checkpoint.Through != document.Checkpoint?.Through)
        {
          document.Checkpoint = checkpoint;
        }
      }

      return ValueTask.CompletedTask;
    }

    public ValueTask<CollabDocumentHead> ResetAsync(
        CollabOperationReset reset,
        CancellationToken cancellationToken = default)
    {
      ArgumentNullException.ThrowIfNull(reset);
      cancellationToken.ThrowIfCancellationRequested();

      if (store.FailResets?.Invoke(documentId) is { } failure)
      {
        throw failure;
      }

      lock (store.guard)
      {
        var document = Fenced();

        if (document.Head is { } previous)
        {
          document.Superseded.Add(new FakeLineage(
              previous,
              document.Baseline,
              [.. document.Records],
              document.CreatedAt));
        }

        // Record times count seconds from the epoch, so a lineage start there
        // never sorts after its own records.
        document.CreatedAt = store.ResetsWithUnknownCreatedAt ? null : DateTimeOffset.UnixEpoch;
        document.Baseline = [.. reset.Baseline];
        document.Checkpoint = null;
        document.Records.Clear();
        document.Head = new CollabDocumentHead(
            reset.Format,
            reset.Epoch,
            reset.Lineage,
            DurableThrough: 0);

        return ValueTask.FromResult(document.Head);
      }
    }

    public async ValueTask DisposeAsync()
    {
      if (!disposed)
      {
        disposed = true;

        var pause = store.BeforeDispose;

        if (pause is not null)
        {
          await pause();
        }

        lock (store.guard)
        {
          var document = store.Document(documentId);

          // A session that lost the fence releases nothing: the hold it would
          // clear now belongs to whoever reclaimed the document.
          if (document.Fence == fence)
          {
            document.IsOpen = false;
          }
        }
      }
    }

    private static CollabOperationRecord? Committed(
        FakeOperationDocument document,
        string operationId)
    {
      return document.Records.Find(record =>
          string.Equals(record.OperationId, operationId, StringComparison.Ordinal));
    }

    private FakeOperationDocument Fenced()
    {
      ObjectDisposedException.ThrowIf(disposed, this);

      var document = store.Document(documentId);

      return document.Fence == fence
        ? document
        : throw new CollabOperationFenceLostException();
    }
  }
}
