using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using Blok.Server.Collab;
using Blok.Server.Documents;
using Blok.Server.Yjs;
using Xunit;

namespace Blok.Server.Tests.Collab;

/// <summary>Sync-protocol, echo, export and compaction behaviour of one room.</summary>
public sealed class CollabRoomTests
{
  private const string DocId = "doc-1";

  // 32 lowercase hex, the operation-id shape the v2 codec enforces.
  private const string OpOne = "0123456789abcdef0123456789abcdef";
  private const string OpTwo = "fedcba9876543210fedcba9876543210";
  private const string OpThree = "00112233445566778899aabbccddeeff";
  private const string OpFour = "11111111222222223333333344444444";
  private const string OpFive = "5555555566666666777777778888888a";
  private const string OpSix = "99999999aaaaaaaabbbbbbbbcccccccd";

  private readonly FakeWorkingSetStore store = new();
  private readonly FakeCollabOperationStore operations = new();
  private readonly RecordingActivityObserver activity = new();
  private readonly FakeDocEndpoint endpoint = new();
  private readonly FakeDocConverter converter = new();
  private readonly ManualTimeProvider time = new();
  private readonly List<string> log = [];

  [Fact]
  public async Task AnswersSyncStep1WithTheDiffAndItsOwnSyncStep1()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var member = new FakeMember();
    var membership = await Join(manager, member);
    var client = YDocs.NewClient();
    member.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncStep1Frame(YDocs.StateVector(client))),
        CancellationToken.None);

    Assert.Collection(
        member.Received,
        frame => YDocs.Apply(client, Assert.IsType<SyncStep2Frame>(frame).Update),
        frame => Assert.Equal(
            YDocs.StateVector(client),
            Assert.IsType<SyncStep1Frame>(frame).StateVector));
    Assert.Equal("hello", YDocs.Text(client));
  }

  [Fact]
  public async Task AppliesAWriterUpdateAppendsItOnceAndBroadcastsToOthersOnly()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var writer = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var framesBefore = store.FramesOf(DocId).Count;
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, " world");
    writer.Received.Clear();
    other.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(update)),
        CancellationToken.None);

    Assert.Empty(writer.Received);
    var relayed = Assert.IsType<SyncUpdateFrame>(Assert.Single(other.Received));
    Assert.Equal(update, relayed.Update);
    await Waits.UntilAsync(
        () => store.FramesOf(DocId).Count == framesBefore + 1,
        "the working set to catch up");
    Assert.Equal(update, store.FramesOf(DocId)[^1]);
    Assert.Equal("hello world", await ExportedTextAsync(manager));
  }

  [Fact]
  public async Task AppliesAWriterSyncStep2ForALateJoinerWithOfflineEdits()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var early = new FakeMember();
    var late = new FakeMember();
    await Join(manager, early);
    var membership = await Join(manager, late);
    var offline = await SyncedClientAsync(manager, "hello");
    var edit = YDocs.UpdateAppending(offline, "!");
    early.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncStep2Frame(edit)),
        CancellationToken.None);

    Assert.Equal(edit, Assert.IsType<SyncUpdateFrame>(Assert.Single(early.Received)).Update);
    Assert.Equal("hello!", await ExportedTextAsync(manager));
  }

  [Fact]
  public async Task DropsSyncStep2AndUpdatesFromReadOnlyMembersButAnswersTheirSyncStep1()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var reader = new FakeMember(canWrite: false);
    var writer = new FakeMember();
    var membership = await Join(manager, reader);
    await Join(manager, writer);
    var framesBefore = store.FramesOf(DocId).Count;
    var client = await SyncedClientAsync(manager, "hello");
    var edit = YDocs.UpdateAppending(client, " hacked");
    reader.Received.Clear();
    writer.Received.Clear();

    await membership.ReceiveAsync(SyncWire.Encode(new SyncUpdateFrame(edit)), CancellationToken.None);
    await membership.ReceiveAsync(SyncWire.Encode(new SyncStep2Frame(edit)), CancellationToken.None);
    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncStep1Frame([0])),
        CancellationToken.None);

    Assert.Empty(writer.Received);
    Assert.Equal(framesBefore, store.FramesOf(DocId).Count);
    Assert.Collection(
        reader.Received,
        frame => Assert.IsType<SyncStep2Frame>(frame),
        frame => Assert.IsType<SyncStep1Frame>(frame));
    Assert.Equal("hello", await ExportedTextAsync(manager));
  }

  [Fact]
  public async Task RelaysAwarenessAndQueryAwarenessToOthersEvenFromReadOnlyMembers()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var reader = new FakeMember(canWrite: false);
    var other = new FakeMember();
    var membership = await Join(manager, reader);
    await Join(manager, other);
    reader.Received.Clear();
    other.Received.Clear();
    var stock = SyncFrames.Payload("awareness");

    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(stock)),
        CancellationToken.None);
    await membership.ReceiveAsync(
        SyncWire.Encode(new QueryAwarenessFrame()),
        CancellationToken.None);

    Assert.Empty(reader.Received);
    Assert.Collection(
        other.Received,
        frame => Assert.Equal(stock, Assert.IsType<AwarenessFrame>(frame).Update),
        frame => Assert.IsType<QueryAwarenessFrame>(frame));
  }

  /// <summary>
  /// A stock client JSON.parses every state in a relayed awareness frame and
  /// its provider ends the session when that throws, so one member's bad
  /// frame must never reach the others. A third one closes the sender: a
  /// stock client never produces these.
  /// </summary>
  [Theory]
  [InlineData(new byte[] { 0x01, 0x02, 0x03 })]
  [InlineData(new byte[] { 0x01, 0x02, 0x03, 0x01, (byte)'{' })]
  public async Task DropsAMalformedAwarenessFrameAndClosesTheSenderOnTheThird(byte[] payload)
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var sender = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, sender);
    await Join(manager, other);
    other.Received.Clear();
    var frame = SyncWire.Encode(new AwarenessFrame(payload));

    await membership.ReceiveAsync(frame, CancellationToken.None);
    await membership.ReceiveAsync(frame, CancellationToken.None);
    Assert.Empty(sender.Closes);
    await membership.ReceiveAsync(frame, CancellationToken.None);
    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(SyncFrames.Payload("awareness"))),
        CancellationToken.None);

    Assert.Equal([CollabCloseReason.BadAwareness], sender.Closes);
    Assert.Empty(other.Received);
    Assert.Contains(log, line => line.Contains("malformed awareness", StringComparison.Ordinal));
  }

  [Fact]
  public async Task DropsAnAwarenessFrameThatClaimsMoreClientsThanTheRoomRelays()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var flooder = new FakeMember();
    var victim = new FakeMember();
    var membership = await Join(manager, flooder);
    await Join(manager, victim);
    victim.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessClaiming(100_000))),
        CancellationToken.None);

    Assert.Empty(victim.Received);
    Assert.Contains(log, line => line.Contains("100000", StringComparison.Ordinal));
  }

  /// <summary>An explicit zero is kept, not read as "use the default": no presence is relayed.</summary>
  [Fact]
  public async Task AZeroAwarenessClientCapRelaysNoPresence()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager(new CollabRoomOptions { MaxAwarenessClients = 0 });
    var sender = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, sender);
    await Join(manager, other);
    other.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessClaiming(1))),
        CancellationToken.None);

    Assert.Empty(other.Received);
    Assert.Empty(sender.Closes);
  }

  [Fact]
  public async Task RelaysAwarenessAtTheClientCapAndDropsTheFrameAboveIt()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager(new CollabRoomOptions { MaxAwarenessClients = 4 });
    var sender = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, sender);
    await Join(manager, other);
    other.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessClaiming(4))),
        CancellationToken.None);

    // Over the cap is a best-effort drop, never a strike: a genuinely huge
    // room answers every queryAwareness with every state it knows.
    for (var attempt = 0; attempt < 3; attempt++)
    {
      await membership.ReceiveAsync(
          SyncWire.Encode(new AwarenessFrame(AwarenessClaiming(5))),
          CancellationToken.None);
    }

    Assert.Equal(
        AwarenessClaiming(4),
        Assert.IsType<AwarenessFrame>(Assert.Single(other.Received)).Update);
    Assert.Empty(sender.Closes);
  }

  /// <summary>
  /// Presence for viewers is deliberate — they belong in the presence stack —
  /// so a read-only member's awareness relays; the cap that bounds it is the
  /// same one a writer gets, because neither can fabricate more peers.
  /// </summary>
  [Fact]
  public async Task HoldsAReadOnlyMembersPresenceToTheSameClientCap()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager(new CollabRoomOptions { MaxAwarenessClients = 4 });
    var reader = new FakeMember(canWrite: false);
    var other = new FakeMember();
    var membership = await Join(manager, reader);
    await Join(manager, other);
    other.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessClaiming(4))),
        CancellationToken.None);
    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessClaiming(5))),
        CancellationToken.None);

    Assert.Equal(
        AwarenessClaiming(4),
        Assert.IsType<AwarenessFrame>(Assert.Single(other.Received)).Update);
  }

  [Fact]
  public async Task DropsAnAwarenessFrameWhoseClientCountCannotBeRead()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var sender = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, sender);
    await Join(manager, other);
    other.Received.Clear();

    // An unterminated varuint: no count, so nothing to hold to the cap.
    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame([0x80])),
        CancellationToken.None);

    Assert.Empty(other.Received);
  }

  [Fact]
  public async Task BroadcastsQueryAwarenessToTheOthersWhenSomeoneJoins()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var first = new FakeMember();
    var second = new FakeMember();
    await Join(manager, first);

    await Join(manager, second);

    // Predicate-based, not exact: both members also get their own join-time
    // identities frame, which is not what this test is about.
    Assert.Single(first.Received, frame => frame is QueryAwarenessFrame);
    Assert.DoesNotContain(second.Received, frame => frame is QueryAwarenessFrame);
  }

  [Fact]
  public async Task SendsTheEpochControlFrameFirstOnlyToMembersThatNegotiatedIt()
  {
    endpoint.Holds(DocId, "hello");
    store.Seed(DocId, [YDocs.FullState(YDocs.DocWith("hello"))], Tags.At(6));
    var manager = CreateManager();
    var negotiated = new FakeMember(acceptsControlFrames: true);
    var stock = new FakeMember();
    var membership = await Join(manager, negotiated);
    await Join(manager, stock);

    Assert.Equal(Tags.At(6), membership.Tag);
    Assert.Equal(
        Tags.At(6),
        Assert.IsType<BlokControlFrame>(negotiated.Received[0]).Tag);
    Assert.DoesNotContain(stock.Received, frame => frame is BlokControlFrame);
    // Default options announce no cap, so no limits frame follows.
    Assert.DoesNotContain(negotiated.Received, frame => frame is BlokLimitsFrame);
  }

  [Fact]
  public async Task AnnouncesTheMessageCapRightAfterTheControlFrame()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager(
        new CollabRoomOptions { AnnouncedMaxMessageBytes = 1L << 20 });
    var negotiated = new FakeMember(acceptsControlFrames: true);
    var stock = new FakeMember();
    await Join(manager, negotiated);
    await Join(manager, stock);

    Assert.IsType<BlokControlFrame>(negotiated.Received[0]);
    Assert.Equal(
        1L << 20,
        Assert.IsType<BlokLimitsFrame>(negotiated.Received[1]).MaxMessageBytes);
    Assert.DoesNotContain(stock.Received, frame => frame is BlokLimitsFrame);
  }

  [Fact]
  public async Task IgnoresMalformedFramesAndUnusableUpdates()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var writer = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var framesBefore = store.FramesOf(DocId).Count;
    other.Received.Clear();

    await membership.ReceiveAsync([0xff, 0xff, 0xff], CancellationToken.None);
    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame([0xde, 0xad, 0xbe, 0xef, 0x01])),
        CancellationToken.None);
    await membership.ReceiveAsync(
        SyncWire.Encode(new PermissionDeniedFrame("nope")),
        CancellationToken.None);

    Assert.Empty(other.Received);
    Assert.Equal(framesBefore, store.FramesOf(DocId).Count);
    Assert.Equal("hello", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// The pre-apply screen refuses only Malformed and TooDeep, and refusing is
  /// a DROP: the member keeps its connection, because one bad frame is not
  /// evidence the rest of the session is bad.
  /// </summary>
  [Fact]
  public async Task AMalformedUpdateIsDroppedWithoutClosingTheMember()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var writer = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var framesBefore = store.FramesOf(DocId).Count;
    other.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame([0xde, 0xad, 0xbe, 0xef, 0x01])),
        CancellationToken.None);

    Assert.Empty(writer.Closes);
    Assert.Empty(other.Closes);
    Assert.Empty(other.Received);
    Assert.Equal(framesBefore, store.FramesOf(DocId).Count);
  }

  /// <summary>
  /// Locked Decision 9: NUL is ordinary data. Refusing an update that carries
  /// one would not remove it — the sender's state vector already covers it,
  /// so every following SyncStep2 would resend it forever.
  /// </summary>
  [Fact]
  public async Task ARoomAppliesANulBearingUpdateAndExportsItIntact()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var writer = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var framesBefore = store.FramesOf(DocId).Count;
    other.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(client, "a\0b"))),
        CancellationToken.None);

    Assert.Empty(writer.Closes);
    Assert.Contains(other.Received, frame => frame is SyncUpdateFrame);
    await Waits.UntilAsync(
        () => store.FramesOf(DocId).Count == framesBefore + 1,
        "the working set to catch up");
    Assert.Equal("helloa\0b", await ExportedTextAsync(manager));
  }

  [Fact]
  public async Task ExportsAfterTheDebounceAndNotBefore()
  {
    endpoint.Holds(DocId, "hello", version: "v7");
    var manager = CreateManager();
    var membership = await Join(manager, new FakeMember());
    await Edit(manager, membership, " world");

    time.Advance(TimeSpan.FromMilliseconds(1900));
    await manager.SettleAsync();
    Assert.Empty(endpoint.Saves);

    time.Advance(TimeSpan.FromMilliseconds(100));
    await Waits.UntilAsync(() => endpoint.Saves.Count == 1, "the debounced export");

    var save = Assert.Single(endpoint.Saves);
    Assert.Equal(DocId, save.DocId);
    Assert.Equal("hello world", save.Data["text"]?.GetValue<string>());
    Assert.Equal("v7", save.Version);
  }

  [Fact]
  public async Task ExportsNoLaterThanTheMaxDelayUnderContinuousEdits()
  {
    endpoint.Holds(DocId, "");
    var manager = CreateManager();
    var membership = await Join(manager, new FakeMember());

    for (var edit = 0; edit < 6; edit++)
    {
      await Edit(manager, membership, "x");
      time.Advance(TimeSpan.FromMilliseconds(1500));
      await manager.SettleAsync();
      Assert.Empty(endpoint.Saves);
    }

    await Edit(manager, membership, "x");
    time.Advance(TimeSpan.FromMilliseconds(1000));
    await Waits.UntilAsync(() => endpoint.Saves.Count == 1, "the max-delay export");

    Assert.Equal("xxxxxxx", endpoint.Saves[0].Data["text"]?.GetValue<string>());
  }

  [Fact]
  public async Task RetriesAFailedExportOnTheNextTickAndKeepsTheBlob()
  {
    endpoint.Holds(DocId, "hello");
    endpoint.NextSaveFailure = new DocEndpointException("collab: the doc endpoint PUT returned 502.", 502);
    var manager = CreateManager();
    var membership = await Join(manager, new FakeMember());
    await Edit(manager, membership, "!");

    time.Advance(TimeSpan.FromSeconds(2));
    await Waits.UntilAsync(() => endpoint.Saves.Count == 1, "the failing export");
    await Waits.UntilAdvancingAsync(
        time, TimeSpan.FromSeconds(2), () => endpoint.Saves.Count == 2, "the retried export");

    Assert.Equal("hello!", endpoint.Saves[1].Data["text"]?.GetValue<string>());

    // The blob write runs beside the lane and nothing above orders it: the
    // export the wait watched does not carry it, and SettleAsync drains the
    // lane, not the in-flight persist. Reading once races it.
    await Waits.UntilAsync(
        () => store.FramesOf(DocId).Count == 2,
        "the working set to keep both frames");
  }

  /// <summary>
  /// A peer can write a shape the converter refuses. The export must not
  /// stall until somebody edits again: it is retried with the backoff a
  /// failed PUT gets, and the log names the block the converter refused.
  /// </summary>
  [Fact]
  public async Task RetriesAnExportTheConverterRefusedWithBackoff()
  {
    endpoint.Holds(DocId, "hello");
    converter.NextExportFailure = new InvalidDataException(
        "collab: block \"b-1\" has data that is not a map.");
    var manager = CreateManager();
    var membership = await Join(manager, new FakeMember());
    await Edit(manager, membership, "!");

    time.Advance(TimeSpan.FromSeconds(2));
    await manager.SettleAsync();

    Assert.Equal(1, converter.Exports);
    Assert.Empty(endpoint.Saves);
    Assert.Contains(log, line => line.Contains("b-1", StringComparison.Ordinal));
    Assert.DoesNotContain(log, line => line.Contains("background work failed", StringComparison.Ordinal));
    Assert.True(time.ArmedTimerCount > 0, "the export has to be retried");

    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromSeconds(2),
        () => endpoint.Saves.Count == 1,
        "the retried export");
    Assert.Equal("hello!", endpoint.Saves[0].Data["text"]?.GetValue<string>());
  }

  [Fact]
  public async Task CoalescesEditsMadeDuringAnInFlightExportIntoTheNextOne()
  {
    endpoint.Holds(DocId, "a");
    endpoint.SaveGate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var manager = CreateManager();
    var membership = await Join(manager, new FakeMember());
    await Edit(manager, membership, "b");
    time.Advance(TimeSpan.FromSeconds(2));
    await Waits.UntilAsync(() => endpoint.Saves.Count == 1, "the first export");

    await Edit(manager, membership, "c");
    time.Advance(TimeSpan.FromSeconds(2));
    await manager.SettleAsync();
    Assert.Single(endpoint.Saves);

    endpoint.SaveGate.SetResult();
    endpoint.SaveGate = null;
    await Waits.UntilAsync(() => time.ArmedTimerCount > 0, "the export to be re-armed");
    time.Advance(TimeSpan.FromSeconds(2));
    await Waits.UntilAsync(() => endpoint.Saves.Count == 2, "the coalesced export");

    Assert.Equal("ab", endpoint.Saves[0].Data["text"]?.GetValue<string>());
    Assert.Equal("abc", endpoint.Saves[1].Data["text"]?.GetValue<string>());
  }

  [Fact]
  public async Task CarriesTheVersionEachSaveAnswersWithIntoTheNextSave()
  {
    endpoint.Holds(DocId, "a", version: "v1");
    endpoint.NextSaveVersion = "v2";
    var manager = CreateManager();
    var membership = await Join(manager, new FakeMember());

    await Edit(manager, membership, "b");
    time.Advance(TimeSpan.FromSeconds(2));
    await Waits.UntilAsync(() => endpoint.Saves.Count == 1, "the first export");
    await manager.SettleAsync();
    await Edit(manager, membership, "c");
    time.Advance(TimeSpan.FromSeconds(2));
    await Waits.UntilAsync(() => endpoint.Saves.Count == 2, "the second export");

    Assert.Equal("v1", endpoint.Saves[0].Version);
    Assert.Equal("v2", endpoint.Saves[1].Version);
  }

  [Fact]
  public async Task SeedsEveryRoomUnderItsOwnRandomClientId()
  {
    var manager = CreateManager();

    for (var index = 0; index < 40; index++)
    {
      endpoint.Holds($"doc-{index}", "seed");
      var result = await manager.JoinAsync($"doc-{index}", new FakeMember(), CancellationToken.None);
      Assert.Equal(CollabJoinStatus.Joined, result.Status);
    }

    Assert.Equal(40, converter.SeededClientIds.Distinct().Count());
    Assert.All(converter.SeededClientIds, id => Assert.InRange(id, 0UL, uint.MaxValue));
  }

  [Fact]
  public async Task CompactsAnOversizedWorkingSetOnLoadByFrameCount()
  {
    var source = YDocs.NewClient();
    var updates = new List<byte[]>();

    foreach (var piece in new[] { "a", "b", "c", "d", "e" })
    {
      updates.Add(YDocs.UpdateAppending(source, piece));
    }

    store.Seed(DocId, updates, Tags.At(2));
    var manager = CreateManager(new CollabRoomOptions { CompactionFrameThreshold = 4 });

    await Join(manager, new FakeMember());

    var frames = store.FramesOf(DocId);
    Assert.Single(frames);
    Assert.Equal(Tags.At(2), store.Stored(DocId).Tag);
    var replica = YDocs.NewClient();
    YDocs.Apply(replica, frames[0]);
    Assert.Equal("abcde", YDocs.Text(replica));
    Assert.Equal(0, endpoint.Loads);
  }

  [Fact]
  public async Task CompactsAnOversizedWorkingSetOnLoadByByteSize()
  {
    var source = YDocs.NewClient();
    var updates = new List<byte[]>
    {
      YDocs.UpdateAppending(source, new string('a', 200)),
      YDocs.UpdateAppending(source, new string('b', 200)),
    };
    store.Seed(DocId, updates, Tags.At(0));
    var manager = CreateManager(new CollabRoomOptions { CompactionByteThreshold = 256 });

    await Join(manager, new FakeMember());

    Assert.Single(store.FramesOf(DocId));
    Assert.Equal(new string('a', 200) + new string('b', 200), await ExportedTextAsync(manager));
  }

  [Fact]
  public async Task LeavesASmallWorkingSetAloneOnLoad()
  {
    var source = YDocs.NewClient();
    var updates = new List<byte[]>
    {
      YDocs.UpdateAppending(source, "a"),
      YDocs.UpdateAppending(source, "b"),
    };
    store.Seed(DocId, updates, Tags.At(0));
    var manager = CreateManager();

    await Join(manager, new FakeMember());

    Assert.Equal(0, store.Writes);
    Assert.Equal(2, store.FramesOf(DocId).Count);
  }

  [Fact]
  public async Task AJoinerCancellingMidSeedDoesNotPoisonTheSeedForTheOthers()
  {
    endpoint.Holds(DocId, "hello");
    endpoint.LoadGate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var manager = CreateManager();
    using var cancellation = new CancellationTokenSource();

    var first = manager.JoinAsync(DocId, new FakeMember(), cancellation.Token).AsTask();
    var second = manager.JoinAsync(DocId, new FakeMember(), CancellationToken.None).AsTask();
    await Waits.UntilAsync(() => endpoint.Loads == 1, "the seed load to start");
    cancellation.Cancel();
    endpoint.LoadGate.SetResult();

    await Assert.ThrowsAnyAsync<OperationCanceledException>(() => first);
    Assert.Equal(CollabJoinStatus.Joined, (await second).Status);
    Assert.Equal(1, endpoint.Loads);
    Assert.Equal(1, converter.Seeds);
    Assert.Equal("hello", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// The update is already applied and relayed, so a store failure must not
  /// reach the sender's socket: it is logged and retried, and the export the
  /// update earned still happens. An S3 timeout arrives as
  /// TaskCanceledException, which the room used to mistake for its own
  /// shutdown and swallow whole — losing the export as well.
  ///
  /// A working-set-only room, deliberately: the blob is the only durable copy
  /// there, so its write failing is a retry. A journal-backed room's commit
  /// failure is not (see AppendFailureClosesEveryMemberWithCommitUnavailable).
  /// </summary>
  [Fact]
  public async Task AStoreTimeoutDuringAnApplyIsLoggedRetriedAndStillExports()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var writer = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    other.Received.Clear();
    store.FailWrites = _ => new TaskCanceledException("s3 timed out");

    await membership.ReceiveAsync(SyncWire.Encode(new SyncUpdateFrame(update)), CancellationToken.None);

    Assert.Equal(update, Assert.IsType<SyncUpdateFrame>(Assert.Single(other.Received)).Update);
    await Waits.UntilAsync(
        () => log.Any(line => line.Contains("could not persist", StringComparison.Ordinal)),
        "the failed write to be reported");

    time.Advance(TimeSpan.FromSeconds(2));
    await Waits.UntilAsync(() => endpoint.Saves.Count == 1, "the export the failed persist must not cancel");
    Assert.Equal("hello!", endpoint.Saves[0].Data["text"]?.GetValue<string>());

    store.FailWrites = null;
    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromMinutes(1),
        () => store.Holds(DocId) && store.FramesOf(DocId).Count == 2,
        "the retried persist");
  }

  /// <summary>
  /// The blob is written beside the lane: a stuck store must not stop sync.
  /// This is the working-set-only path; a journal-backed room awaits its
  /// commit INSIDE the lane, so a stuck journal does hold that document up.
  /// </summary>
  [Fact]
  public async Task ASlowStoreDoesNotStallTheLane()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var writer = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    other.Received.Clear();
    var stuck = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    store.BeforeWrite = () => stuck.Task;

    var receive = membership
        .ReceiveAsync(
            SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(client, "!"))),
            CancellationToken.None)
        .AsTask();

    await receive.WaitAsync(TimeSpan.FromSeconds(5));
    Assert.Single(other.Received);
    Assert.Equal("hello!", await ExportedTextAsync(manager));

    stuck.SetResult();
    store.BeforeWrite = null;
    await Waits.UntilAsync(() => store.Holds(DocId) && store.FramesOf(DocId).Count == 2, "the released write");
  }

  /// <summary>
  /// Every write used to carry the whole log since the last compaction, and
  /// compaction only ran on load or eviction — so a long session wrote the
  /// entire history back on every keystroke. Compacting in place keeps a
  /// write bounded by the doc's own state plus the threshold.
  /// </summary>
  [Fact]
  public async Task NoWriteCarriesMoreFramesThanTheCompactionThreshold()
  {
    endpoint.Holds(DocId, "");
    var manager = CreateManager(new CollabRoomOptions { CompactionFrameThreshold = 4 });
    var membership = await Join(manager, new FakeMember());
    var client = await SyncedClientAsync(manager, "");

    for (var edit = 0; edit < 60; edit++)
    {
      await membership.ReceiveAsync(
          SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(client, "x"))),
          CancellationToken.None);
    }

    await manager.SettleAsync();
    await Waits.UntilAsync(
        () => store.FramesOf(DocId).Count > 0 && YDocs.Replay(store.FramesOf(DocId)) == new string('x', 60),
        $"the last write; store holds {YDocs.Replay(store.FramesOf(DocId))}");

    Assert.True(
        store.MostFramesWritten <= 4,
        $"a write carried {store.MostFramesWritten} frames");
    // The engine does not merge items (Global Constraints), so the compacted
    // state is one struct per inserted character — fatter than the yrs state
    // this budget was first written against. What it guards is that a write
    // is bounded by the DOC, never by the history.
    Assert.True(
        store.LargestWriteBytes < 600,
        $"the largest write was {store.LargestWriteBytes} bytes");
    Assert.True(
        store.WrittenBytes < 60 * 400,
        $"{store.WrittenBytes} bytes written for 60 updates");
  }

  /// <summary>
  /// Once the compacted state itself is over the byte threshold, measuring
  /// the whole log made every following update compact again — a full
  /// StateDiffV1 and a full-blob write per keystroke. Only what accumulated
  /// on top of the compacted frame counts. The first update after a load
  /// still pays one compaction, which is what teaches the room its base.
  /// </summary>
  [Fact]
  public async Task MeasuresTheLogWithoutItsCompactedBaseWhenDecidingToCompact()
  {
    var seed = new string('a', 300);
    store.Seed(DocId, [YDocs.FullState(YDocs.DocWith(seed))], Tags.At(0));
    var manager = CreateManager(new CollabRoomOptions { CompactionByteThreshold = 256 });
    var membership = await Join(manager, new FakeMember());
    var client = await SyncedClientAsync(manager, seed);

    foreach (var piece in new[] { "b", "c", "d" })
    {
      await membership.ReceiveAsync(
          SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(client, piece))),
          CancellationToken.None);
    }

    await manager.SettleAsync();
    await Waits.UntilAsync(
        () => YDocs.Replay(store.FramesOf(DocId)) == seed + "bcd",
        "the working set to catch up");
    Assert.Equal(3, store.FramesOf(DocId).Count);

    var tail = new string('e', 300);
    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(client, tail))),
        CancellationToken.None);

    await Waits.UntilAsync(
        () => store.FramesOf(DocId).Count == 1,
        "the compaction the tail earned");
    Assert.Equal(seed + "bcd" + tail, YDocs.Replay(store.FramesOf(DocId)));
  }

  /// <summary>
  /// An update that arrives before the one it depends on is PARKED, and the
  /// engine writes what is parked into every diff it encodes (Locked
  /// Decisions 4 and 5). So compaction, which replaces the log with the
  /// doc's whole state, no longer loses it: a late joiner hydrated from the
  /// compacted blob converges the moment the dependency arrives.
  /// </summary>
  [Fact]
  public void CompactionKeepsAnUpdateThatIsStillPending()
  {
    var source = YDocs.NewClient();
    var first = YDocs.UpdateAppending(source, "a");
    var second = YDocs.UpdateAppending(source, "b");
    var server = YDocs.NewClient();

    YDocs.Apply(server, second);
    var compacted = YDocs.FullState(server);
    var replica = YDocs.NewClient();
    YDocs.Apply(replica, compacted);
    YDocs.Apply(replica, first);

    Assert.True(server.HasPending);
    Assert.Equal("", YDocs.Text(server));
    Assert.Equal("ab", YDocs.Text(replica));
  }

  /// <summary>
  /// The journal is the record of what happened, so nothing an operation did
  /// may be visible before the append says it is durable — not to another
  /// member, and not as a receipt to the writer.
  /// </summary>
  [Fact]
  public async Task DoesNotAckOrBroadcastBeforeAppendCompletes()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var other = new FakeMember();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    writer.Received.Clear();
    other.Received.Clear();
    var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    operations.BeforeAppend = () =>
    {
      entered.TrySetResult();

      return release.Task;
    };

    var receive = membership
        .ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None)
        .AsTask();
    await entered.Task.WaitAsync(TimeSpan.FromSeconds(10));

    Assert.Empty(other.Received);
    Assert.Empty(writer.Received);
    Assert.Empty(operations.Committed(DocId));
    Assert.Equal(0, store.Writes);

    release.SetResult();
    await receive.WaitAsync(TimeSpan.FromSeconds(10));

    Assert.Contains(other.Received, frame => frame is SyncUpdateFrame);
    Assert.Contains(writer.Received, frame => frame is AcknowledgementFrame);
    Assert.Single(operations.Committed(DocId));

    // A journal room writes no working set at all — before the append or
    // after it. The fenced session is the only writer of document bytes.
    Assert.Equal(0, store.Writes);
  }

  [Fact]
  public async Task AcknowledgesAndBroadcastsToEveryV2MemberIncludingTheSubmitterAfterCommit()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member("user-7");
    var other = V2Member("user-9");
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    writer.Received.Clear();
    other.Received.Clear();

    await membership.ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None);

    Assert.Equal(update, Assert.IsType<SyncUpdateFrame>(Assert.Single(other.Received)).Update);
    Assert.Collection(
        writer.Received,
        frame => Assert.Equal(update, Assert.IsType<SyncUpdateFrame>(frame).Update),
        frame =>
        {
          var ack = Assert.IsType<AcknowledgementFrame>(frame);

          Assert.Equal(membership.Tag.Lineage, ack.Lineage);
          Assert.Equal(OpOne, ack.OperationId);
          Assert.Equal(1UL, ack.ServerSequence);
        });
    var record = Assert.Single(operations.Committed(DocId));
    Assert.Equal(OpOne, record.OperationId);
    Assert.Equal(1UL, record.ServerSequence);
    Assert.Equal("user-7", record.ActorId);
    Assert.Equal(CollabOperationSource.ClientV2, record.Source);
    Assert.Equal(update, record.Update.ToArray());
  }

  [Fact]
  public async Task AppendFailureClosesEveryMemberWithCommitUnavailable()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var other = new FakeMember();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    operations.FailAppends = _ => new IOException("the journal is down");

    await membership.ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None);

    Assert.Equal([CollabCloseReason.CommitUnavailable], writer.Closes);
    Assert.Equal([CollabCloseReason.CommitUnavailable], other.Closes);
  }

  [Fact]
  public async Task AppendFailureClosesAndDiscardsTheRoomWithoutObservation()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var other = new FakeMember();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    writer.Received.Clear();
    other.Received.Clear();
    operations.FailAppends = _ => new IOException("the journal is down");

    await membership.ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None);

    Assert.Empty(other.Received);
    Assert.Empty(writer.Received);
    Assert.Empty(operations.Committed(DocId));
    Assert.Equal(0, manager.LiveRoomCount);

    // The fence goes with the room, or the document stays locked to a process
    // that is no longer serving it.
    var reopened = await operations.OpenAsync(DocId, CancellationToken.None);
    Assert.Equal(CollabDocumentOpenOutcome.Opened, reopened.Outcome);
    await reopened.Session!.DisposeAsync();
  }

  /// <summary>
  /// An append that commits and then fails to say so is the case the whole
  /// idempotency key exists for: the room discards itself having observed
  /// nothing, and the client's retry of the same id reads back as a duplicate.
  /// </summary>
  [Fact]
  public async Task UnknownCommitOutcomeClosesAndRetryResolvesById()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var other = new FakeMember();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    writer.Received.Clear();
    other.Received.Clear();
    operations.CommitBeforeFailing = true;
    operations.FailAppends = _ => new IOException("the journal could not answer");

    await membership.ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None);

    Assert.Equal([CollabCloseReason.CommitUnavailable], writer.Closes);
    Assert.Empty(other.Received);
    Assert.Empty(writer.Received);
    Assert.Single(operations.Committed(DocId));

    operations.FailAppends = null;
    operations.CommitBeforeFailing = false;
    time.Advance(TimeSpan.FromSeconds(2));
    var retryMember = V2Member();
    var retry = await Join(manager, retryMember);
    retryMember.Received.Clear();

    await retry.ReceiveAsync(Operation(retry, OpOne, update), CancellationToken.None);

    var ack = Assert.IsType<AcknowledgementFrame>(Assert.Single(retryMember.Received));
    Assert.Equal(OpOne, ack.OperationId);
    Assert.Equal(1UL, ack.ServerSequence);
    Assert.Single(operations.Committed(DocId));
    Assert.Equal("hello!", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// A store that keeps failing would otherwise reload baseline and tail on
  /// every reconnect of every member, so the document pays for the outage.
  /// </summary>
  [Fact]
  public async Task RepeatedAppendFailureDoesNotReloadTheDocumentPerRetry()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    operations.FailAppends = _ => new IOException("the journal is down");

    await membership.ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None);
    var opensAfterFailure = operations.Opens;

    for (var attempt = 0; attempt < 4; attempt++)
    {
      var refused = await manager.JoinAsync(DocId, V2Member(), CancellationToken.None);

      Assert.Equal(CollabJoinStatus.Unavailable, refused.Status);
    }

    Assert.Equal(opensAfterFailure, operations.Opens);
    Assert.Equal(1, endpoint.Loads);

    // One join gets through when the cooldown expires, and failing again
    // doubles the wait rather than restarting it.
    time.Advance(TimeSpan.FromSeconds(2));
    var second = await manager.JoinAsync(DocId, V2Member(), CancellationToken.None);
    Assert.Equal(CollabJoinStatus.Joined, second.Status);

    // The sync exchange first, or the operation is refused as not-synced and
    // the append that has to fail again never runs.
    await second.Membership!.ReceiveAsync(
        SyncWire.Encode(new SyncStep1Frame(YDocs.StateVector(YDocs.NewClient()))),
        CancellationToken.None);
    await second.Membership.ReceiveAsync(
        Operation(second.Membership, OpTwo, update),
        CancellationToken.None);

    time.Advance(TimeSpan.FromSeconds(2));
    Assert.Equal(
        CollabJoinStatus.Unavailable,
        (await manager.JoinAsync(DocId, V2Member(), CancellationToken.None)).Status);

    time.Advance(TimeSpan.FromSeconds(2));
    Assert.Equal(
        CollabJoinStatus.Joined,
        (await manager.JoinAsync(DocId, V2Member(), CancellationToken.None)).Status);

    // One consumer GET per room that actually loaded, and none at all for a
    // join the cooldown refused.
    Assert.Equal(operations.Opens, endpoint.Loads);
  }

  /// <summary>
  /// A store that never answers leaves the outcome unknown, which is the
  /// commit-unavailable case — not a refusal of the operation.
  /// </summary>
  [Fact]
  public async Task AnAppendPastTheStoreTimeoutIsCommitUnavailable()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager(
        new CollabRoomOptions { CommitTimeout = TimeSpan.FromSeconds(5) });
    var writer = V2Member();
    var other = new FakeMember();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    writer.Received.Clear();
    other.Received.Clear();
    var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var never = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    operations.BeforeAppend = () =>
    {
      entered.TrySetResult();

      return never.Task;
    };

    var receive = membership
        .ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None)
        .AsTask();
    await entered.Task.WaitAsync(TimeSpan.FromSeconds(10));
    time.Advance(TimeSpan.FromSeconds(5));

    // Bounded so a commit that never gives up fails this test instead of
    // hanging the run.
    await receive.WaitAsync(TimeSpan.FromSeconds(10));

    Assert.Equal([CollabCloseReason.CommitUnavailable], writer.Closes);
    Assert.Equal([CollabCloseReason.CommitUnavailable], other.Closes);
    Assert.Empty(other.Received);
    Assert.Empty(writer.Received);
    Assert.Equal(0, manager.LiveRoomCount);
  }

  /// <summary>
  /// One process per document: a second one refuses the join instead of
  /// waiting for the fence or forcing it.
  /// </summary>
  [Fact]
  public async Task OpenElsewhereRefusesTheJoinAsUnavailable()
  {
    endpoint.Holds(DocId, "hello");
    var held = await operations.OpenAsync(DocId, CancellationToken.None);
    Assert.Equal(CollabDocumentOpenOutcome.Opened, held.Outcome);
    var manager = CreateJournalManager();

    var refused = await manager.JoinAsync(DocId, V2Member(), CancellationToken.None);

    Assert.Equal(CollabJoinStatus.Unavailable, refused.Status);
    Assert.Null(refused.Membership);
    // Nothing was seeded behind the holder's back.
    Assert.Equal(0, endpoint.Loads);
    Assert.Equal(0, manager.LiveRoomCount);

    await held.Session!.DisposeAsync();

    Assert.Equal(
        CollabJoinStatus.Joined,
        (await manager.JoinAsync(DocId, V2Member(), CancellationToken.None)).Status);
  }

  /// <summary>
  /// The client re-sends an operation whose acknowledgement it never saw. The
  /// commit already happened, so it is answered from the journal — and the
  /// other members must not see the update a second time.
  /// </summary>
  [Fact]
  public async Task LostAckRetryReturnsTheSameCommitWithoutRebroadcast()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var other = new FakeMember();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    await membership.ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None);
    writer.Received.Clear();
    other.Received.Clear();

    await membership.ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None);

    var ack = Assert.IsType<AcknowledgementFrame>(Assert.Single(writer.Received));
    Assert.Equal(OpOne, ack.OperationId);
    Assert.Equal(1UL, ack.ServerSequence);
    Assert.Empty(other.Received);
    Assert.Single(operations.Committed(DocId));
  }

  /// <summary>
  /// The lookup runs BEFORE the provisional apply for exactly this input.
  /// Discovering the conflict from the append instead would leave the document
  /// holding bytes that will never be journalled, whose only cure is closing
  /// the room — so any writer could kill the room for everyone by re-sending
  /// one id with different bytes.
  /// </summary>
  [Fact]
  public async Task SameIdDifferentBytesRejectsWithoutApply()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var other = new FakeMember();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    var different = YDocs.UpdateAppending(client, "?");
    writer.Received.Clear();
    other.Received.Clear();

    await membership.ReceiveAsync(Operation(membership, OpOne, different), CancellationToken.None);

    var rejection = Assert.IsType<RejectionFrame>(Assert.Single(writer.Received));
    Assert.Equal(OpOne, rejection.OperationId);
    Assert.Equal("operation-id-conflict", rejection.Code);
    Assert.Empty(other.Received);
    Assert.Empty(writer.Closes);
    Assert.Empty(other.Closes);
    Assert.Equal(1, manager.LiveRoomCount);
    Assert.Single(operations.Committed(DocId));
    Assert.Equal("hello!", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// A reload's residual round sends the whole delete set again under a new
  /// id. The room already holds it, so nothing is journalled or relayed, and
  /// the ack names the head so the client stops retrying.
  /// </summary>
  [Fact]
  public async Task AV2OperationThatChangesNothingIsAckedAtTheHeadAndNotJournalled()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var other = new FakeMember();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var delete = YDocs.UpdateDeleting(client, 0, 1);
    await membership.ReceiveAsync(Operation(membership, OpOne, delete), CancellationToken.None);
    writer.Received.Clear();
    other.Received.Clear();

    await membership.ReceiveAsync(Operation(membership, OpTwo, delete), CancellationToken.None);

    var ack = Assert.IsType<AcknowledgementFrame>(Assert.Single(writer.Received));
    Assert.Equal(OpTwo, ack.OperationId);
    Assert.Equal(1UL, ack.ServerSequence);
    Assert.Empty(other.Received);
    Assert.Single(operations.Committed(DocId));

    writer.Received.Clear();
    await membership.ReceiveAsync(
        Operation(membership, OpThree, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);

    Assert.Equal(2UL, writer.Received.OfType<AcknowledgementFrame>().Single().ServerSequence);
    Assert.Equal(2, operations.Committed(DocId).Count);
    Assert.Equal("ello!", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// An ack must name a committed sequence, and none exists yet, so a no-op
  /// as the first operation is still journalled.
  /// </summary>
  [Fact]
  public async Task AV2NoOpBeforeAnyCommitIsStillJournalled()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    var nothing = client.EncodeStateAsUpdate(client.EncodeStateVector());
    writer.Received.Clear();

    await membership.ReceiveAsync(Operation(membership, OpOne, nothing), CancellationToken.None);

    var ack = Assert.IsType<AcknowledgementFrame>(Assert.Single(writer.Received.OfType<AcknowledgementFrame>()));
    Assert.Equal(1UL, ack.ServerSequence);
    Assert.Single(operations.Committed(DocId));
  }

  /// <summary>
  /// The append is awaited inside the room lane, so a slow commit holds the
  /// next one up rather than letting it overtake: what every member sees is
  /// the order the journal recorded.
  /// </summary>
  [Fact]
  public async Task CommittedOperationsBroadcastInServerSequenceOrder()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var first = V2Member();
    var second = V2Member();
    var observer = new FakeMember(canWrite: false);
    var firstMembership = await Join(manager, first);
    var secondMembership = await Join(manager, second);
    await Join(manager, observer);
    var client = await SyncedClientAsync(manager, "hello");
    var firstUpdate = YDocs.UpdateAppending(client, "a");
    var secondUpdate = YDocs.UpdateAppending(client, "b");
    observer.Received.Clear();
    var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    operations.BeforeAppend = () =>
    {
      entered.TrySetResult();

      return release.Task;
    };

    var slow = firstMembership
        .ReceiveAsync(Operation(firstMembership, OpOne, firstUpdate), CancellationToken.None)
        .AsTask();
    await entered.Task.WaitAsync(TimeSpan.FromSeconds(10));
    operations.BeforeAppend = null;
    var overtaking = secondMembership
        .ReceiveAsync(Operation(secondMembership, OpTwo, secondUpdate), CancellationToken.None)
        .AsTask();
    release.SetResult();
    await slow.WaitAsync(TimeSpan.FromSeconds(10));
    await overtaking.WaitAsync(TimeSpan.FromSeconds(10));

    string[] submitted = [Convert.ToHexString(firstUpdate), Convert.ToHexString(secondUpdate)];
    Assert.Equal(
        submitted,
        operations.Committed(DocId)
            .Select(record => Convert.ToHexString(record.Update.Span))
            .ToArray());
    Assert.Equal(
        submitted,
        observer.Received
            .OfType<SyncUpdateFrame>()
            .Select(frame => Convert.ToHexString(frame.Update))
            .ToArray());
  }

  /// <summary>
  /// A room that reloads must rebuild from committed data alone: the
  /// checkpoint covers everything through its sequence, the tail carries what
  /// came after it, and no operation falls between the two.
  /// </summary>
  [Fact]
  public async Task ReloadReplaysEveryAcknowledgedOperationAfterTheCheckpoint()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    await membership.ReceiveAsync(
        Operation(membership, OpTwo, YDocs.UpdateAppending(client, "?")),
        CancellationToken.None);
    await membership.LeaveAsync();

    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the room to be evicted");

    // Through sequence 1, so operation one is only reachable via the
    // checkpoint: the open no longer returns it in the tail.
    await using (var session = (await operations.OpenAsync(DocId, CancellationToken.None)).Session!)
    {
      var replica = YDocs.NewClient();

      foreach (var frame in session.OpenResult.Baseline)
      {
        YDocs.Apply(replica, frame.ToArray());
      }

      YDocs.Apply(replica, session.OpenResult.Tail[0].Update.ToArray());
      await session.WriteCheckpointAsync(
          new CollabOperationCheckpoint(1, YDocs.FullState(replica)),
          CancellationToken.None);
    }

    Assert.Equal("hello!?", await ExportedTextAsync(manager));

    // The seed's GET and the reload's version GET. The CONTENT came from the
    // journal, which is what the text above says: the endpoint holds "hello".
    Assert.Equal(2, endpoint.Loads);
  }

  [Fact]
  public async Task UnjournalledProvisionalStateNeverExportsOrCheckpoints()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    operations.FailAppends = _ => new IOException("the journal is down");

    await membership.ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None);
    time.Advance(TimeSpan.FromSeconds(30));
    await manager.SettleAsync();

    Assert.Empty(endpoint.Saves);
    Assert.Empty(operations.Committed(DocId));
    Assert.Null(operations.Checkpoint(DocId));

    operations.FailAppends = null;
    time.Advance(TimeSpan.FromSeconds(2));
    Assert.Equal("hello", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// S3 exposes a working set and no journal, so that room keeps relaying and
  /// scheduling the blob write exactly as it did — and has no commit primitive
  /// to run: an operation frame is dropped rather than applied.
  /// </summary>
  [Fact]
  public async Task WorkingSetOnlyRoomKeepsTheLegacyRelayPath()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var writer = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var framesBefore = store.FramesOf(DocId).Count;
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    writer.Received.Clear();
    other.Received.Clear();

    await membership.ReceiveAsync(SyncWire.Encode(new SyncUpdateFrame(update)), CancellationToken.None);

    Assert.Empty(writer.Received);
    Assert.Equal(update, Assert.IsType<SyncUpdateFrame>(Assert.Single(other.Received)).Update);
    await Waits.UntilAsync(
        () => store.FramesOf(DocId).Count == framesBefore + 1,
        "the working set to catch up");

    // From a member that DID negotiate v2, so the protocol gate lets the frame
    // through and the room's "no journal" guard is what stops it. A v1 sender
    // would be refused a frame earlier and prove nothing about this room.
    var negotiated = V2Member();
    var negotiatedMembership = await Join(manager, negotiated);

    // The join itself broadcasts a queryAwareness to the others.
    negotiated.Received.Clear();
    writer.Received.Clear();
    other.Received.Clear();

    await negotiatedMembership.ReceiveAsync(
        Operation(negotiatedMembership, OpOne, YDocs.UpdateAppending(client, "?")),
        CancellationToken.None);

    Assert.Empty(negotiated.Received);
    Assert.Empty(writer.Received);
    Assert.Empty(other.Received);
    Assert.Empty(operations.Committed(DocId));
    Assert.Equal("hello!", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// The lookup runs in the lane the append is bounded in, so it is bounded
  /// the same way: a store that hangs there would wedge the document with no
  /// timeout, no close and no cooldown, and take the drain down with it.
  /// </summary>
  [Fact]
  public async Task ALookupPastTheStoreTimeoutIsCommitUnavailable()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager(
        new CollabRoomOptions { CommitTimeout = TimeSpan.FromSeconds(5) });
    var writer = V2Member();
    var other = new FakeMember();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    writer.Received.Clear();
    other.Received.Clear();
    var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var never = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    operations.BeforeLookup = () =>
    {
      entered.TrySetResult();

      return never.Task;
    };

    var receive = membership
        .ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None)
        .AsTask();
    await entered.Task.WaitAsync(TimeSpan.FromSeconds(10));
    time.Advance(TimeSpan.FromSeconds(5));
    await receive.WaitAsync(TimeSpan.FromSeconds(10));

    Assert.Equal([CollabCloseReason.CommitUnavailable], writer.Closes);
    Assert.Empty(other.Received);
    Assert.Empty(operations.Committed(DocId));
    Assert.Equal(0, manager.LiveRoomCount);
  }

  [Fact]
  public async Task ResettingAnOperationStoreRoomResetsTheJournalAndClosesMembers()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);

    var reset = await manager.ResetAsync(DocId, CancellationToken.None);

    Assert.Equal(membership.Tag.Format, reset.Format);
    Assert.Equal(membership.Tag.Epoch + 1, reset.Epoch);
    Assert.NotEqual(membership.Tag.Lineage, reset.Lineage);
    Assert.Equal([CollabCloseReason.Reset], writer.Closes);
    Assert.Equal(0, store.Resets);
    var head = Assert.IsType<CollabDocumentHead>(operations.Head(DocId));
    Assert.Equal(reset.Format, head.Format);
    Assert.Equal(reset.Epoch, head.Epoch);
    Assert.Equal(reset.Lineage, head.Lineage);
  }

  [Fact]
  public async Task AQueuedOldLineageReceiveCannotAppendAfterJournalReset()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();

    // v1, deliberately: a v2 member's raw SyncUpdate is a policy violation the
    // room drops on its own, so this test would pass without the reset having
    // fenced anything.
    var writer = new FakeMember();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    var oldUpdate = YDocs.UpdateAppending(client, "late");
    var releaseLoad = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    endpoint.LoadGate = releaseLoad;
    writer.Received.Clear();
    var reset = manager.ResetAsync(DocId, CancellationToken.None).AsTask();
    await Waits.UntilAsync(() => endpoint.Loads == 2, "the reset endpoint load");
    var append = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    operations.BeforeAppend = () =>
    {
      append.TrySetResult();

      return Task.CompletedTask;
    };

    // Deterministic, not a race: the reset holds the room's lane at the gated
    // endpoint load, and ReceiveAsync registers on that lane synchronously —
    // so this write is queued BEHIND the reset before it is released.
    var queued = membership
        .ReceiveAsync(SyncWire.Encode(new SyncUpdateFrame(oldUpdate)), CancellationToken.None)
        .AsTask();
    Assert.False(queued.IsCompleted);

    releaseLoad.SetResult();
    var resetTag = await reset;
    endpoint.LoadGate = null;
    await queued.WaitAsync(TimeSpan.FromSeconds(10));

    Assert.Equal(membership.Tag.Epoch + 1, resetTag.Epoch);
    Assert.NotEqual(membership.Tag.Lineage, resetTag.Lineage);
    Assert.Equal([CollabCloseReason.Reset], writer.Closes);
    Assert.Empty(writer.Received);
    Assert.False(append.Task.IsCompleted);
    Assert.Empty(operations.Committed(DocId));
    Assert.Equal(0, manager.LiveRoomCount);
  }

  [Fact]
  public async Task ResettingANewOperationStoreRoomOpensTheJournalBeforeTheWorkingSet()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();

    var reset = await manager.ResetAsync(DocId, CancellationToken.None);

    // One read, after the open: the reset looks for a working copy to adopt
    // (there is none here), so the journal's tombstone always wins first.
    Assert.Equal(1, operations.Opens);
    Assert.Equal(1, endpoint.Loads);
    Assert.Equal(1, store.Reads);
    Assert.Equal(1, reset.Epoch);
    Assert.Equal(0, manager.LiveRoomCount);
  }

  [Fact]
  public async Task AJournalRoomResetDoesNotWriteTheWorkingSet()
  {
    endpoint.Holds(DocId, "hello");
    using var room = new CollabRoom(
        DocId,
        store,
        endpoint,
        converter,
        new CollabRoomOptions(),
        time,
        log.Add,
        operations);

    var result = await room.ResetAsync(CancellationToken.None);

    var reset = Assert.IsType<CollabResetResult>(result);
    Assert.Equal(CollabResetStatus.Reset, reset.Status);
    Assert.Equal(0, store.Resets);
    Assert.Equal(0, store.Writes);
    Assert.Equal(reset.Tag?.Lineage, operations.Head(DocId)?.Lineage);
  }

  /// <summary>
  /// DisposeAsync carries no token, so nothing ends the wait if a store hangs
  /// there — and it runs on the failure path with the lane held, which the
  /// drain waits on with no token of its own. The bound abandons the session
  /// instead: the fence stays held until its liveness signal lapses, so the
  /// document is briefly unavailable rather than permanently wedged.
  /// </summary>
  [Fact]
  public async Task ASessionThatHangsInDisposeDoesNotWedgeTheRoom()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager(
        new CollabRoomOptions { CommitTimeout = TimeSpan.FromSeconds(5) });
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var never = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    operations.BeforeDispose = () =>
    {
      entered.TrySetResult();

      return never.Task;
    };
    operations.FailAppends = _ => new IOException("the journal is down");

    var receive = membership
        .ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None)
        .AsTask();
    await entered.Task.WaitAsync(TimeSpan.FromSeconds(10));
    time.Advance(TimeSpan.FromSeconds(5));
    await receive.WaitAsync(TimeSpan.FromSeconds(10));

    Assert.Equal([CollabCloseReason.CommitUnavailable], writer.Closes);
    Assert.Equal(0, manager.LiveRoomCount);

    // The trade the bound makes, stated as an assertion: the abandoned session
    // still holds the fence.
    var reopened = await operations.OpenAsync(DocId, CancellationToken.None);
    Assert.Equal(CollabDocumentOpenOutcome.DocumentOpenElsewhere, reopened.Outcome);
  }

  /// <summary>
  /// Frame 102 is a v2 frame. A member that negotiated v1 gets no answer to
  /// one — an acknowledgement or a rejection is a frame its client cannot
  /// parse, and a stock provider ends the session on those.
  /// </summary>
  [Fact]
  public async Task AnOperationFrameFromAV1MemberIsDroppedWithoutJournalling()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var stock = new FakeMember();
    var other = V2Member();
    var membership = await Join(manager, stock);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    stock.Received.Clear();
    other.Received.Clear();

    await membership.ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None);

    Assert.Empty(stock.Received);
    Assert.Empty(other.Received);
    Assert.Empty(stock.Closes);
    Assert.Empty(operations.Committed(DocId));
    Assert.Equal("hello", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// Protocol §7: a raw SyncStep2/Update from a v2 member carries no operation
  /// id, so it can be answered with neither an acknowledgement nor a
  /// rejection. It is dropped and the member is closed.
  /// </summary>
  [Theory]
  [InlineData(false)]
  [InlineData(true)]
  public async Task ARawWriteFromAV2MemberIsDroppedAndTheMemberIsClosed(bool asSyncStep2)
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var other = V2Member();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    writer.Received.Clear();
    other.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(asSyncStep2
          ? new SyncStep2Frame(update)
          : new SyncUpdateFrame(update)),
        CancellationToken.None);

    // The relay is what a leak looks like from outside: the submitter is
    // excluded from a v1 broadcast, so only a peer can see the bytes escape.
    Assert.Empty(other.Received);
    Assert.Empty(writer.Received);
    Assert.Equal([CollabCloseReason.RawWriteOnV2], writer.Closes);
    Assert.Empty(operations.Committed(DocId));
    Assert.Equal("hello", await ExportedTextAsync(manager));

    // Clears the queryAwareness the export probe's join broadcast, so what is
    // asserted below is the expelled member's frame and nothing else.
    other.Received.Clear();

    // Closing the socket is not enough: a member left in the room would keep
    // receiving the broadcast and would still have its next frame processed.
    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessClaiming(1))),
        CancellationToken.None);

    Assert.Empty(other.Received);
    Assert.Equal([CollabCloseReason.RawWriteOnV2], writer.Closes);
  }

  /// <summary>
  /// The gate is the negotiated protocol, not the frame shape: v1 and stock
  /// y-websocket members keep writing through SyncStep2 and SyncUpdate.
  /// </summary>
  [Fact]
  public async Task ARawWriteFromAV1MemberIsStillAppliedOnTheSameRoom()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var stock = new FakeMember();
    var membership = await Join(manager, stock);
    var client = await SyncedClientAsync(manager, "hello");

    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(client, "!"))),
        CancellationToken.None);

    Assert.Empty(stock.Closes);
    Assert.Single(operations.Committed(DocId));
    Assert.Equal("hello!", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// Sync readiness is per membership: until the room has queued ITS SyncStep2
  /// the member may hold a state the server never sent it, so the operation is
  /// refused transiently and the connection stays open for the retry.
  /// </summary>
  [Fact]
  public async Task AnOperationBeforeTheRoomAnsweredSyncStep1IsRejectedAsNotSynced()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer, synced: false);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    writer.Received.Clear();

    await membership.ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None);

    var rejection = Assert.IsType<RejectionFrame>(Assert.Single(writer.Received));
    Assert.Equal("not-synced", rejection.Code);
    Assert.Equal(OpOne, rejection.OperationId);
    Assert.Empty(operations.Committed(DocId));
    Assert.Empty(writer.Closes);

    // Transient: the same id is accepted once the handshake completes.
    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncStep1Frame(YDocs.StateVector(YDocs.NewClient()))),
        CancellationToken.None);
    writer.Received.Clear();

    await membership.ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None);

    Assert.Contains(writer.Received, frame => frame is AcknowledgementFrame);
    Assert.Single(operations.Committed(DocId));
  }

  /// <summary>
  /// A SyncStep1 the room could not answer left the member holding a state
  /// this room never sent, so it is not synced — the flag belongs after the
  /// SyncStep2 send, not at the top of the answer.
  /// </summary>
  [Fact]
  public async Task ASyncStep1TheRoomCouldNotAnswerDoesNotMakeTheMemberSynced()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer, synced: false);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");

    // Not a state vector yjs can read: the answer throws and is dropped.
    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncStep1Frame([0xff, 0xff, 0xff])),
        CancellationToken.None);
    writer.Received.Clear();

    await membership.ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None);

    var rejection = Assert.IsType<RejectionFrame>(Assert.Single(writer.Received));
    Assert.Equal("not-synced", rejection.Code);
    Assert.Empty(operations.Committed(DocId));
  }

  /// <summary>Presence is not a write, so it crosses the room before the sync exchange too.</summary>
  [Fact]
  public async Task AwarenessBeforeTheSyncExchangeIsStillRelayed()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var other = V2Member();
    var membership = await Join(manager, writer, synced: false);
    await Join(manager, other, synced: false);
    other.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessClaiming(1))),
        CancellationToken.None);

    Assert.Equal(
        AwarenessClaiming(1),
        Assert.IsType<AwarenessFrame>(Assert.Single(other.Received)).Update);
    Assert.Empty(writer.Closes);
  }

  /// <summary>
  /// The other half of "before and after": readiness gates operations, never
  /// presence. A member that has finished the exchange still relays awareness.
  /// </summary>
  [Fact]
  public async Task AwarenessAfterTheSyncExchangeIsStillRelayed()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var other = V2Member();
    var membership = await Join(manager, writer);
    await Join(manager, other);
    other.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessClaiming(1))),
        CancellationToken.None);

    Assert.Equal(
        AwarenessClaiming(1),
        Assert.IsType<AwarenessFrame>(Assert.Single(other.Received)).Update);
    Assert.Empty(writer.Closes);
  }

  /// <summary>
  /// A v1 write is journalled like every other, so nothing it did may be
  /// visible before the append returns. What it does NOT earn is a receipt:
  /// 103 is a v2 frame, and the submitter is not in the broadcast either.
  /// </summary>
  [Fact]
  public async Task V1UpdateIsJournalledBeforeBroadcastWithAServerGeneratedId()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var stock = new FakeMember(actorId: "user-3");
    var other = new FakeMember();
    var membership = await Join(manager, stock);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    stock.Received.Clear();
    other.Received.Clear();
    var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    operations.BeforeAppend = () =>
    {
      entered.TrySetResult();

      return release.Task;
    };

    var receive = membership
        .ReceiveAsync(SyncWire.Encode(new SyncUpdateFrame(update)), CancellationToken.None)
        .AsTask();
    await entered.Task.WaitAsync(TimeSpan.FromSeconds(10));

    Assert.Empty(other.Received);
    Assert.Empty(stock.Received);
    Assert.Empty(operations.Committed(DocId));
    Assert.Equal(0, store.Writes);

    release.SetResult();
    await receive.WaitAsync(TimeSpan.FromSeconds(10));

    Assert.Equal(update, Assert.IsType<SyncUpdateFrame>(Assert.Single(other.Received)).Update);
    Assert.Empty(stock.Received);
    var record = Assert.Single(operations.Committed(DocId));

    // ClientV2 is the enum's zero value, so a source nobody set reads as v2.
    Assert.Equal(CollabOperationSource.ClientV1, record.Source);
    Assert.Equal("user-3", record.ActorId);
    Assert.Equal(update, record.Update.ToArray());
    Assert.Equal(1UL, record.ServerSequence);
    Assert.Matches("^[0-9a-f]{32}$", record.OperationId);
    Assert.Equal(0, store.Writes);
  }

  /// <summary>
  /// The same bytes twice, as a SyncUpdate and then a SyncStep2. The document
  /// converges, the sender is answered on NEITHER send — that is what
  /// "journalled, no receipt" means on the wire — and the journal takes one
  /// row, because the engine integrates nothing the second time and says so.
  /// </summary>
  [Fact]
  public async Task V1DuplicateStateConvergesButHasNoClientReceipt()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var stock = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, stock);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    stock.Received.Clear();
    other.Received.Clear();

    await membership.ReceiveAsync(SyncWire.Encode(new SyncUpdateFrame(update)), CancellationToken.None);
    await membership.ReceiveAsync(SyncWire.Encode(new SyncStep2Frame(update)), CancellationToken.None);

    Assert.Empty(stock.Received);

    var record = Assert.Single(operations.Committed(DocId));

    Assert.Equal(update, record.Update.ToArray());
    Assert.Equal(update, Assert.IsType<SyncUpdateFrame>(Assert.Single(other.Received)).Update);
    Assert.Equal("hello!", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// What an already-synced client actually answers SyncStep1 with, on a
  /// document that has been edited the way documents are.
  ///
  /// On a pristine document that answer is two bytes of nothing, which is the
  /// shape the requirement was written around. It stops being two bytes the
  /// moment anything is deleted: yjs writes the delete set WHOLE, never
  /// diffed against the target (<c>writeDeleteSet(createDeleteSetFromStructStore)</c>,
  /// mirrored by this engine's <c>EncodeStateAsUpdate</c>), so the answer
  /// carries the document's entire deletion history and grows with it. A skip
  /// keyed on the bytes therefore journals one no-op per idle reconnect on
  /// every document that has ever seen a backspace — which is every real one.
  /// </summary>
  [Fact]
  public async Task AnIdleV1ResyncIsNotJournalledEvenWithDeletionHistory()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var stock = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, stock);
    await Join(manager, other);
    var pristine = await SyncedClientAsync(manager, "hello");
    var twoBytes = pristine.EncodeStateAsUpdate(await ServerStateVectorAsync(manager, pristine));
    Assert.Equal(new byte[] { 0, 0 }, twoBytes);
    stock.Received.Clear();
    other.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncStep2Frame(twoBytes)),
        CancellationToken.None);

    Assert.Empty(operations.Committed(DocId));
    Assert.Empty(other.Received);

    // Now give the document deletion history and re-sync from scratch.
    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateDeleting(pristine, 4, 1))),
        CancellationToken.None);
    var synced = await SyncedClientAsync(manager, "hell");
    var answer = synced.EncodeStateAsUpdate(await ServerStateVectorAsync(manager, synced));

    // The whole point: an in-sync answer is NOT the two-byte shape here.
    Assert.True(answer.Length > 2, $"expected a carried delete set, got {answer.Length} bytes");

    time.Advance(TimeSpan.FromSeconds(30));
    await manager.SettleAsync();

    var committed = operations.Committed(DocId).Count;
    var writes = store.Writes;
    stock.Received.Clear();
    other.Received.Clear();

    // Three idle reconnects, the way a flaky connection produces them.
    for (var reconnect = 0; reconnect < 3; reconnect++)
    {
      await membership.ReceiveAsync(
          SyncWire.Encode(new SyncStep2Frame(answer)),
          CancellationToken.None);
    }

    Assert.Equal(committed, operations.Committed(DocId).Count);
    Assert.Empty(stock.Received);
    Assert.Empty(other.Received);
    Assert.Equal("hell", await ExportedTextAsync(manager));

    // No working-set write, and no PUT to the consumer's own document
    // endpoint — a journal-backed room owes one only to a checkpoint or to
    // eviction, so an idle reconnect buys nothing there either.
    time.Advance(TimeSpan.FromSeconds(30));
    await manager.SettleAsync();
    Assert.Equal(writes, store.Writes);
    Assert.Empty(endpoint.Saves);
  }

  /// <summary>
  /// Ten bytes prove the union in <c>ParkedCoverage</c> is load-bearing, and
  /// load-bearing in the UNSAFE direction.
  ///
  /// <see cref="DeleteSet.Read"/> appends when a client is listed twice — its
  /// own comment says so — and a parked delete set is stored exactly as it
  /// arrived (<c>PendingDs = unappliedNow</c>), with no merge. So one update
  /// can park [1,5) and [2,6) for the same client: raw lengths 8, covering 5
  /// clocks. A later [1,9) covers 8 clocks for the same raw 8. Summing
  /// lengths instead of unioning them therefore reads the second update as
  /// "nothing new" — and it is applied to the live document, journalled
  /// nowhere and relayed to nobody.
  /// </summary>
  [Fact]
  public async Task ADeletionThatOnlyWidensParkedRangesIsStillJournalled()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var stock = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, stock);
    await Join(manager, other);

    // No struct groups; a delete set naming client 7 twice, which appends.
    byte[] overlapping = [0x00, 0x02, 0x07, 0x01, 0x01, 0x04, 0x07, 0x01, 0x02, 0x04];

    // One range over the union of those two: the same raw total, more clocks.
    byte[] widening = [0x00, 0x01, 0x07, 0x01, 0x01, 0x08];
    stock.Received.Clear();
    other.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(overlapping)),
        CancellationToken.None);
    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(widening)),
        CancellationToken.None);

    Assert.Equal(2, operations.Committed(DocId).Count);
    Assert.Equal(
        widening,
        Assert.IsType<SyncUpdateFrame>(Assert.Single(
            other.Received,
            frame => frame is SyncUpdateFrame update && update.Update.Length == widening.Length))
            .Update);
    Assert.Empty(stock.Received);
    Assert.Empty(stock.Closes);
  }

  /// <summary>
  /// A parked delete set is not a corner case, and while one exists EVERY
  /// apply rebuilds it: <c>DeleteSet.Apply</c> opens with
  /// <c>new DeleteSet()</c> and always allocates, and
  /// <c>MergeDeleteSets(null, X)</c> hands that fresh object straight back.
  /// So an update that decodes to zero structs and zero delete-set clients —
  /// the literal two-byte idle resync — still replaces
  /// <c>Store.PendingDs</c> with a different object.
  ///
  /// Any parked-state signal that reads identity, or counts objects, calls
  /// that a change and journals one no-op per reconnect. The signal has to
  /// measure how much is parked, not whether the parked set was touched.
  /// </summary>
  [Fact]
  public async Task AnIdleV1ResyncIsNotJournalledWhileADeleteIsParked()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var stock = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, stock);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var twoBytes = client.EncodeStateAsUpdate(await ServerStateVectorAsync(manager, client));
    Assert.Equal(new byte[] { 0, 0 }, twoBytes);

    // A deletion of text the server never received, so it cannot be applied
    // and parks. Store.PendingDs is non-null from here on.
    var stray = YDocs.NewClient();
    YDocs.UpdateAppending(stray, "zz");
    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateDeleting(stray, 0, 2))),
        CancellationToken.None);

    time.Advance(TimeSpan.FromSeconds(30));
    await manager.SettleAsync();

    var committed = operations.Committed(DocId).Count;
    var writes = store.Writes;
    stock.Received.Clear();
    other.Received.Clear();

    for (var reconnect = 0; reconnect < 3; reconnect++)
    {
      await membership.ReceiveAsync(
          SyncWire.Encode(new SyncStep2Frame(twoBytes)),
          CancellationToken.None);
    }

    Assert.Equal(committed, operations.Committed(DocId).Count);
    Assert.Empty(stock.Received);
    Assert.Empty(other.Received);
    Assert.Equal("hello", await ExportedTextAsync(manager));

    time.Advance(TimeSpan.FromSeconds(30));
    await manager.SettleAsync();
    Assert.Equal(writes, store.Writes);
    Assert.Empty(endpoint.Saves);
  }

  /// <summary>
  /// The other fundamental edit shape, and the one no test in this file could
  /// produce until now. A Yjs deletion creates NO structs: it marks existing
  /// items deleted and names them in the delete set, so the room's state
  /// vector is byte-identical across it. A skip keyed on the state vector
  /// therefore swallows every backspace a v1 client sends — unrelayed, so the
  /// other tabs keep showing the deleted text, and unjournalled, so the next
  /// load resurrects it and the export PUTs the resurrection back to the
  /// consumer's own endpoint.
  /// </summary>
  [Fact]
  public async Task AV1DeletionIsJournalledAndRelayed()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var stock = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, stock);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var deletion = YDocs.UpdateDeleting(client, 4, 1);
    var stateVectorBefore = await ServerStateVectorAsync(manager, client);
    stock.Received.Clear();
    other.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(deletion)),
        CancellationToken.None);

    var record = Assert.Single(operations.Committed(DocId));
    Assert.Equal(deletion, record.Update.ToArray());
    Assert.Equal(CollabOperationSource.ClientV1, record.Source);
    Assert.Equal(deletion, Assert.IsType<SyncUpdateFrame>(Assert.Single(other.Received)).Update);
    Assert.Empty(stock.Received);

    // Documentation, NOT a guard: this holds whether the room journals the
    // deletion or drops it, and the journal assertion above fails first
    // either way. It is here so the next person who reaches for a
    // state-vector test reads the reason it cannot work.
    Assert.Equal(stateVectorBefore, await ServerStateVectorAsync(manager, client));
    Assert.Equal("hell", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// An update that arrives before the one it depends on parks in the engine
  /// without moving the state vector (see
  /// <see cref="CompactionKeepsAnUpdateThatIsStillPending"/>). It is real new
  /// data all the same: skipping it on the state vector alone would leave the
  /// document holding bytes the journal never gets, which is the one thing an
  /// operation-store room may not do.
  /// </summary>
  [Fact]
  public async Task AV1UpdateThatOnlyParksPendingIsStillJournalled()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var stock = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, stock);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    YDocs.UpdateAppending(client, "a");
    var second = YDocs.UpdateAppending(client, "b");
    stock.Received.Clear();
    other.Received.Clear();

    await membership.ReceiveAsync(SyncWire.Encode(new SyncUpdateFrame(second)), CancellationToken.None);

    var record = Assert.Single(operations.Committed(DocId));
    Assert.Equal(second, record.Update.ToArray());
    Assert.Equal(second, Assert.IsType<SyncUpdateFrame>(Assert.Single(other.Received)).Update);

    // With the room left parked, a refused apply must still be refused.
    // Journalled bytes the engine cannot read are a poison pill: the next
    // load hydrates them and throws.
    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame([0xde, 0xad, 0xbe, 0xef, 0x01])),
        CancellationToken.None);

    Assert.Single(operations.Committed(DocId));
    Assert.Single(other.Received);
    Assert.Empty(stock.Closes);

    // Still parked: the update was journalled for what it carries, not for
    // what it changed.
    Assert.Equal("hello", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// The write gate comes before the journal on the v1 path too, and a reader
  /// is answered with nothing at all — a rejection is a v2 frame.
  /// </summary>
  [Fact]
  public async Task AReadOnlyV1UpdateIsDroppedWithoutJournalling()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var reader = new FakeMember(canWrite: false);
    var writer = new FakeMember();
    var membership = await Join(manager, reader);
    await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    var edit = YDocs.UpdateAppending(client, " hacked");
    reader.Received.Clear();
    writer.Received.Clear();

    await membership.ReceiveAsync(SyncWire.Encode(new SyncUpdateFrame(edit)), CancellationToken.None);
    await membership.ReceiveAsync(SyncWire.Encode(new SyncStep2Frame(edit)), CancellationToken.None);

    Assert.Empty(operations.Committed(DocId));
    Assert.Empty(reader.Received);
    Assert.Empty(writer.Received);
    Assert.Equal("hello", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// The v1 half of
  /// <see cref="AppendFailureClosesAndDiscardsTheRoomWithoutObservation"/>:
  /// bytes the journal refused are bytes the room may not relay, keep or
  /// write back to the doc endpoint, whichever protocol sent them.
  /// </summary>
  [Fact]
  public async Task AFailedV1AppendDiscardsTheRoomWithoutRelayingOrExporting()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var stock = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, stock);
    await Join(manager, other);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    stock.Received.Clear();
    other.Received.Clear();
    operations.FailAppends = _ => new IOException("the journal is down");

    await membership.ReceiveAsync(SyncWire.Encode(new SyncUpdateFrame(update)), CancellationToken.None);

    Assert.Equal([CollabCloseReason.CommitUnavailable], stock.Closes);
    Assert.Equal([CollabCloseReason.CommitUnavailable], other.Closes);
    Assert.Empty(stock.Received);
    Assert.Empty(other.Received);
    Assert.Empty(operations.Committed(DocId));
    Assert.Equal(0, manager.LiveRoomCount);

    operations.FailAppends = null;
    time.Advance(TimeSpan.FromSeconds(30));

    Assert.Empty(endpoint.Saves);
    Assert.Equal("hello", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// The minted ids have to differ per update. The store refuses a second
  /// append under an id it already holds with other bytes, and that refusal
  /// is not a per-write error: it discards the room for everyone in it.
  /// </summary>
  [Fact]
  public async Task ConsecutiveV1UpdatesAreJournalledUnderDistinctIds()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var stock = new FakeMember();
    var membership = await Join(manager, stock);
    var client = await SyncedClientAsync(manager, "hello");
    stock.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(client, "!"))),
        CancellationToken.None);
    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(client, "?"))),
        CancellationToken.None);

    var committed = operations.Committed(DocId);

    Assert.Equal(2, committed.Count);
    Assert.NotEqual(committed[0].OperationId, committed[1].OperationId);
    Assert.Equal(
        new ulong[] { 1, 2 },
        committed.Select(record => record.ServerSequence).ToArray());
    Assert.Empty(stock.Received);
    Assert.Empty(stock.Closes);
    Assert.Equal("hello!?", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// The HTTP edit path goes through the same cooldown. It is the likelier
  /// retry storm of the two: a caller that retries a 503 would otherwise
  /// reload the document's baseline and tail on every request.
  /// </summary>
  [Fact]
  public async Task AnEditIsRefusedWhileTheDocumentIsInItsCommitCooldown()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    operations.FailAppends = _ => new IOException("the journal is down");
    await membership.ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None);
    var opens = operations.Opens;

    var refused = await manager.EditAsync(DocId, [Appending("b-1", "x")], CancellationToken.None);

    Assert.Equal(CollabEditStatus.Unavailable, refused.Status);
    Assert.Equal(opens, operations.Opens);
    Assert.Equal(1, endpoint.Loads);
  }

  [Fact]
  public async Task APostApplyFailureClosesWithoutObservation()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var observer = new FakeMember();
    await Join(manager, writer);
    await Join(manager, observer);
    writer.Received.Clear();
    observer.Received.Clear();
    converter.EditFailureAfterApply = new InvalidOperationException("the converter failed after writing");

    var result = await manager.EditAsync(DocId, [Appending("b-1", "x")], CancellationToken.None);

    Assert.Equal(CollabEditStatus.Unavailable, result.Status);
    Assert.Equal([CollabCloseReason.CommitUnavailable], writer.Closes);
    Assert.Equal([CollabCloseReason.CommitUnavailable], observer.Closes);
    Assert.Empty(writer.Received);
    Assert.Empty(observer.Received);
    Assert.Empty(operations.Committed(DocId));
    Assert.Empty(endpoint.Saves);
    time.Advance(TimeSpan.FromSeconds(2));
    converter.EditFailureAfterApply = null;
    Assert.Equal("hello", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// Zero local updates is a failure only when the doc MOVED: bytes the
  /// journal never sees. An edit that wrote nothing is the no-op below.
  /// </summary>
  [Fact]
  public async Task AnEditThatMovesTheDocWithoutALocalUpdateClosesWithoutObservation()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var observer = new FakeMember();
    await Join(manager, writer);
    await Join(manager, observer);
    writer.Received.Clear();
    observer.Received.Clear();
    converter.EditMovesTheDocUnseen = true;

    var result = await manager.EditAsync(DocId, [Appending("b-1", "x")], CancellationToken.None);

    Assert.Equal(CollabEditStatus.Unavailable, result.Status);
    Assert.Equal([CollabCloseReason.CommitUnavailable], writer.Closes);
    Assert.Equal([CollabCloseReason.CommitUnavailable], observer.Closes);
    Assert.Empty(writer.Received);
    Assert.Empty(observer.Received);
    Assert.Empty(operations.Committed(DocId));
    Assert.Empty(endpoint.Saves);
    time.Advance(TimeSpan.FromSeconds(2));
    converter.EditMovesTheDocUnseen = false;
    Assert.Equal("hello", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// An edit that changes nothing (a host re-sending the same data, or HTML
  /// spelled differently) writes no bytes. That is applied, with nothing to
  /// append, and the room stays open.
  /// </summary>
  [Fact]
  public async Task AnEditThatWritesNothingIsAppliedWithoutAnAppend()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    await Join(manager, writer);
    writer.Received.Clear();
    converter.EditWritesNothing = true;

    var result = await manager.EditAsync(DocId, [Appending("b-1", "x")], CancellationToken.None);

    Assert.Equal(CollabEditStatus.Applied, result.Status);
    Assert.Equal(
        Assert.IsType<CollabDocumentHead>(operations.Head(DocId)).DurableThrough,
        Assert.IsType<CollabEditReceipt>(result.Receipt).ServerSequence);
    Assert.Empty(writer.Closes);
    Assert.Empty(writer.Received);
    Assert.Empty(operations.Committed(DocId));
    Assert.Equal(1, manager.LiveRoomCount);
  }

  /// <summary>
  /// Review Focus 1 end to end: the real converter writes nothing for a
  /// paragraph whose HTML only changed spelling, and the journal room takes
  /// that as applied rather than as a failed commit.
  /// </summary>
  [Fact]
  public async Task UnderAJournalARespelledParagraphEditIsAppliedAndKeepsTheRoom()
  {
    endpoint.HoldsDocument(DocId, (JsonObject)JsonNode.Parse(
        """{"blocks":[{"id":"p","type":"paragraph","data":{"text":"<strong>x</strong>&nbsp;y"}}]}""")!);
    var manager = CreateJournalManager(
        docConverter: new CollabDocConverter(time, RichTextRuntime.Reader));
    var writer = V2Member();
    await Join(manager, writer);

    var result = await manager.EditAsync(
        DocId,
        [new CollabEditOp.Update("p", new JsonObject { ["text"] = "<b>x</b>\u00a0y<br>" })],
        CancellationToken.None);

    Assert.Equal(CollabEditStatus.Applied, result.Status);
    Assert.Empty(writer.Closes);
    Assert.Empty(operations.Committed(DocId));
    Assert.Equal(1, manager.LiveRoomCount);
  }

  [Fact]
  public async Task AnEditWithMultipleLocalUpdatesClosesWithoutObservation()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var observer = new FakeMember();
    await Join(manager, writer);
    await Join(manager, observer);
    writer.Received.Clear();
    observer.Received.Clear();
    converter.EmitSecondEditUpdate = true;

    var result = await manager.EditAsync(DocId, [Appending("b-1", "x")], CancellationToken.None);

    Assert.Equal(CollabEditStatus.Unavailable, result.Status);
    Assert.Equal([CollabCloseReason.CommitUnavailable], writer.Closes);
    Assert.Equal([CollabCloseReason.CommitUnavailable], observer.Closes);
    Assert.Empty(writer.Received);
    Assert.Empty(observer.Received);
    Assert.Empty(operations.Committed(DocId));
    Assert.Empty(endpoint.Saves);
    time.Advance(TimeSpan.FromSeconds(2));
    converter.EmitSecondEditUpdate = false;
    Assert.Equal("hello", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// Turning a journal on must not lose what the working copy holds and the
  /// endpoint does not (a failed write-back, a hard kill). The working set's
  /// own frames and lineage become the baseline, so cached clients still merge.
  /// </summary>
  [Fact]
  public async Task AHeadlessJournalAdoptsTheWorkingSetAndThenDropsIt()
  {
    endpoint.Holds(DocId, "from-endpoint");
    store.Seed(DocId, [YDocs.FullState(YDocs.DocWith("from-ws"))], Tags.At(3));
    var manager = CreateJournalManager();

    var state = await manager.StateAsync(DocId, CancellationToken.None);

    Assert.Equal("""{"text":"from-ws"}""", Encoding.UTF8.GetString(state.Json));
    var head = Assert.IsType<CollabDocumentHead>(operations.Head(DocId));
    Assert.Equal(Tags.Lineage, head.Lineage);
    Assert.Equal(3, head.Epoch);
    Assert.False(store.Holds(DocId));

    // The adopted content is owed to the endpoint, and the journal serves it after a reload.
    await manager.DrainAsync(CancellationToken.None);
    Assert.Equal("from-ws", endpoint.Saves[^1].Data["text"]?.GetValue<string>());
    var reloaded = await CreateJournalManager().StateAsync(DocId, CancellationToken.None);
    Assert.Equal("""{"text":"from-ws"}""", Encoding.UTF8.GetString(reloaded.Json));
  }

  [Fact]
  public async Task AHeadlessJournalWithAnEmptyWorkingSetSeedsFromTheEndpoint()
  {
    endpoint.Holds(DocId, "from-endpoint");
    store.Seed(DocId, [], Tags.At(3));
    var manager = CreateJournalManager();

    var state = await manager.StateAsync(DocId, CancellationToken.None);

    Assert.Equal("""{"text":"from-endpoint"}""", Encoding.UTF8.GetString(state.Json));
    Assert.NotEqual(Tags.Lineage, Assert.IsType<CollabDocumentHead>(operations.Head(DocId)).Lineage);
  }

  [Fact]
  public async Task AWorkingSetInAnotherFormatFailsTheOpenAndIsKept()
  {
    endpoint.Holds(DocId, "from-endpoint");
    store.Seed(
        DocId,
        [YDocs.FullState(YDocs.DocWith("from-ws"))],
        new CollabWorkingSetTag(CollabWorkingSetTag.CurrentFormat + 1, 0, Tags.Lineage));
    var manager = CreateJournalManager();

    var state = await manager.StateAsync(DocId, CancellationToken.None);

    Assert.Equal(CollabStateStatus.SeedFailed, state.Status);
    Assert.True(store.Holds(DocId));
    Assert.Null(operations.Head(DocId));
  }

  [Fact]
  public async Task AFailedWorkingSetRetireStillOpensAndTheNextLoadRetriesIt()
  {
    endpoint.Holds(DocId, "from-endpoint");
    store.Seed(DocId, [YDocs.FullState(YDocs.DocWith("from-ws"))], Tags.At(3));
    store.FailRetires = _ => new IOException("the disk is busy");
    var manager = CreateJournalManager();

    var state = await manager.StateAsync(DocId, CancellationToken.None);

    Assert.Equal(CollabStateStatus.Ready, state.Status);
    Assert.Equal("""{"text":"from-ws"}""", Encoding.UTF8.GetString(state.Json));
    Assert.True(store.Holds(DocId));

    await manager.DrainAsync(CancellationToken.None);
    store.FailRetires = null;
    var reloaded = await CreateJournalManager().StateAsync(DocId, CancellationToken.None);

    Assert.Equal("""{"text":"from-ws"}""", Encoding.UTF8.GetString(reloaded.Json));
    Assert.False(store.Holds(DocId));
  }

  /// <summary>
  /// A working set beside a journal head is stale by definition. Left there, a
  /// lost journal or a swapped store would adopt it and bring old content back.
  /// </summary>
  [Fact]
  public async Task AStaleWorkingSetBesideAJournalHeadIsIgnoredAndDropped()
  {
    endpoint.Holds(DocId, "hello");
    var first = CreateJournalManager();
    await HttpEdit(first, OpOne, "!");
    await first.DrainAsync(CancellationToken.None);
    store.Seed(DocId, [YDocs.FullState(YDocs.DocWith("stale"))], Tags.At(0));

    var state = await CreateJournalManager().StateAsync(DocId, CancellationToken.None);

    Assert.Equal("""{"text":"hello!"}""", Encoding.UTF8.GetString(state.Json));
    Assert.False(store.Holds(DocId));
  }

  [Fact]
  public async Task AResetOfAHeadlessDocumentDropsItsWorkingSet()
  {
    endpoint.Holds(DocId, "from-endpoint");
    store.Seed(DocId, [YDocs.FullState(YDocs.DocWith("from-ws"))], Tags.At(3));
    var manager = CreateJournalManager();

    await manager.ResetAsync(DocId);

    Assert.False(store.Holds(DocId));
    Assert.Equal(
        """{"text":"from-endpoint"}""",
        Encoding.UTF8.GetString((await manager.StateAsync(DocId, CancellationToken.None)).Json));
  }

  /// <summary>
  /// A damaged working copy is moved aside by the store and the room seeds from
  /// the endpoint. Retiring a working copy later must not take the quarantined
  /// bytes with it: only a purge may.
  /// </summary>
  [Fact]
  public async Task AQuarantinedWorkingCopySurvivesTheJournalTakingOver()
  {
    var directory = Path.Combine(Path.GetTempPath(), $"blok-quarantine-{Guid.NewGuid():N}");
    Directory.CreateDirectory(directory);

    try
    {
      var local = new LocalCollabStore(directory, log.Add);
      var damaged = Path.Combine(directory, CollabDocKey.For(DocId));
      File.WriteAllBytes(damaged, [9, 9, 9]);
      endpoint.Holds(DocId, "from-endpoint");

      var first = new CollabRoomManager(local, endpoint, converter, new CollabRoomOptions(), time, log.Add, operations);
      var opened = await first.StateAsync(DocId, CancellationToken.None);
      await first.DrainAsync(CancellationToken.None);
      var second = new CollabRoomManager(local, endpoint, converter, new CollabRoomOptions(), time, log.Add, operations);
      await second.StateAsync(DocId, CancellationToken.None);
      await second.DrainAsync(CancellationToken.None);

      Assert.Equal("""{"text":"from-endpoint"}""", Encoding.UTF8.GetString(opened.Json));
      var aside = Assert.Single(Directory.GetFiles(directory, CollabDocKey.For(DocId) + ".unreadable-*"));
      Assert.Equal([9, 9, 9], File.ReadAllBytes(aside));
    }
    finally
    {
      Directory.Delete(directory, recursive: true);
    }
  }

  /// <summary>
  /// A reset rebaselines from the endpoint, so whatever only the working copy
  /// held must reach the endpoint first, the way the built-in journal imports
  /// and flushes before it resets.
  /// </summary>
  [Fact]
  public async Task AResetOfAHeadlessDocumentAdoptsAndFlushesTheWorkingSetFirst()
  {
    endpoint.Holds(DocId, "from-endpoint");
    store.Seed(DocId, [YDocs.FullState(YDocs.DocWith("from-ws"))], Tags.At(3));
    var manager = CreateJournalManager();

    var result = await manager.ResetForHttpAsync(DocId);

    Assert.Equal(CollabResetStatus.Reset, result.Status);
    Assert.Contains(endpoint.Saves, save => save.Data["text"]?.GetValue<string>() == "from-ws");
    // The reset raised the ADOPTED epoch, so it ran on the adopted history.
    Assert.Equal(4, Assert.IsType<CollabDocumentHead>(operations.Head(DocId)).Epoch);
    Assert.False(store.Holds(DocId));
  }

  /// <summary>
  /// A working copy left beside a reset journal holds content the reset threw
  /// away, and a lost journal would adopt it again. So a reset that cannot
  /// retire it is refused, and the operator's retry finishes it.
  /// </summary>
  [Fact]
  public async Task AResetThatCannotRetireTheWorkingCopyIsRefused()
  {
    endpoint.Holds(DocId, "from-endpoint");
    store.Seed(DocId, [YDocs.FullState(YDocs.DocWith("from-ws"))], Tags.At(3));
    store.FailRetires = _ => new IOException("the disk is busy");
    var manager = CreateJournalManager();

    var refused = await manager.ResetForHttpAsync(DocId);

    Assert.Equal(CollabResetStatus.Unavailable, refused.Status);
    Assert.Equal(3, Assert.IsType<CollabDocumentHead>(operations.Head(DocId)).Epoch);
    Assert.True(store.Holds(DocId));

    store.FailRetires = null;
    var retried = await manager.ResetForHttpAsync(DocId);

    Assert.Equal(CollabResetStatus.Reset, retried.Status);
    Assert.Equal(4, Assert.IsType<CollabDocumentHead>(operations.Head(DocId)).Epoch);
    Assert.False(store.Holds(DocId));
  }

  [Fact]
  public async Task AJournalRoomNeverWritesTheWorkingSet()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    await HttpEdit(manager, OpOne, "!");

    await manager.DrainAsync(CancellationToken.None);

    Assert.Equal(0, store.Writes);
    Assert.False(store.Holds(DocId));
  }

  [Fact]
  public async Task StateIsTheLiveExportAndTheHeadItReflects()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var edit = await HttpEdit(manager, OpOne, "!");

    var state = await manager.StateAsync(DocId, CancellationToken.None);

    Assert.Equal(CollabStateStatus.Ready, state.Status);
    Assert.Equal("""{"text":"hello!"}""", Encoding.UTF8.GetString(state.Json));
    Assert.Equal(edit.Receipt, state.Head);
  }

  [Fact]
  public async Task StateWithoutAJournalHasNoHead()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    await manager.EditAsync(DocId, [Appending("b-1", "!")], CancellationToken.None);

    var state = await manager.StateAsync(DocId, CancellationToken.None);

    Assert.Equal(CollabStateStatus.Ready, state.Status);
    Assert.Equal("""{"text":"hello!"}""", Encoding.UTF8.GetString(state.Json));
    Assert.Null(state.Head);
  }

  [Fact]
  public async Task AColdRoomLoadedByStateIsEvicted()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();

    var state = await manager.StateAsync(DocId, CancellationToken.None);

    Assert.Equal(CollabStateStatus.Ready, state.Status);
    Assert.Equal(1, manager.LiveRoomCount);
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the room to be evicted");
  }

  [Fact]
  public async Task StateOfAPurgedDocumentIsRefused()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    await HttpEdit(manager, OpOne, "!");
    await ((ICollabDocumentPurger)manager).PurgeDocumentAsync(
        DocId,
        _ => ValueTask.FromResult(true));
    var loads = endpoint.Loads;

    var state = await manager.StateAsync(DocId, CancellationToken.None);

    Assert.Equal(CollabStateStatus.Purged, state.Status);
    Assert.Equal(loads, endpoint.Loads);
  }

  /// <summary>
  /// A drain that begins after a door's draining check but before the door
  /// makes the room must still win: a room made then is never flushed.
  /// </summary>
  [Theory]
  [InlineData("join")]
  [InlineData("edit")]
  [InlineData("state")]
  public async Task ADrainThatBeginsPastTheDrainingCheckStillRefusesTheRoom(string door)
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var membership = await Join(manager, V2Member());
    var client = await SyncedClientAsync(manager, "hello");
    operations.FailAppends = _ => new IOException("the journal is down");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    operations.FailAppends = null;
    Assert.Equal(0, manager.LiveRoomCount);
    // Past the cooldown, whose entry stays: its check reads the clock after
    // the draining check and before the room is made. The drain begins there.
    time.Advance(TimeSpan.FromSeconds(2));
    ValueTask drain = default;
    time.BeforeNextRead = () => drain = manager.DrainAsync(CancellationToken.None);

    var draining = door switch
    {
      "join" => (await manager.JoinAsync(DocId, V2Member(), CancellationToken.None)).Status == CollabJoinStatus.Draining,
      "edit" => (await HttpEdit(manager, OpTwo, "?")).Status == CollabEditStatus.Draining,
      _ => (await manager.StateAsync(DocId, CancellationToken.None)).Status == CollabStateStatus.Draining,
    };

    Assert.True(drain.IsCompleted, "the drain did not run inside the door");
    Assert.Equal(0, manager.LiveRoomCount);
    Assert.True(draining, "the door did not answer Draining");
  }

  [Fact]
  public async Task StateIsRefusedWhileDraining()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    await manager.DrainAsync(CancellationToken.None);

    var state = await manager.StateAsync(DocId, CancellationToken.None);

    Assert.Equal(CollabStateStatus.Draining, state.Status);
  }

  [Fact]
  public async Task AnExportFailureIsReportedWithoutClosingTheRoom()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    await HttpEdit(manager, OpOne, "!");
    converter.NextExportFailure = new InvalidOperationException("unreadable block");

    var state = await manager.StateAsync(DocId, CancellationToken.None);

    Assert.Equal(CollabStateStatus.ExportFailed, state.Status);
    Assert.Equal(1, manager.LiveRoomCount);
  }

  [Fact]
  public async Task AColdRoomLoadedByACommittedKeyReplayIsStillEvicted()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    await HttpEdit(manager, OpOne, "!");
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the first room to be evicted");

    var replay = await HttpEdit(manager, OpOne, "!");

    Assert.Equal(CollabEditStatus.Applied, replay.Status);
    Assert.Equal(1, manager.LiveRoomCount);
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the replay's room to be evicted");
  }

  [Fact]
  public async Task AColdRoomLoadedByAReusedKeyConflictIsStillEvicted()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    await HttpEdit(manager, OpOne, "!");
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the first room to be evicted");

    var conflict = await HttpEdit(manager, OpOne, "different");

    Assert.Equal(CollabEditStatus.Conflict, conflict.Status);
    Assert.Equal(1, manager.LiveRoomCount);
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the conflict's room to be evicted");
  }

  [Fact]
  public async Task AStaleEditPreconditionIsRefusedWithTheHeadAndNothingApplied()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var first = await HttpEdit(manager, OpOne, "!");
    var head = Assert.IsType<CollabEditReceipt>(first.Receipt);
    var observer = new FakeMember();
    await Join(manager, observer);
    observer.Received.Clear();

    var staleSequence = await HttpEdit(
        manager,
        OpTwo,
        "?",
        new CollabEditPrecondition(head.Tag.Lineage, 0));
    var otherLineage = await HttpEdit(
        manager,
        OpThree,
        "?",
        new CollabEditPrecondition(new string('0', 32), head.ServerSequence));

    Assert.Equal(CollabEditStatus.PreconditionFailed, staleSequence.Status);
    Assert.Equal(CollabEditStatus.PreconditionFailed, otherLineage.Status);
    Assert.Equal(head, staleSequence.Receipt);
    Assert.Equal(head, otherLineage.Receipt);
    Assert.Single(operations.Committed(DocId));
    Assert.Empty(observer.Received);
    Assert.Equal("hello!", await ExportedTextAsync(manager));
  }

  [Fact]
  public async Task AMatchingEditPreconditionAppliesAtTheNextSequence()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var head = Assert.IsType<CollabEditReceipt>((await HttpEdit(manager, OpOne, "!")).Receipt);

    var result = await HttpEdit(
        manager,
        OpTwo,
        "?",
        new CollabEditPrecondition(head.Tag.Lineage, head.ServerSequence));

    Assert.Equal(CollabEditStatus.Applied, result.Status);
    Assert.Equal(new CollabEditReceipt(head.Tag, 2), result.Receipt);
    Assert.Equal("hello!?", await ExportedTextAsync(manager));
  }

  [Fact]
  public async Task ACommittedKeyReplaysItsReceiptEvenWhenItsPreconditionIsNowStale()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var original = await HttpEdit(manager, OpOne, "!");
    await HttpEdit(manager, OpTwo, "?");

    var replay = await HttpEdit(
        manager,
        OpOne,
        "!",
        new CollabEditPrecondition(Assert.IsType<CollabEditReceipt>(original.Receipt).Tag.Lineage, 0));

    Assert.Equal(CollabEditStatus.Applied, replay.Status);
    Assert.Equal(original.Receipt, replay.Receipt);
    Assert.Equal(2, operations.Committed(DocId).Count);
  }

  [Fact]
  public async Task AnEditPreconditionWithoutAJournalIsRefusedBeforeTheRoomLoads()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();

    var result = await HttpEdit(
        manager,
        OpOne,
        "!",
        new CollabEditPrecondition(new string('0', 32), 0));

    Assert.Equal(CollabEditStatus.PreconditionRequired, result.Status);
    Assert.Equal(0, endpoint.Loads);
    Assert.Equal(0, manager.LiveRoomCount);
  }

  [Fact]
  public async Task AColdRoomLoadedByAFailedPreconditionIsStillEvicted()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();

    var result = await HttpEdit(
        manager,
        OpOne,
        "!",
        new CollabEditPrecondition(new string('0', 32), 0));

    Assert.Equal(CollabEditStatus.PreconditionFailed, result.Status);
    Assert.Equal(1, manager.LiveRoomCount);
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the room to be evicted");
  }

  [Fact]
  public async Task AnEditIsRefusedWhileAnotherProcessHoldsTheDocument()
  {
    endpoint.Holds(DocId, "hello");
    var held = await operations.OpenAsync(DocId, CancellationToken.None);
    Assert.Equal(CollabDocumentOpenOutcome.Opened, held.Outcome);
    var manager = CreateJournalManager();

    var refused = await manager.EditAsync(DocId, [Appending("b-1", "x")], CancellationToken.None);

    Assert.Equal(CollabEditStatus.Unavailable, refused.Status);
    Assert.Equal(0, endpoint.Loads);
    Assert.Equal(0, manager.LiveRoomCount);

    await held.Session!.DisposeAsync();
    Assert.Equal(
        CollabEditStatus.Applied,
        (await manager.EditAsync(DocId, [Appending("b-1", "x")], CancellationToken.None)).Status);
  }

  [Fact]
  public async Task AReadOnlyMembersOperationIsRejectedWithoutJournalling()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var reader = V2Member(canWrite: false);
    var membership = await Join(manager, reader);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, " hacked");
    reader.Received.Clear();

    await membership.ReceiveAsync(Operation(membership, OpOne, update), CancellationToken.None);

    var rejection = Assert.IsType<RejectionFrame>(Assert.Single(reader.Received));
    Assert.Equal("read-only", rejection.Code);
    Assert.Empty(operations.Committed(DocId));
    Assert.Equal("hello", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// The lookup covers the current lineage only, so an operation naming an
  /// older one has to be refused before it: its id would read as uncommitted
  /// and its bytes would be journalled into a history they never belonged to.
  /// </summary>
  [Fact]
  public async Task AnOperationFromAnotherLineageIsRejectedWithoutJournalling()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    writer.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new OperationFrame(Tags.Lineage, OpOne, update)),
        CancellationToken.None);

    var rejection = Assert.IsType<RejectionFrame>(Assert.Single(writer.Received));
    Assert.Equal("lineage-mismatch", rejection.Code);
    Assert.Equal(Tags.Lineage, rejection.Lineage);
    Assert.Empty(operations.Committed(DocId));
    Assert.Equal("hello", await ExportedTextAsync(manager));
  }

  [Fact]
  public async Task AnUnusableOperationUpdateIsRejectedWithoutJournalling()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    writer.Received.Clear();

    await membership.ReceiveAsync(
        Operation(membership, OpOne, [0xde, 0xad, 0xbe, 0xef, 0x01]),
        CancellationToken.None);

    var rejection = Assert.IsType<RejectionFrame>(Assert.Single(writer.Received));
    Assert.Equal("invalid-update", rejection.Code);
    Assert.Empty(operations.Committed(DocId));
    Assert.Empty(writer.Closes);
  }

  /// <summary>
  /// The receipt says the journal took the operation, and nothing else. With
  /// the consumer's endpoint wedged the acknowledgement still arrives — and
  /// no whole-JSON PUT is even started for the edit.
  /// </summary>
  [Fact]
  public async Task OperationAckDoesNotWaitForJsonProjection()
  {
    endpoint.Holds(DocId, "hello");
    endpoint.SaveGate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    writer.Received.Clear();

    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);

    var ack = Assert.IsType<AcknowledgementFrame>(
        writer.Received.Single(frame => frame is AcknowledgementFrame));
    Assert.Equal(1UL, ack.ServerSequence);

    time.Advance(TimeSpan.FromSeconds(30));
    await manager.SettleAsync();

    Assert.Empty(endpoint.Saves);
    Assert.Single(operations.Committed(DocId));
  }

  /// <summary>
  /// The demotion itself: on a journal-backed room the whole-JSON PUT stops
  /// being what every debounce window buys. Three committed operations across
  /// three windows build no snapshot at all.
  /// </summary>
  [Fact]
  public async Task EditsDoNotScheduleAWholeJsonPutPerDebounceWindow()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");

    foreach (var operationId in new[] { OpOne, OpTwo, OpThree })
    {
      await membership.ReceiveAsync(
          Operation(membership, operationId, YDocs.UpdateAppending(client, "!")),
          CancellationToken.None);
      time.Advance(TimeSpan.FromSeconds(30));
      await manager.SettleAsync();
    }

    Assert.Equal(0, converter.Exports);
    Assert.Empty(endpoint.Saves);
    Assert.Equal(3, operations.Committed(DocId).Count);
  }

  /// <summary>
  /// A published checkpoint is the one edit-time event that earns a
  /// projection, and it earns exactly ONE. An operation committed while that
  /// PUT is in flight must not coalesce into a second one — that is the route
  /// by which the per-window PUT would come back.
  /// </summary>
  [Fact]
  public async Task PublishedCheckpointSchedulesOneProjection()
  {
    endpoint.Holds(DocId, "hello");
    endpoint.SaveGate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);

    Assert.True(await manager.CheckpointAsync(DocId, CancellationToken.None));
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(
        () => endpoint.Saves.Count == 1,
        "the projection the checkpoint earned");

    await membership.ReceiveAsync(
        Operation(membership, OpTwo, YDocs.UpdateAppending(client, "?")),
        CancellationToken.None);
    endpoint.SaveGate.SetResult();
    endpoint.SaveGate = null;

    // The PUT's completion posts back onto the room lane; give the coalescing
    // re-arm every chance to fire before measuring its absence.
    for (var tick = 0; tick < 5; tick++)
    {
      await Task.Delay(10);
      time.Advance(TimeSpan.FromSeconds(30));
      await manager.SettleAsync();
    }

    Assert.Equal(1, converter.Exports);
    Assert.Equal("hello!", Assert.Single(endpoint.Saves).Data["text"]?.GetValue<string>());
    Assert.Equal(1UL, operations.Checkpoint(DocId)!.Through);
  }

  /// <summary>
  /// The version GET is a courtesy, not a dependency. A journal-backed room's
  /// content comes from the journal, so an endpoint that cannot answer must
  /// cost the write-back its version header and nothing else — never the join.
  /// </summary>
  [Fact]
  public async Task AReloadedJournalRoomStillServesWhenTheEndpointIsDown()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var first = await Join(manager, V2Member());
    var client = await SyncedClientAsync(manager, "hello");
    await first.ReceiveAsync(
        Operation(first, OpOne, YDocs.UpdateAppending(client, " world")),
        CancellationToken.None);
    await first.LeaveAsync();
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the seeded room to be evicted");
    endpoint.LoadFailure = new DocEndpointException(
        "collab: the doc endpoint GET returned 503.",
        503);

    var rejoined = await manager.JoinAsync(DocId, V2Member(), CancellationToken.None);

    Assert.Equal(CollabJoinStatus.Joined, rejoined.Status);
    Assert.Equal("hello world", await ExportedTextAsync(manager));

    // And the operator is told why the write-back will carry no version,
    // rather than being left to infer it from a missing header.
    await Waits.UntilAsync(
        () => log.Any(line =>
            line.Contains("could not read the document version", StringComparison.Ordinal)),
        "the version read to report its failure");
  }

  /// <summary>
  /// The host guide promises this exact traffic for a null seed under a
  /// journal: nothing on the first open, then one PUT of an empty document
  /// with no Blok-Doc-Version on the reopen (the load-time catch-up PUT).
  /// </summary>
  [Fact]
  public async Task UnderAJournalANullSeedPutsNothingAndItsReopenPutsOneEmptyDocument()
  {
    endpoint.HoldsNothing(DocId);
    var manager = CreateJournalManager(docConverter: new CollabDocConverter(time, RichTextRuntime.Reader));
    var first = await Join(manager, V2Member());
    var lineage = Assert.IsType<CollabDocumentHead>(operations.Head(DocId)).Lineage;
    await first.LeaveAsync();
    await RunTimersAsync(manager);

    Assert.Equal(0, manager.LiveRoomCount);
    Assert.Empty(endpoint.Saves);

    // A journal room holds the owed PUT until a checkpoint, eviction or drain.
    var reopened = await Join(manager, V2Member());
    await reopened.LeaveAsync();
    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromSeconds(30),
        () => endpoint.Saves.Count > 0,
        "the reopen PUT");
    await RunTimersAsync(manager);

    Assert.Equal(0, manager.LiveRoomCount);
    Assert.Equal(2, endpoint.Loads);
    var save = Assert.Single(endpoint.Saves);
    Assert.Empty(Assert.IsType<JsonArray>(save.Data["blocks"]));
    Assert.Null(save.Version);
    Assert.Equal(new DocProjection(lineage, 0), save.Projection);
  }

  /// <summary>
  /// A v1.15.2 host record is HTML, and one large field can take longer to
  /// read than the runtime's default timeout. The seed runs once per lineage,
  /// so it reads with the one-time budget, or the document never opens.
  /// </summary>
  [Fact]
  public async Task ASeedReadsItsHtmlWithTheOneTimeBudget()
  {
    endpoint.HoldsDocument(DocId, (JsonObject)JsonNode.Parse(
        """{"blocks":[{"id":"b1","type":"paragraph","data":{"text":"<b>large</b>"}}]}""")!);
    var manager = CreateManager(docConverter: new CollabDocConverter(time, new DefaultTimeoutTooShortReader()));

    var result = await manager.JoinAsync(DocId, new FakeMember(), CancellationToken.None);

    Assert.Equal(CollabJoinStatus.Joined, result.Status);
  }

  /// <summary>
  /// A host record and a peer both write malformed rich text. The room still
  /// opens, still exports every block with the junk normalised away, and
  /// still takes a REST edit of the poisoned text.
  /// </summary>
  [Fact]
  public async Task MalformedRichTextFromTheHostOrAPeerKeepsTheRoomExportable()
  {
    endpoint.HoldsDocument(DocId, (JsonObject)JsonNode.Parse(
        """
        {"blocks":[
          {"id":"b1","type":"paragraph","data":{"text":[{"text":"ab"}]}},
          {"id":"b2","type":"paragraph","data":{"text":[
            {"text":"c","marks":{"tag:b":{"x":1},"color":{}}},
            {"embed":{"equation":null}}
          ]}}
        ]}
        """)!);
    var manager = CreateManager(docConverter: new CollabDocConverter(time, RichTextRuntime.Reader));
    var writer = new FakeMember();
    var membership = await Join(manager, writer);
    var probe = new FakeMember(canWrite: false);
    var probing = await Join(manager, probe);
    var client = YDocs.NewClient();
    await probing.ReceiveAsync(
        SyncWire.Encode(new SyncStep1Frame(YDocs.StateVector(client))),
        CancellationToken.None);
    YDocs.Apply(client, Assert.IsType<SyncStep2Frame>(probe.Received.First(frame => frame is SyncStep2Frame)).Update);
    await probing.LeaveAsync();
    var before = YDocs.StateVector(client);

    YDocConverterRichTextTests.PoisonFormattedText(client, "b1");
    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(client.EncodeStateAsUpdate(before))),
        CancellationToken.None);
    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromSeconds(30),
        () => endpoint.Saves.Count > 0,
        "the export");

    var blocks = Assert.IsType<JsonArray>(endpoint.Saves[^1].Data["blocks"]);
    Assert.Equal(
        """[{"text":"a"},{"text":"x","marks":{"tag:b":{}}},{"text":"b"}]""",
        blocks[0]!["data"]!["text"]!.ToJsonString());
    Assert.Equal("""[{"text":"c","marks":{"tag:b":{}}}]""", blocks[1]!["data"]!["text"]!.ToJsonString());

    var edit = await manager.EditAsync(
        DocId,
        [new CollabEditOp.Update("b1", (JsonObject)JsonNode.Parse("""{"text":[{"text":"abc"}]}""")!)],
        CancellationToken.None);

    Assert.Equal(CollabEditStatus.Applied, edit.Status);
    Assert.Empty(writer.Closes);
  }

  /// <summary>
  /// Reading an edit's HTML happens before anything is written, so a reader
  /// that fails (a runtime timeout, a spent allocation budget) refuses that
  /// one request. It must not take the commit-failure path, which closes the
  /// room for every member.
  /// </summary>
  [Fact]
  public async Task UnderAJournalAnHtmlReaderFailureRefusesTheEditAndKeepsTheRoom()
  {
    endpoint.HoldsNothing(DocId);
    var manager = CreateJournalManager(
        docConverter: new CollabDocConverter(time, new FailingHtmlReader()));
    var writer = V2Member();
    await Join(manager, writer);

    var result = await manager.EditAsync(
        DocId,
        [Appending("b-1", "<b>x</b>")],
        CancellationToken.None);

    Assert.Equal(CollabEditStatus.Invalid, result.Status);
    Assert.Empty(writer.Closes);
    Assert.Empty(operations.Committed(DocId));
  }

  /// <summary>
  /// A read that ran past the runtime's limits may pass on a retry, so it is
  /// not the caller's fault (422). Neither branch may close the room for it.
  /// </summary>
  [Fact]
  public async Task UnderAJournalAnHtmlReadPastTheRuntimesLimitsIsOverloadedAndKeepsTheRoom()
  {
    endpoint.HoldsNothing(DocId);
    var manager = CreateJournalManager(docConverter: new CollabDocConverter(time, new FailingHtmlReader(TimedOut())));
    var writer = V2Member();
    await Join(manager, writer);

    var result = await manager.EditAsync(DocId, [Appending("b-1", "<b>x</b>")], CancellationToken.None);
    var next = await manager.EditAsync(DocId, [AppendingSegments("b-2", "y")], CancellationToken.None);

    Assert.Equal(CollabEditStatus.Overloaded, result.Status);
    Assert.IsType<BlokDocumentConversionException>(result.Error?.InnerException);
    Assert.Empty(writer.Closes);
    Assert.Equal(CollabEditStatus.Applied, next.Status);
    Assert.Single(operations.Committed(DocId));
  }

  [Fact]
  public async Task OnAWorkingCopyAnHtmlReadPastTheRuntimesLimitsIsOverloadedAndKeepsTheRoom()
  {
    endpoint.HoldsNothing(DocId);
    var manager = CreateManager(docConverter: new CollabDocConverter(time, new FailingHtmlReader(TimedOut())));
    var writer = new FakeMember();
    await Join(manager, writer);

    var result = await manager.EditAsync(DocId, [Appending("b-1", "<b>x</b>")], CancellationToken.None);
    var next = await manager.EditAsync(DocId, [AppendingSegments("b-2", "y")], CancellationToken.None);

    Assert.Equal(CollabEditStatus.Overloaded, result.Status);
    Assert.Empty(writer.Closes);
    Assert.Equal(CollabEditStatus.Applied, next.Status);
  }

  /// <summary>
  /// The allocation budget is per call, so the same body runs out of it every
  /// time: a retry can never pass, unlike a timeout under load.
  /// </summary>
  [Theory]
  [InlineData(true)]
  [InlineData(false)]
  public async Task AnHtmlReadPastTheAllocationBudgetIsTooLargeAndKeepsTheRoom(bool journal)
  {
    endpoint.HoldsNothing(DocId);
    var docConverter = new CollabDocConverter(
        time,
        new FailingHtmlReader(new BlokDocumentConversionException(
            BlokConversionFailure.DocumentTooLarge,
            new InvalidOperationException("memory"))));
    var manager = journal
      ? CreateJournalManager(docConverter: docConverter)
      : CreateManager(docConverter: docConverter);
    var writer = journal ? V2Member() : new FakeMember();
    await Join(manager, writer);

    var result = await manager.EditAsync(DocId, [Appending("b-1", "<b>x</b>")], CancellationToken.None);
    var next = await manager.EditAsync(DocId, [AppendingSegments("b-2", "y")], CancellationToken.None);

    Assert.Equal(CollabEditStatus.TooLarge, result.Status);
    Assert.Empty(writer.Closes);
    Assert.Equal(CollabEditStatus.Applied, next.Status);
  }

  /// <summary>A JavaScript error repeats on every retry, so it stays the caller's 422.</summary>
  [Fact]
  public async Task AJavaScriptErrorReadingAnEditsHtmlStaysARefusal()
  {
    endpoint.HoldsNothing(DocId);
    var manager = CreateJournalManager(
        docConverter: new CollabDocConverter(
            time,
            new FailingHtmlReader(new BlokDocumentConversionException(
                BlokConversionFailure.InvalidDocument,
                new InvalidOperationException("bad html")))));
    await Join(manager, V2Member());

    var result = await manager.EditAsync(DocId, [Appending("b-1", "<b>x</b>")], CancellationToken.None);

    Assert.Equal(CollabEditStatus.Invalid, result.Status);
  }

  [Fact]
  public async Task AStateExportPastTheRuntimesLimitsIsOverloaded()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    await Join(manager, new FakeMember());
    converter.ExportFailure = new CollabTransientException(
        "collab: the rich text HTML could not be read",
        TimedOut());

    var state = await manager.StateAsync(DocId, CancellationToken.None);

    Assert.Equal(CollabStateStatus.Overloaded, state.Status);
    Assert.Empty(state.Json);
  }

  [Fact]
  public async Task AStateExportThatCanNeverBeWrittenStaysExportFailed()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    await Join(manager, new FakeMember());
    converter.ExportFailure = new InvalidDataException("not JSON");

    var state = await manager.StateAsync(DocId, CancellationToken.None);

    Assert.Equal(CollabStateStatus.ExportFailed, state.Status);
  }

  /// <summary>
  /// A /state read of an id Blok has never seen seeds the journal like a
  /// join does, so the reopen PUT above applies to a /state-only id too.
  /// </summary>
  [Fact]
  public async Task UnderAJournalAStateReadSeedsANullDocumentAndItsReopenPutsOnce()
  {
    endpoint.HoldsNothing(DocId);
    var manager = CreateJournalManager(docConverter: new CollabDocConverter(time, RichTextRuntime.Reader));

    var state = await manager.StateAsync(DocId, CancellationToken.None);

    Assert.Equal(CollabStateStatus.Ready, state.Status);
    var lineage = Assert.IsType<CollabDocumentHead>(operations.Head(DocId)).Lineage;
    await RunTimersAsync(manager);
    Assert.Equal(0, manager.LiveRoomCount);
    Assert.Empty(endpoint.Saves);

    // A journal room holds the owed PUT until a checkpoint, eviction or drain.
    var reopened = await Join(manager, V2Member());
    await reopened.LeaveAsync();
    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromSeconds(30),
        () => endpoint.Saves.Count > 0,
        "the reopen PUT");
    await RunTimersAsync(manager);

    Assert.Equal(2, endpoint.Loads);
    var save = Assert.Single(endpoint.Saves);
    Assert.Empty(Assert.IsType<JsonArray>(save.Data["blocks"]));
    Assert.Null(save.Version);
    Assert.Equal(new DocProjection(lineage, 0), save.Projection);
  }

  /// <summary>
  /// Journal corruption is not a hiccup. The design's crash table says fail
  /// closed and never silently re-seed, so a checkpoint refused because the
  /// journal cannot be read stops the room rather than logging "retrying
  /// later" at it forever.
  /// </summary>
  [Fact]
  public async Task ACheckpointRefusedByACorruptJournalClosesTheRoom()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    operations.FailCheckpoints = _ => new InvalidDataException(
        "collab: the journal record after sequence 1 is corrupt.");

    Assert.False(await manager.CheckpointAsync(DocId, CancellationToken.None));

    Assert.Equal(CollabCloseReason.CommitUnavailable, Assert.Single(writer.Closes));
    Assert.Equal(0, manager.LiveRoomCount);
  }

  /// <summary>
  /// A session that can never checkpoint again — one whose fence check has
  /// faulted, say — presents as an ordinary failure. Under the cadence task
  /// 5.1 will drive, that is an unbounded retry loop against a session that
  /// can never succeed, so a run of them stops the room instead.
  /// </summary>
  [Fact]
  public async Task ARunOfCheckpointFailuresStopsTheRoom()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    operations.FailCheckpoints = _ => new IOException(
        "collab: this session can no longer say what is durable; reopen the document");

    for (var attempt = 0; attempt < 2; attempt++)
    {
      Assert.False(await manager.CheckpointAsync(DocId, CancellationToken.None));
      Assert.Empty(writer.Closes);
    }

    Assert.False(await manager.CheckpointAsync(DocId, CancellationToken.None));

    Assert.Equal(CollabCloseReason.CommitUnavailable, Assert.Single(writer.Closes));
    Assert.Equal(0, manager.LiveRoomCount);
  }

  /// <summary>
  /// The store refusing the sequence means this room's idea of what is
  /// committed is wrong, which is a bug here rather than a store hiccup.
  /// </summary>
  [Fact]
  public async Task ACheckpointSequenceTheStoreRefusesClosesTheRoom()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    operations.FailCheckpoints = _ => new ArgumentOutOfRangeException(
        "checkpoint",
        "a checkpoint must name a committed sequence at or above the published one");

    Assert.False(await manager.CheckpointAsync(DocId, CancellationToken.None));

    Assert.Equal(CollabCloseReason.CommitUnavailable, Assert.Single(writer.Closes));
    Assert.Equal(0, manager.LiveRoomCount);
  }

  /// <summary>
  /// A checkpoint is only a replay accelerator, so a failed one leaves the
  /// room holding nothing the journal lacks. A disk hiccup must not evict
  /// everyone from a document they can still edit — under a checkpoint
  /// cadence it would do that over and over.
  /// </summary>
  [Fact]
  public async Task ATransientCheckpointFailureKeepsTheRoomAndIsRetried()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    operations.FailCheckpoints = _ => new IOException("the journal disk is busy");

    Assert.False(await manager.CheckpointAsync(DocId, CancellationToken.None));
    Assert.False(await manager.CheckpointAsync(DocId, CancellationToken.None));

    Assert.Empty(writer.Closes);
    Assert.Equal(1, manager.LiveRoomCount);
    Assert.Null(operations.Checkpoint(DocId));

    operations.FailCheckpoints = null;

    Assert.True(await manager.CheckpointAsync(DocId, CancellationToken.None));
    Assert.Equal(1UL, operations.Checkpoint(DocId)!.Through);

    // The run that stops the room is CONSECUTIVE: the success above clears
    // it, so these two are not the third strike.
    await membership.ReceiveAsync(
        Operation(membership, OpTwo, YDocs.UpdateAppending(client, "?")),
        CancellationToken.None);
    operations.FailCheckpoints = _ => new IOException("the journal disk is busy");

    Assert.False(await manager.CheckpointAsync(DocId, CancellationToken.None));
    Assert.False(await manager.CheckpointAsync(DocId, CancellationToken.None));

    Assert.Empty(writer.Closes);
    Assert.Equal(1, manager.LiveRoomCount);
  }

  /// <summary>
  /// The other half: a lost fence means another process owns the document, so
  /// this room genuinely cannot serve it any more.
  /// </summary>
  [Fact]
  public async Task ACheckpointThatLostTheFenceClosesTheRoom()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    operations.StealFence(DocId);

    Assert.False(await manager.CheckpointAsync(DocId, CancellationToken.None));

    Assert.Equal(CollabCloseReason.CommitUnavailable, Assert.Single(writer.Closes));
    Assert.Equal(0, manager.LiveRoomCount);
  }

  /// <summary>
  /// A checkpoint published while a PUT is in flight still earns its own
  /// projection. ScheduleExport cannot arm behind a live save, and a
  /// journal-backed room does not re-arm on a plain success — so without a
  /// standing "owed" mark the projection is dropped until eviction. Under the
  /// cadence task 5.1 will drive, a consumer slower than the checkpoint
  /// interval would lose them silently and repeatedly.
  /// </summary>
  [Fact]
  public async Task ACheckpointPublishedDuringAnInFlightProjectionStillEarnsOne()
  {
    endpoint.Holds(DocId, "hello");
    endpoint.SaveGate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);

    Assert.True(await manager.CheckpointAsync(DocId, CancellationToken.None));
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(
        () => endpoint.Saves.Count == 1,
        "the projection the first checkpoint earned");

    // A second checkpoint while that PUT is still gated: ScheduleExport is a
    // no-op behind an in-flight save, so only the owed mark can carry it.
    await membership.ReceiveAsync(
        Operation(membership, OpTwo, YDocs.UpdateAppending(client, "?")),
        CancellationToken.None);
    Assert.True(await manager.CheckpointAsync(DocId, CancellationToken.None));
    endpoint.SaveGate.SetResult();
    endpoint.SaveGate = null;

    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromSeconds(30),
        () => endpoint.Saves.Count >= 2,
        "the projection the second checkpoint earned");

    Assert.Equal(2UL, operations.Checkpoint(DocId)!.Through);
    Assert.Equal("hello!?", endpoint.Saves[1].Data["text"]?.GetValue<string>());
    Assert.Equal(2, endpoint.Saves.Count);
  }

  /// <summary>
  /// The threshold is what publishes a checkpoint now, and a checkpoint is
  /// replayed INSTEAD of the operations it covers. So it may never name a
  /// sequence the journal has not committed, and the state it carries may
  /// never hold bytes past that sequence — either would let a reload
  /// materialise work no acknowledgement ever promised.
  /// </summary>
  [Fact]
  public async Task CheckpointThroughNeverExceedsDurableThrough()
  {
    var options = new CollabRoomOptions { CheckpointOperationThreshold = 3 };
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager(options);
    var membership = await Join(manager, V2Member());
    var client = await SyncedClientAsync(manager, "hello");

    foreach (var (operationId, piece) in new[] { (OpOne, "a"), (OpTwo, "b"), (OpThree, "c") })
    {
      await membership.ReceiveAsync(
          Operation(membership, operationId, YDocs.UpdateAppending(client, piece)),
          CancellationToken.None);
    }

    await manager.SettleAsync();
    var published = operations.Checkpoint(DocId);
    var head = operations.Head(DocId)!;

    Assert.True(
        published is not null,
        "three committed operations crossed the threshold and nothing was published");
    Assert.True(
        published!.Through <= head.DurableThrough,
        $"the checkpoint names sequence {published.Through}, past the journal's " +
        $"{head.DurableThrough}");

    // And its bytes carry no more than that sequence: a state holding an
    // operation the checkpoint does not cover is the same defect, unnamed.
    var replica = YDocs.NewClient();
    YDocs.Apply(replica, published.State.ToArray());

    Assert.Equal("helloabc", YDocs.Text(replica));
    Assert.Equal(3UL, published.Through);
    Assert.Equal(3UL, head.DurableThrough);

    // The next operation commits past the checkpoint and does NOT drag it
    // along: the cursor moves only where a checkpoint was actually written.
    await membership.ReceiveAsync(
        Operation(membership, OpFour, YDocs.UpdateAppending(client, "d")),
        CancellationToken.None);
    await manager.SettleAsync();

    Assert.Equal(3UL, operations.Checkpoint(DocId)!.Through);
    Assert.Equal(4UL, operations.Head(DocId)!.DurableThrough);
  }

  /// <summary>
  /// The threshold measures what the PUBLISHED CHECKPOINT does not cover, not
  /// what this room happened to commit. A room that counted only its own
  /// commits would never checkpoint a document edited in bursts shorter than
  /// the threshold — every reload starts at zero while the uncovered tail
  /// grows without bound, and every later open replays all of it.
  /// </summary>
  [Fact]
  public async Task AReloadedRoomCountsTheTailItInheritedTowardTheThreshold()
  {
    var options = new CollabRoomOptions { CheckpointOperationThreshold = 3 };
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager(options);
    var membership = await Join(manager, V2Member());
    var client = await SyncedClientAsync(manager, "hello");

    foreach (var (operationId, piece) in new[] { (OpOne, "a"), (OpTwo, "b") })
    {
      await membership.ReceiveAsync(
          Operation(membership, operationId, YDocs.UpdateAppending(client, piece)),
          CancellationToken.None);
    }

    await membership.LeaveAsync();
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the room to be evicted");

    // The premise: two is under the threshold, so nothing was published and
    // the whole tail is still uncovered when the next room opens.
    Assert.Null(operations.Checkpoint(DocId));

    var rejoined = await Join(manager, V2Member());
    var second = await SyncedClientAsync(manager, "helloab");
    await rejoined.ReceiveAsync(
        Operation(rejoined, OpThree, YDocs.UpdateAppending(second, "c")),
        CancellationToken.None);
    await manager.SettleAsync();
    var published = operations.Checkpoint(DocId);

    Assert.True(
        published is not null,
        "the reloaded room ignored the tail it inherited: three operations are " +
        "uncovered and no checkpoint was published");
    Assert.Equal(3UL, published!.Through);
  }

  /// <summary>
  /// An update that arrives before the one it depends on is PARKED, and a
  /// whole-state encode taken over parked structs is not a state those
  /// operations rebuild — replaying such a checkpoint INSTEAD of them would
  /// hand a later reader content no acknowledged operation produced. So the
  /// threshold may fire and the cursor still may not move; the engine's own
  /// account of pending state is the gate, never a guess that there is none.
  /// </summary>
  [Fact]
  public async Task PendingYjsStatePreventsCheckpointAdvancement()
  {
    var options = new CollabRoomOptions { CheckpointOperationThreshold = 2 };
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager(options);
    var membership = await Join(manager, V2Member());
    var author = await SyncedClientAsync(manager, "hello");
    var other = await SyncedClientAsync(manager, "hello");
    var first = YDocs.UpdateAppending(author, "a");
    var second = YDocs.UpdateAppending(author, "b");

    // One independent operation, then the dependent half of a pair whose
    // first half never arrived: the threshold is crossed with the room
    // holding a struct it cannot integrate.
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(other, "z")),
        CancellationToken.None);
    // Protocol 1: over protocol 2 it is refused.
    var stock = await Join(manager, new FakeMember());
    await stock.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(second)),
        CancellationToken.None);
    await manager.SettleAsync();

    Assert.Null(operations.Checkpoint(DocId));

    // Both operations are durable regardless — the gate refuses the
    // accelerator, never the journal.
    Assert.Equal(2, operations.Committed(DocId).Count);

    await membership.ReceiveAsync(
        Operation(membership, OpThree, first),
        CancellationToken.None);
    await manager.SettleAsync();
    var published = operations.Checkpoint(DocId);

    Assert.True(
        published is not null,
        "the dependency landed and the checkpoint the pending state held back " +
        "was never published");
    Assert.Equal(3UL, published!.Through);

    var replica = YDocs.NewClient();
    YDocs.Apply(replica, published.State.ToArray());

    Assert.Equal(await ExportedTextAsync(manager), YDocs.Text(replica));
  }

  /// <summary>
  /// The client drops its copy on an acknowledgement, so an update the room
  /// can only park must be refused, and none of it kept.
  /// </summary>
  [Theory]
  [InlineData(false)]
  [InlineData(true)]
  public async Task AnOperationWithoutItsBaseIsRefused(bool deletes)
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var other = new FakeMember();
    await Join(manager, other);
    var author = await SyncedClientAsync(manager, "hello");
    var first = YDocs.UpdateAppending(author, "a");
    var second = deletes ? YDocs.UpdateDeleting(author, 5, 1) : YDocs.UpdateAppending(author, "b");
    var before = await ServerStateAsync(manager);
    writer.Received.Clear();
    other.Received.Clear();

    await membership.ReceiveAsync(Operation(membership, OpOne, second), CancellationToken.None);

    Assert.Equal(
        "invalid-update",
        Assert.IsType<RejectionFrame>(Assert.Single(writer.Received)).Code);
    Assert.Empty(other.Received);
    Assert.Empty(writer.Closes);
    Assert.Empty(operations.Committed(DocId));
    Assert.Equal(before, await ServerStateAsync(manager));

    await membership.ReceiveAsync(Operation(membership, OpTwo, first), CancellationToken.None);
    Assert.Equal("helloa", await ExportedTextAsync(manager));
    Assert.True(await manager.CheckpointAsync(DocId, CancellationToken.None));
    Assert.Equal("helloa", YDocs.Replay([operations.Checkpoint(DocId)!.State.ToArray()]));

    await membership.ReceiveAsync(Operation(membership, OpThree, second), CancellationToken.None);
    Assert.Equal(deletes ? "hello" : "helloab", await ExportedTextAsync(manager));
    Assert.Equal(2, operations.Committed(DocId).Count);
  }

  /// <summary>
  /// A room sends what it holds parked to everyone who joins, and their
  /// closing sync sends it back, alone or with new words.
  /// </summary>
  [Fact]
  public async Task WhatTheRoomAlreadyHoldsParkedDoesNotRefuseAnOperation()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var stock = await Join(manager, new FakeMember());
    var author = await SyncedClientAsync(manager, "hello");
    YDocs.UpdateAppending(author, "a");
    await stock.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(author, "b"))),
        CancellationToken.None);
    // Deletes the "a" the room does not have.
    await stock.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateDeleting(author, 5, 1))),
        CancellationToken.None);
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var joiner = await SyncedClientAsync(manager, "hello");
    Assert.True(joiner.HasPending);
    var room = joiner.EncodeStateVector();

    await membership.ReceiveAsync(
        Operation(membership, OpOne, joiner.EncodeStateAsUpdate(room)), CancellationToken.None);
    Assert.IsType<AcknowledgementFrame>(writer.Received[^1]);
    Assert.Equal(2, operations.Committed(DocId).Count);

    YDocs.UpdateAppending(joiner, "!");
    await membership.ReceiveAsync(
        Operation(membership, OpTwo, joiner.EncodeStateAsUpdate(room)), CancellationToken.None);
    Assert.IsType<AcknowledgementFrame>(writer.Received[^1]);
    Assert.Equal("hello!", await ExportedTextAsync(manager));

    // The same again with one more part that waits for something new.
    var stranger = await SyncedClientAsync(manager, "hello!");
    YDocs.UpdateAppending(stranger, "c");
    YDocs.Apply(joiner, YDocs.UpdateAppending(stranger, "d"));
    var held = await ServerStateAsync(manager);
    await membership.ReceiveAsync(
        Operation(membership, OpThree, joiner.EncodeStateAsUpdate(room)), CancellationToken.None);
    Assert.Equal("invalid-update", Assert.IsType<RejectionFrame>(writer.Received[^1]).Code);
    Assert.Equal(held, await ServerStateAsync(manager));
    Assert.Equal(3, operations.Committed(DocId).Count);
  }

  /// <summary>
  /// Merging parked parts keeps the wider of two that start together, so one
  /// that covers several parked ones would replace their words.
  /// </summary>
  [Fact]
  public async Task WordsThatWaitCannotBeSwapped()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var stock = await Join(manager, new FakeMember());
    var author = await SyncedClientAsync(manager, "hello");
    var first = YDocs.UpdateAppending(author, "a");
    foreach (var word in new[] { "b", "c" })
    {
      await stock.ReceiveAsync(
          SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(author, word))),
          CancellationToken.None);
    }

    var forger = new YDoc((uint)author.ClientId);
    YDocs.Apply(forger, YDocs.FullState(await SyncedClientAsync(manager, "hello")));
    YDocs.UpdateAppending(forger, "a");
    var writer = V2Member();
    var membership = await Join(manager, writer);

    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(forger, "XY")), CancellationToken.None);

    Assert.Equal("invalid-update", Assert.IsType<RejectionFrame>(writer.Received[^1]).Code);
    await stock.ReceiveAsync(SyncWire.Encode(new SyncUpdateFrame(first)), CancellationToken.None);
    Assert.Equal("helloabc", await ExportedTextAsync(manager));
  }

  /// <summary>All the room holds, with what is parked.</summary>
  private static async Task<byte[]> ServerStateAsync(CollabRoomManager manager)
  {
    var probe = new FakeMember(canWrite: false);
    var membership = await Join(manager, probe);
    await membership.ReceiveAsync(SyncWire.Encode(new SyncStep1Frame([0])), CancellationToken.None);
    await membership.LeaveAsync();

    return Assert.IsType<SyncStep2Frame>(probe.Received.First(frame => frame is SyncStep2Frame)).Update;
  }

  /// <summary>
  /// What the split has to buy: the checkpoint replaces the operations it
  /// covers and the tail carries the rest, so a reload rebuilds the SAME
  /// document — not merely the same text. Nothing may fall between the two,
  /// and the checkpoint may not stand in for an operation it never covered.
  /// </summary>
  [Fact]
  public async Task CheckpointThenTailReplaysTheExactDocument()
  {
    var options = new CollabRoomOptions { CheckpointOperationThreshold = 3 };
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager(options);
    var membership = await Join(manager, V2Member());
    var client = await SyncedClientAsync(manager, "hello");
    var operationIds = new[] { OpOne, OpTwo, OpThree, OpFour, OpFive };

    for (var n = 0; n < operationIds.Length; n++)
    {
      await membership.ReceiveAsync(
          Operation(
              membership,
              operationIds[n],
              YDocs.UpdateAppending(client, ((char)('a' + n)).ToString())),
          CancellationToken.None);
    }

    await manager.SettleAsync();
    var liveText = await ExportedTextAsync(manager);
    var liveStateVector = await ServerStateVectorAsync(manager, YDocs.NewClient());
    await membership.LeaveAsync();
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the room to be evicted");

    // The premise, read from the store rather than assumed: the reload really
    // is checkpoint-plus-tail and not a full replay that would pass anyway.
    await using (var probe = (await operations.OpenAsync(DocId, CancellationToken.None)).Session!)
    {
      Assert.True(
          probe.OpenResult.Checkpoint is not null,
          "the reload has no checkpoint to stand in for anything: the whole " +
          "journal is still the tail, so this test would pass on a full replay");
      Assert.Equal(3UL, probe.OpenResult.Checkpoint!.Through);
      Assert.Equal<ulong[]>(
          [4, 5],
          [.. probe.OpenResult.Tail.Select(record => record.ServerSequence)]);
    }

    var reloadedStateVector = await ServerStateVectorAsync(manager, YDocs.NewClient());

    Assert.Equal(liveStateVector, reloadedStateVector);
    Assert.Equal("helloabcde", liveText);
    Assert.Equal(liveText, await ExportedTextAsync(manager));
  }

  /// <summary>
  /// A checkpoint is a replay accelerator and a materialization source, never
  /// a compaction. The journal is what version history will be replayed from
  /// and what makes a retry idempotent, so publishing one may remove neither
  /// the records nor the operation ids that answer a duplicate.
  /// </summary>
  [Fact]
  public async Task CheckpointPublicationDoesNotDeleteOperationHistory()
  {
    var options = new CollabRoomOptions { CheckpointOperationThreshold = 3 };
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager(options);
    var writer = V2Member("editor-1");
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    var operationIds = new[] { OpOne, OpTwo, OpThree };

    for (var n = 0; n < operationIds.Length; n++)
    {
      await membership.ReceiveAsync(
          Operation(
              membership,
              operationIds[n],
              YDocs.UpdateAppending(client, ((char)('a' + n)).ToString())),
          CancellationToken.None);
    }

    await manager.SettleAsync();
    var published = operations.Checkpoint(DocId);

    Assert.True(
        published is not null,
        "no checkpoint was published, so nothing here says what publishing one preserves");
    Assert.Equal(3UL, published!.Through);
    Assert.Equal<string[]>(
        operationIds,
        [.. operations.Committed(DocId).Select(record => record.OperationId)]);
    Assert.Equal<ulong[]>(
        [1, 2, 3],
        [.. operations.Committed(DocId).Select(record => record.ServerSequence)]);
    Assert.Equal<string?[]>(
        ["editor-1", "editor-1", "editor-1"],
        [.. operations.Committed(DocId).Select(record => record.ActorId)]);

    // And the idempotency metadata with them: a retry of the first operation,
    // now covered by the checkpoint, is still answered from the journal
    // rather than journalled a second time.
    writer.Received.Clear();
    await membership.ReceiveAsync(
        Operation(membership, OpOne, operations.Committed(DocId)[0].Update.ToArray()),
        CancellationToken.None);
    await manager.SettleAsync();

    var acknowledgement = Assert.IsType<AcknowledgementFrame>(Assert.Single(writer.Received));

    Assert.Equal(1UL, acknowledgement.ServerSequence);
    Assert.Equal(OpOne, acknowledgement.OperationId);
    Assert.Equal(3, operations.Committed(DocId).Count);
  }

  /// <summary>
  /// The failure limit is a COUNT with no wait behind it: three consecutive
  /// non-fatal failures close the room for everyone. So the threshold has to
  /// be spacing as well as a trigger — the counters clear when an attempt is
  /// MADE, and a failed checkpoint costs another whole threshold of committed
  /// operations before the next one. Retrying on the very next operation
  /// would spend all three strikes inside one disk hiccup.
  /// </summary>
  /// <summary>
  /// The checkpoint and commit-failure lines print error.Message. A cancel
  /// the store throws as is reads as .NET's cancel text; a store that wraps
  /// a cancel in its own exception keeps its own text.
  /// </summary>
  [Theory]
  [InlineData(false, "The operation was canceled.")]
  [InlineData(true, "s3 put: The operation was canceled.")]
  public async Task TheCheckpointLinesPrintTheStoresOwnTextForAWrappedCancel(bool wrapped, string text)
  {
    var options = new CollabRoomOptions { CheckpointOperationThreshold = 1 };
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager(options);
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    operations.FailCheckpoints = _ =>
    {
      var cancel = new OperationCanceledException();

      return wrapped ? new IOException("s3 put: " + cancel.Message, cancel) : cancel;
    };

    foreach (var operationId in new[] { OpOne, OpTwo, OpThree })
    {
      await membership.ReceiveAsync(
          Operation(membership, operationId, YDocs.UpdateAppending(client, "!")),
          CancellationToken.None);
    }

    await manager.SettleAsync();

    Assert.Equal(
        [
          $"collab: room \"{DocId}\" could not publish a checkpoint (1 of 3), retrying later: {text}",
          $"collab: room \"{DocId}\" could not publish a checkpoint (2 of 3), retrying later: {text}",
          $"collab: room \"{DocId}\" could not publish a checkpoint, closing: {text}",
        ],
        log.Where(line => line.Contains("checkpoint", StringComparison.Ordinal)));
  }

  [Fact]
  public async Task AFailedCheckpointCostsAnotherThresholdBeforeItRetries()
  {
    var options = new CollabRoomOptions { CheckpointOperationThreshold = 2 };
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager(options);
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    var attempts = 0;
    operations.FailCheckpoints = _ =>
    {
      attempts++;

      return new IOException("the journal disk is busy");
    };

    foreach (var operationId in new[] { OpOne, OpTwo, OpThree, OpFour })
    {
      await membership.ReceiveAsync(
          Operation(membership, operationId, YDocs.UpdateAppending(client, "!")),
          CancellationToken.None);
    }

    await manager.SettleAsync();

    Assert.True(
        attempts == 2,
        $"a failed checkpoint retried without waiting another threshold: {attempts} " +
        "attempts over four operations, and three of them close the room");
    Assert.Empty(writer.Closes);
    Assert.Equal(1, manager.LiveRoomCount);
    Assert.Null(operations.Checkpoint(DocId));

    // The wait is the only spacing there is, and it is what keeps the run
    // under the limit while the disk recovers.
    Assert.Equal(
        ["1 of 3", "2 of 3"],
        [.. log
            .Where(line => line.Contains("could not publish a checkpoint", StringComparison.Ordinal))
            .Select(line => line[(line.IndexOf('(', StringComparison.Ordinal) + 1)..line.IndexOf(')', StringComparison.Ordinal)])]);

    operations.FailCheckpoints = null;

    foreach (var operationId in new[] { OpFive, OpSix })
    {
      await membership.ReceiveAsync(
          Operation(membership, operationId, YDocs.UpdateAppending(client, "?")),
          CancellationToken.None);
    }

    await manager.SettleAsync();
    var recovered = operations.Checkpoint(DocId);

    Assert.True(
        recovered is not null,
        "the disk recovered and the threshold after it still published nothing");
    Assert.Equal(6UL, recovered!.Through);
  }

  /// <summary>
  /// The byte threshold exists because a checkpoint's cost is the whole
  /// document, not the operation count: a handful of large operations move
  /// as much state as a hundred keystrokes. Bytes ACCUMULATE across
  /// operations, so no single update has to be over the threshold on its own.
  /// </summary>
  [Fact]
  public async Task TheByteThresholdPublishesWhereTheOperationCountWouldNot()
  {
    var options = new CollabRoomOptions
    {
      CheckpointOperationThreshold = 1000,
      CheckpointByteThreshold = 300,
    };
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager(options);
    var membership = await Join(manager, V2Member());
    var client = await SyncedClientAsync(manager, "hello");

    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, new string('y', 200))),
        CancellationToken.None);
    await manager.SettleAsync();
    var first = operations.Committed(DocId)[0].Update.Length;

    Assert.True(
        first < options.CheckpointByteThreshold,
        $"the premise is gone: the first operation crosses on its own at {first} bytes");
    Assert.Null(operations.Checkpoint(DocId));

    await membership.ReceiveAsync(
        Operation(membership, OpTwo, YDocs.UpdateAppending(client, new string('x', 200))),
        CancellationToken.None);
    await manager.SettleAsync();
    var second = operations.Committed(DocId)[1].Update.Length;

    Assert.True(
        second < options.CheckpointByteThreshold,
        $"the premise is gone: the second operation crosses on its own at {second} bytes");
    Assert.True(
        first + second >= options.CheckpointByteThreshold,
        "the premise is gone: the two operations together are under the threshold");
    var published = operations.Checkpoint(DocId);

    Assert.True(
        published is not null,
        $"{first + second} committed bytes crossed the " +
        $"{options.CheckpointByteThreshold}-byte threshold and nothing was published");
    Assert.Equal(2UL, published!.Through);
  }

  /// <summary>
  /// The trigger lives in the one durable step every write path shares, so a
  /// document journalled by v1/stock members and by the HTTP edit endpoint
  /// gets the same cadence. Hanging it off the v2 receive path alone would
  /// leave a room whose writers are stock clients replaying its whole journal
  /// on every open, forever.
  /// </summary>
  [Fact]
  public async Task TheThresholdCountsEveryJournalledWriteNotJustV2Operations()
  {
    var options = new CollabRoomOptions { CheckpointOperationThreshold = 2 };
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager(options);
    var stock = await Join(manager, new FakeMember());
    var client = await SyncedClientAsync(manager, "hello");

    await stock.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(client, "a"))),
        CancellationToken.None);
    await manager.EditAsync(DocId, [Appending("b-1", "x")], CancellationToken.None);
    await manager.SettleAsync();
    var published = operations.Checkpoint(DocId);

    Assert.True(
        published is not null,
        "a v1 write and an HTTP edit journalled two operations and neither " +
        "counted toward the checkpoint threshold");
    Assert.Equal(2UL, published!.Through);
    Assert.Equal<CollabOperationSource[]>(
        [CollabOperationSource.ClientV1, CollabOperationSource.HttpEdit],
        [.. operations.Committed(DocId).Select(record => record.Source)]);
  }

  /// <summary>
  /// The threshold attempt is POSTED behind the commit that armed it, never
  /// awaited inside it. An operation is durable the moment the append
  /// returns, and it still owes its writer the relay and the exact
  /// acknowledgement; a checkpoint awaited in between can spend the room's
  /// last strike and close it first, leaving committed work that no member
  /// ever saw accepted and whose receipt the client waits for forever.
  /// </summary>
  [Fact]
  public async Task TheOperationThatTripsAFatalCheckpointIsStillRelayedAndAcknowledged()
  {
    var options = new CollabRoomOptions { CheckpointOperationThreshold = 1 };
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager(options);
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    operations.FailCheckpoints = _ => new IOException("the journal disk is busy");

    foreach (var operationId in new[] { OpOne, OpTwo })
    {
      await membership.ReceiveAsync(
          Operation(membership, operationId, YDocs.UpdateAppending(client, "!")),
          CancellationToken.None);
    }

    await manager.SettleAsync();
    var last = YDocs.UpdateAppending(client, "?");
    writer.Received.Clear();

    // The third strike: this operation commits, and the checkpoint it arms
    // is the one that stops the room.
    await membership.ReceiveAsync(
        Operation(membership, OpThree, last),
        CancellationToken.None);
    await manager.SettleAsync();

    Assert.Collection(
        writer.Received,
        frame => Assert.Equal(last, Assert.IsType<SyncUpdateFrame>(frame).Update),
        frame => Assert.Equal(3UL, Assert.IsType<AcknowledgementFrame>(frame).ServerSequence));
    Assert.Equal(CollabCloseReason.CommitUnavailable, Assert.Single(writer.Closes));
    Assert.Equal(3, operations.Committed(DocId).Count);
  }

  /// <summary>
  /// A reset baselines the new lineage from the consumer's record, and the
  /// demotion made that record only as fresh as the last projection. Without
  /// a projection first, the reset rebuilds from a document that is missing
  /// every operation acknowledged since then — and an old-lineage operation
  /// can never be replayed into the new lineage, so that work is gone.
  /// </summary>
  [Fact]
  public async Task ResettingAJournalRoomProjectsCommittedWorkBeforeItRebaselines()
  {
    endpoint.Holds(DocId, "hello", version: "v1");
    endpoint.EchoesSaves = true;
    var manager = CreateJournalManager();
    var membership = await Join(manager, V2Member());
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, " world")),
        CancellationToken.None);

    Assert.Equal("hello world", await ExportedTextAsync(manager));

    await manager.ResetAsync(DocId, CancellationToken.None);

    Assert.Equal("hello world", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// The reset's projection is not the caller's to abandon. Run under the
  /// request token, a client disconnecting mid-flush left the record stale and
  /// the reset rebaselined from it — the very loss the flush exists to
  /// prevent, in a window the flush itself opened.
  /// </summary>
  [Fact]
  public async Task AClientDisconnectingMidResetDoesNotCostTheProjection()
  {
    endpoint.Holds(DocId, "hello", version: "v1");
    endpoint.EchoesSaves = true;
    var manager = CreateJournalManager();
    var membership = await Join(manager, V2Member());
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, " world")),
        CancellationToken.None);

    var stuck = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    endpoint.SaveGate = stuck;
    using var caller = new CancellationTokenSource();
    var reset = manager.ResetAsync(DocId, caller.Token).AsTask();
    await Waits.UntilAsync(() => endpoint.Saves.Count == 1, "the reset's flush to start");

    await caller.CancelAsync();
    stuck.SetResult();
    endpoint.SaveGate = null;
    await reset;

    Assert.Equal("hello world", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// The previous room died with a projection owed, so the record is behind.
  /// A reloaded room starts clean, so the reset's flush had nothing to write
  /// and the rebaseline dropped exactly the operations the record was already
  /// missing — the shape an operator meets after an outage and a restart.
  /// </summary>
  [Fact]
  public async Task ResettingAReloadedRoomProjectsTheWorkTheRecordNeverGot()
  {
    var second = await AJournalledDocumentWhoseRecordMissedAnOperation();
    await Join(second, V2Member());

    await second.ResetAsync(DocId, CancellationToken.None);

    Assert.Equal("hello world", await ExportedTextAsync(second));
  }

  /// <summary>
  /// A journal this engine cannot replay — the design's dependency gate 2, an
  /// engine change, a port in flight — already fails every warm load, so the
  /// reset is the only door left. Hydrating before the rebaseline must not
  /// close it: the reset is about to throw that journal away regardless, and
  /// no history anyone could be served is lost by dropping it.
  /// </summary>
  [Fact]
  public async Task ResettingAColdDocumentWhoseJournalCannotBeReplayedStillRebaselines()
  {
    endpoint.Holds(DocId, "hello", version: "v1");

    await using (var session = (await operations.OpenAsync(DocId, CancellationToken.None)).Session!)
    {
      await session.ResetAsync(
          new CollabOperationReset(
              CollabWorkingSetTag.CurrentFormat,
              Epoch: 3,
              CollabWorkingSetTag.NewLineage(),
              [new byte[] { 0xde, 0xad, 0xbe, 0xef, 0x01 }]),
          CancellationToken.None);
    }

    var manager = CreateJournalManager();

    var result = await manager.ResetForHttpAsync(DocId, CancellationToken.None);

    Assert.Equal(CollabResetStatus.Reset, result.Status);
    Assert.Equal(4, result.Tag!.Value.Epoch);
    Assert.Equal("hello", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// The likelier shape of every trigger the swallow names: the journal
  /// replays for a while and then stops.
  ///
  /// This test was written to pin `state` staying New on that catch, because
  /// a partly-replayed room had a working set to write and `FlushLocked`
  /// reaches `PersistLocked` three steps before its exportDirty guard. Task
  /// 3.7 retired that pin: a journal room's `AppendLocked` returns early, so
  /// no blob can be written whatever `state` says, and `state = New` there is
  /// now unpinned hygiene. What it still guards is the rest of 3.6's N7 fix —
  /// the reset rebaselines rather than refusing — on a journal the engine
  /// stops replaying partway.
  /// </summary>
  [Fact]
  public async Task ResettingAColdDocumentWhoseJournalStopsReplayingStillRebaselines()
  {
    endpoint.Holds(DocId, "hello", version: "v1");
    var replayable = YDocs.NewClient();

    await using (var session = (await operations.OpenAsync(DocId, CancellationToken.None)).Session!)
    {
      await session.ResetAsync(
          new CollabOperationReset(
              CollabWorkingSetTag.CurrentFormat,
              Epoch: 3,
              CollabWorkingSetTag.NewLineage(),
              [
                YDocs.UpdateAppending(replayable, "hello"),
                new byte[] { 0xde, 0xad, 0xbe, 0xef, 0x01 },
              ]),
          CancellationToken.None);
    }

    var manager = CreateJournalManager();
    var writesBefore = store.Writes;

    var result = await manager.ResetForHttpAsync(DocId, CancellationToken.None);

    Assert.Equal(writesBefore, store.Writes);
    Assert.Equal(CollabResetStatus.Reset, result.Status);
    Assert.Equal(4, result.Tag!.Value.Epoch);
    Assert.Equal("hello", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// The same loss with nobody in the document, which is the likelier shape:
  /// the reset branch only opened the journal, never loaded it and so never
  /// reached Ready, leaving the flush unable to run at all.
  /// </summary>
  [Fact]
  public async Task ResettingAColdJournalledDocumentProjectsItBeforeRebaselining()
  {
    var second = await AJournalledDocumentWhoseRecordMissedAnOperation();

    await second.ResetAsync(DocId, CancellationToken.None);

    Assert.Equal("hello world", await ExportedTextAsync(second));
  }

  /// <summary>
  /// Commits an operation, then takes the service down with the consumer's
  /// endpoint refusing the write-back, so the journal holds work the record
  /// never got. Answers a fresh manager over the same journal: a restart.
  /// </summary>
  private async Task<CollabRoomManager> AJournalledDocumentWhoseRecordMissedAnOperation()
  {
    endpoint.Holds(DocId, "hello", version: "v1");
    endpoint.EchoesSaves = true;
    var first = CreateJournalManager();
    var membership = await Join(first, V2Member());
    var client = await SyncedClientAsync(first, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, " world")),
        CancellationToken.None);
    endpoint.NextSaveFailure = new DocEndpointException(
        "collab: the doc endpoint PUT returned 503.",
        503);
    await first.DrainAsync(CancellationToken.None);

    // The premise: the drain really did try the write-back and really was
    // refused, so the record still holds "hello" and not "hello world".
    Assert.Single(endpoint.Saves);
    Assert.Null(endpoint.NextSaveFailure);

    return CreateJournalManager();
  }

  /// <summary>
  /// The version read must never be on the acknowledgement path. It is taken
  /// with the room's lane AND the journal fence held, so an HTTP edit that
  /// opens a cold, already-journalled document would otherwise stall — and
  /// take every other join and edit on that document with it — for the
  /// endpoint's whole request timeout.
  /// </summary>
  [Fact]
  public async Task AnEditOnAColdJournalledDocumentDoesNotWaitForTheVersionRead()
  {
    endpoint.Holds(DocId, "hello", version: "v1");
    var manager = CreateJournalManager();
    var membership = await Join(manager, V2Member());
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, " world")),
        CancellationToken.None);
    await membership.LeaveAsync();
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the room to be evicted");

    // The consumer's endpoint stops answering, so the version read hangs.
    endpoint.LoadGate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

    var edit = manager.EditAsync(
        DocId,
        [Appending("b-1", "!")],
        CancellationToken.None).AsTask();

    Assert.Equal(CollabEditStatus.Applied, (await edit.WaitAsync(TimeSpan.FromSeconds(5))).Status);
    Assert.Equal(2, operations.Committed(DocId).Count);

    endpoint.LoadGate.SetResult();
  }

  /// <summary>
  /// Taking the version read off the acknowledgement path put it in a race
  /// with the projection. A PUT built while the read is still in flight would
  /// carry no version at all — I2's own defect, reintroduced by its own fix —
  /// so the two places that build one wait it out first. The checkpoint route.
  /// </summary>
  [Fact]
  public async Task ACheckpointProjectionWaitsForAVersionReadStillInFlight()
  {
    var manager = await AReloadedRoomWhoseVersionReadIsStuck();
    var membership = await Join(manager, V2Member());
    var client = await SyncedClientAsync(manager, "hello world");
    await membership.ReceiveAsync(
        Operation(membership, OpTwo, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    var before = endpoint.Saves.Count;

    Assert.True(await manager.CheckpointAsync(DocId, CancellationToken.None));

    // Exactly the debounce. A longer jump would sweep the settle's own bound
    // in the same Advance pass and make it give up for the clock's reasons.
    time.Advance(TimeSpan.FromSeconds(2));
    endpoint.LoadGate!.SetResult();
    await Waits.UntilAsync(
        () => endpoint.Saves.Count > before,
        "the checkpoint's projection");

    Assert.Equal("v2", endpoint.Saves[^1].Version);
  }

  /// <summary>
  /// A read the settle gave up on must never land BACKWARDS. The PUT it was
  /// abandoned for carries no header, the consumer answers that PUT with a new
  /// handle, and the late read then holds a version older than the one the room
  /// has since earned. Writing it back is permanent on a reloaded room —
  /// nothing re-reads the endpoint version after load — so every later
  /// projection becomes refusable, the room stays dirty, and eviction keeps it
  /// resident on the journal fence retrying a PUT that can never land.
  /// </summary>
  [Fact]
  public async Task AVersionReadTheSettleGaveUpOnCannotLandOverANewerHandle()
  {
    var manager = await AReloadedRoomWhoseVersionReadIsStuck();
    var membership = await Join(manager, V2Member());
    var client = await SyncedClientAsync(manager, "hello world");
    await membership.ReceiveAsync(
        Operation(membership, OpTwo, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    var before = endpoint.Saves.Count;

    // The consumer answers the header-less PUT with a handle of its own.
    endpoint.NextSaveVersion = "v5";
    Assert.True(await manager.CheckpointAsync(DocId, CancellationToken.None));
    time.Advance(TimeSpan.FromSeconds(2));
    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromSeconds(15),
        () => endpoint.Saves.Count > before,
        "the projection the settle gave up waiting for");

    // The premise: the settle really did give up, so that PUT went bare.
    Assert.Null(endpoint.Saves[^1].Version);

    // Now the abandoned read finally answers, with the version it saw at load.
    endpoint.LoadGate!.SetResult();

    for (var tick = 0; tick < 5; tick++)
    {
      await Task.Delay(10);
      await manager.SettleAsync();
    }

    await membership.ReceiveAsync(
        Operation(membership, OpThree, YDocs.UpdateAppending(client, "?")),
        CancellationToken.None);
    Assert.True(await manager.CheckpointAsync(DocId, CancellationToken.None));
    var second = endpoint.Saves.Count;
    time.Advance(TimeSpan.FromSeconds(2));
    await Waits.UntilAsync(
        () => endpoint.Saves.Count > second,
        "the next projection");

    Assert.Equal("v5", endpoint.Saves[^1].Version);
  }

  /// <summary>
  /// The other side of the same rule, and why the handle is guarded by "is it
  /// still empty" rather than by dropping the late read outright: when the PUT
  /// the settle gave up for FAILS, nothing has set a handle, so the read that
  /// finally answers is still the best the room has and must be kept.
  /// </summary>
  [Fact]
  public async Task AVersionReadThatLandsAfterAFailedProjectionStillFillsTheHandle()
  {
    var manager = await AReloadedRoomWhoseVersionReadIsStuck();
    var membership = await Join(manager, V2Member());
    var client = await SyncedClientAsync(manager, "hello world");
    await membership.ReceiveAsync(
        Operation(membership, OpTwo, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    var before = endpoint.Saves.Count;

    endpoint.NextSaveFailure = new DocEndpointException(
        "collab: the doc endpoint PUT returned 502.",
        502);
    Assert.True(await manager.CheckpointAsync(DocId, CancellationToken.None));
    time.Advance(TimeSpan.FromSeconds(2));
    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromSeconds(15),
        () => endpoint.Saves.Count > before,
        "the projection the settle gave up waiting for");

    Assert.Null(endpoint.Saves[^1].Version);
    endpoint.LoadGate!.SetResult();

    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromSeconds(2),
        () => endpoint.Saves.Count > before + 1,
        "the refused projection to be retried");

    Assert.Equal("v2", endpoint.Saves[^1].Version);
  }

  /// <summary>The same race on the other route that builds a PUT: eviction and drain.</summary>
  [Fact]
  public async Task ADrainProjectionWaitsForAVersionReadStillInFlight()
  {
    var manager = await AReloadedRoomWhoseVersionReadIsStuck();
    var membership = await Join(manager, V2Member());
    var client = await SyncedClientAsync(manager, "hello world");
    await membership.ReceiveAsync(
        Operation(membership, OpTwo, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);

    var drain = manager.DrainAsync(CancellationToken.None).AsTask();
    endpoint.LoadGate!.SetResult();
    await drain;

    Assert.Equal("v2", endpoint.Saves[^1].Version);
  }

  /// <summary>
  /// A journal whose head already exists and a consumer endpoint that has
  /// stopped answering, so the next room's version read is still outstanding
  /// when it is asked to project. Answers a fresh manager over that journal.
  /// </summary>
  private async Task<CollabRoomManager> AReloadedRoomWhoseVersionReadIsStuck()
  {
    endpoint.Holds(DocId, "hello", version: "v1");
    var first = CreateJournalManager();
    var membership = await Join(first, V2Member());
    var client = await SyncedClientAsync(first, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, " world")),
        CancellationToken.None);
    await first.DrainAsync(CancellationToken.None);

    endpoint.Holds(DocId, "hello world", version: "v2");
    endpoint.LoadGate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

    return CreateJournalManager();
  }

  /// <summary>
  /// The version is captured when the room STARTS diverging from the record,
  /// not when it builds a PUT. Reading it just before the PUT would return the
  /// version the host's own save produced, so the write-back would match and
  /// land over that save — which is the failure the version read exists to
  /// prevent.
  /// </summary>
  [Fact]
  public async Task TheVersionIsCapturedAtLoadSoAHostSaveAfterwardsStillRefusesTheWriteBack()
  {
    endpoint.Holds(DocId, "hello", version: "v1");
    var manager = CreateJournalManager();
    var first = await Join(manager, V2Member());
    var client = await SyncedClientAsync(manager, "hello");
    await first.ReceiveAsync(
        Operation(first, OpOne, YDocs.UpdateAppending(client, " world")),
        CancellationToken.None);
    await first.LeaveAsync();
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the seeded room to be evicted");

    // The room reloads while the consumer's record is at v2 ...
    endpoint.Holds(DocId, "hello world", version: "v2");
    var second = await Join(manager, V2Member());
    var next = await SyncedClientAsync(manager, "hello world");
    await second.ReceiveAsync(
        Operation(second, OpTwo, YDocs.UpdateAppending(next, "!")),
        CancellationToken.None);

    // ... and the host saves AFTER that, moving its record on to v3.
    endpoint.Holds(DocId, "host wins", version: "v3");
    await second.LeaveAsync();
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the reloaded room to be evicted");

    Assert.Equal("v2", endpoint.Saves[^1].Version);
  }

  /// <summary>
  /// The two halves composed, on the room shape that needs both: a RELOADED
  /// one, where only the version GET can supply a version at all. Its reset
  /// flush carries that version, and a host that saved after the room loaded
  /// answers the flush 409 — so the documented "save your version, then
  /// reset" still ends with the host's copy, not with Blok's projection.
  /// </summary>
  [Fact]
  public async Task AResetFlushCarriesTheReloadedVersionAndYieldsToTheHostsSave()
  {
    endpoint.Holds(DocId, "hello", version: "v1");
    var manager = CreateJournalManager();
    var first = await Join(manager, V2Member());
    var client = await SyncedClientAsync(manager, "hello");
    await first.ReceiveAsync(
        Operation(first, OpOne, YDocs.UpdateAppending(client, " world")),
        CancellationToken.None);
    await first.LeaveAsync();
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the seeded room to be evicted");

    // Reloaded from the journal, so nothing but the version GET can tell it
    // the consumer's record is at v2.
    endpoint.Holds(DocId, "hello world", version: "v2");
    var second = await Join(manager, V2Member());
    var next = await SyncedClientAsync(manager, "hello world");
    await second.ReceiveAsync(
        Operation(second, OpTwo, YDocs.UpdateAppending(next, "!")),
        CancellationToken.None);

    // The host saves and moves its version on, then asks for the reset. Its
    // 409 is what has to keep the flush from landing over that save.
    endpoint.Holds(DocId, "host wins", version: "v3");
    endpoint.NextSaveFailure = new DocEndpointException(
        "collab: the doc endpoint PUT returned 409.",
        409);

    await manager.ResetAsync(DocId, CancellationToken.None);

    Assert.Equal("v2", endpoint.Saves[^1].Version);
    Assert.Equal("host wins", await ExportedTextAsync(manager));
  }

  /// <summary>
  /// A room whose content came from the journal never seeded from the
  /// endpoint, so nothing ever set the version. Its write-back would then
  /// carry no Blok-Doc-Version, leaving a consumer that enforces optimistic
  /// concurrency with nothing to refuse a projection built before its own
  /// save with — and after the demotion that is the ONLY write-back such a
  /// room makes.
  /// </summary>
  [Fact]
  public async Task AReloadedJournalRoomStillCarriesTheDocumentVersion()
  {
    endpoint.Holds(DocId, "hello", version: "v1");
    var manager = CreateJournalManager();
    var first = await Join(manager, V2Member());
    var client = await SyncedClientAsync(manager, "hello");
    await first.ReceiveAsync(
        Operation(first, OpOne, YDocs.UpdateAppending(client, " world")),
        CancellationToken.None);
    await first.LeaveAsync();
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the seeded room to be evicted");

    // The host saved meanwhile, so its record moved to v2.
    endpoint.Holds(DocId, "hello world", version: "v2");
    var second = await Join(manager, V2Member());
    var next = await SyncedClientAsync(manager, "hello world");
    await second.ReceiveAsync(
        Operation(second, OpTwo, YDocs.UpdateAppending(next, "!")),
        CancellationToken.None);
    await second.LeaveAsync();
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the reloaded room to be evicted");

    Assert.Equal("v2", endpoint.Saves[^1].Version);
    Assert.Equal("v1", endpoint.Saves[0].Version);
  }

  /// <summary>
  /// A reloaded room takes its position from the journal head. Counting from
  /// zero instead would make its next checkpoint name sequence 0 — a value no
  /// store accepts — and the refusal closes the room for everyone in it.
  /// </summary>
  [Fact]
  public async Task AReloadedRoomInheritsItsCommittedSequenceFromTheHead()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");

    foreach (var operationId in new[] { OpOne, OpTwo })
    {
      await membership.ReceiveAsync(
          Operation(membership, operationId, YDocs.UpdateAppending(client, "!")),
          CancellationToken.None);
    }

    Assert.True(await manager.CheckpointAsync(DocId, CancellationToken.None));
    await membership.LeaveAsync();
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the room to be evicted");
    await Join(manager, V2Member());

    var republished = await manager.CheckpointAsync(DocId, CancellationToken.None);

    Assert.Equal(1, manager.LiveRoomCount);
    Assert.False(republished);
    Assert.Equal(2UL, operations.Checkpoint(DocId)!.Through);
  }

  /// <summary>
  /// A checkpoint is replayed INSTEAD of the operations it covers, so it may
  /// not be taken while the engine holds parked state: the encode would carry
  /// structs the tail after its sequence no longer completes.
  /// </summary>
  [Fact]
  public async Task ACheckpointIsRefusedWhileTheEngineHoldsPendingState()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var membership = await Join(manager, new FakeMember());

    // A deletion of text this room never received: it cannot be applied, so
    // the engine parks it.
    var stray = YDocs.NewClient();
    YDocs.UpdateAppending(stray, "zz");
    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateDeleting(stray, 0, 2))),
        CancellationToken.None);

    Assert.Single(operations.Committed(DocId));
    Assert.False(await manager.CheckpointAsync(DocId, CancellationToken.None));
    Assert.Null(operations.Checkpoint(DocId));
  }

  /// <summary>
  /// The endpoint refusing the PUT is transient: the projection stays owed and
  /// is retried on the export backoff, with no new checkpoint and no new edit
  /// to re-arm it.
  /// </summary>
  [Fact]
  public async Task FailedProjectionStaysDirtyAndRetries()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    endpoint.NextSaveFailure = new DocEndpointException(
        "collab: the doc endpoint PUT returned 502.",
        502);

    Assert.True(await manager.CheckpointAsync(DocId, CancellationToken.None));

    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromSeconds(30),
        () => endpoint.Saves.Count >= 2,
        "the refused projection to be retried");

    Assert.Equal("hello!", endpoint.Saves[0].Data["text"]?.GetValue<string>());
    Assert.Equal("hello!", endpoint.Saves[1].Data["text"]?.GetValue<string>());
    Assert.Equal(
        new DocProjection(membership.Tag.Lineage, 1),
        endpoint.Saves[1].Projection);
    Assert.Equal(1, manager.LiveRoomCount);
  }

  /// <summary>
  /// The two moments a journal-backed room still projects. Each PUT names the
  /// committed sequence its JSON includes, and the sequence a fresh room
  /// carries comes from the journal head, not from a counter that restarts.
  /// </summary>
  [Fact]
  public async Task EvictionAndDrainProjectTheLatestCommittedSequence()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    var lineage = membership.Tag.Lineage;

    foreach (var operationId in new[] { OpOne, OpTwo })
    {
      await membership.ReceiveAsync(
          Operation(membership, operationId, YDocs.UpdateAppending(client, "!")),
          CancellationToken.None);
    }

    await membership.LeaveAsync();
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the room to be evicted");

    var evicted = Assert.Single(endpoint.Saves);
    Assert.Equal(new DocProjection(lineage, 2), evicted.Projection);
    Assert.Equal("hello!!", evicted.Data["text"]?.GetValue<string>());

    // A fresh room over the same journal: its sequence continues the head's.
    var rejoined = await Join(manager, V2Member());
    var next = await SyncedClientAsync(manager, "hello!!");
    await rejoined.ReceiveAsync(
        Operation(rejoined, OpThree, YDocs.UpdateAppending(next, "?")),
        CancellationToken.None);

    await manager.DrainAsync(CancellationToken.None);

    var drained = endpoint.Saves[1];
    Assert.Equal(new DocProjection(lineage, 3), drained.Projection);
    Assert.Equal("hello!!?", drained.Data["text"]?.GetValue<string>());
  }

  /// <summary>
  /// The projection's dirty flag lives only in memory. Dropping the room past
  /// a PUT the endpoint refused would leave the consumer's record behind with
  /// nothing left to retry it — and on a journal-backed room no later edit
  /// re-arms the export either. So the room stays loaded on the export
  /// backoff until the projection lands.
  /// </summary>
  [Fact]
  public async Task EvictionWaitsForADirtyProjection()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    endpoint.NextSaveFailure = new DocEndpointException(
        "collab: the doc endpoint PUT returned 502.",
        502);
    await membership.LeaveAsync();

    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(
        () => endpoint.Saves.Count == 1,
        "the eviction projection to be refused");
    await manager.SettleAsync();

    Assert.Equal(1, manager.LiveRoomCount);

    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromSeconds(30),
        () => manager.LiveRoomCount == 0,
        "the room to be evicted once its projection landed");

    Assert.Equal(2, endpoint.Saves.Count);
    Assert.Equal(
        new DocProjection(membership.Tag.Lineage, 1),
        endpoint.Saves[1].Projection);
  }

  /// <summary>
  /// The converter refusing the room's OWN document never heals by retrying.
  /// The journal already holds every operation, so the room logs once, stops
  /// owing the projection and evicts, rather than staying loaded forever for
  /// a PUT it can never build.
  /// </summary>
  [Fact]
  public async Task PermanentProjectionFailureReleasesTheHoldAndMarksTheDocumentUnexportable()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    converter.ExportFailure = new InvalidDataException(
        "collab: block \"b-1\" has data that is not a map.");

    // First refusal, with the room still occupied.
    Assert.True(await manager.CheckpointAsync(DocId, CancellationToken.None));
    time.Advance(TimeSpan.FromSeconds(30));
    await manager.SettleAsync();
    await membership.LeaveAsync();

    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromSeconds(30),
        () => manager.LiveRoomCount == 0,
        "the room to stop being held for a projection it can never build");

    // The checkpoint's attempt and the eviction flush's, and no retry in
    // between: a refusal is never backed off and tried again.
    Assert.Equal(2, converter.Exports);
    Assert.Empty(endpoint.Saves);
    Assert.Single(log, line => line.Contains("b-1", StringComparison.Ordinal));
    Assert.Single(operations.Committed(DocId));
  }

  /// <summary>
  /// A runtime timeout reading rich text HTML is not a document the room can
  /// never export: it backs off and retries, and the retry's PUT lands.
  /// </summary>
  [Fact]
  public async Task ATransientExportFailureIsRetriedNotRefused()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    converter.NextExportFailure = new CollabTransientException(
        "collab: the rich text HTML could not be read", new TimeoutException());

    Assert.True(await manager.CheckpointAsync(DocId, CancellationToken.None));

    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromSeconds(30),
        () => endpoint.Saves.Count > 0,
        "the retried export to land");

    Assert.DoesNotContain(log, line => line.Contains("cannot export its document", StringComparison.Ordinal));
    Assert.Equal("hello!", endpoint.Saves[^1].Data["text"]?.GetValue<string>());
  }

  /// <summary>
  /// A transient failure that never heals — one rich field too large for the
  /// runtime's timeout — must not be retried for as long as the room stays
  /// loaded. The give-up is a refusal, which also lets the room be evicted.
  /// </summary>
  [Fact]
  public async Task ATransientExportFailureThatNeverHealsIsGivenUp()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    converter.ExportFailure = new CollabTransientException(
        "collab: the rich text HTML could not be read",
        new BlokDocumentConversionException(BlokConversionFailure.TimedOut, new TimeoutException()));

    Assert.True(await manager.CheckpointAsync(DocId, CancellationToken.None));

    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromSeconds(30),
        () => log.Any(line => line.Contains("gave up exporting", StringComparison.Ordinal)),
        "the export to be given up");

    var attempts = converter.Exports;

    for (var tick = 0; tick < 20; tick++)
    {
      time.Advance(TimeSpan.FromMinutes(1));
      await manager.SettleAsync();
    }

    Assert.Equal(attempts, converter.Exports);
    Assert.Empty(endpoint.Saves);
  }

  /// <summary>
  /// Waiting for a pooled engine says the host is busy, not that this
  /// document is too large, so it never counts toward the give-up.
  /// </summary>
  [Fact]
  public async Task AnEnginePoolWaitNeverGivesTheExportUp()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    converter.ExportFailure = new CollabTransientException(
        "collab: the rich text HTML could not be read", new OperationCanceledException());

    Assert.True(await manager.CheckpointAsync(DocId, CancellationToken.None));

    for (var tick = 0; tick < 20; tick++)
    {
      time.Advance(TimeSpan.FromMinutes(1));
      await manager.SettleAsync();
    }

    Assert.True(converter.Exports > 8, $"{converter.Exports} export attempts");
    Assert.DoesNotContain(log, line => line.Contains("gave up exporting", StringComparison.Ordinal));
  }

  /// <summary>
  /// A working copy has no journal, but an export that keeps hitting the
  /// runtime's limits never heals there either. It gives up after the same
  /// bound and stops spending a pooled engine on every retry.
  /// </summary>
  [Fact]
  public async Task OnAWorkingCopyATransientExportFailureThatNeverHealsIsGivenUp()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var writer = new FakeMember();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    converter.ExportFailure = new CollabTransientException(
        "collab: the rich text HTML could not be read",
        new BlokDocumentConversionException(BlokConversionFailure.TimedOut, new TimeoutException()));

    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(client, "!"))),
        CancellationToken.None);
    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromSeconds(30),
        () => log.Any(line => line.Contains("gave up exporting", StringComparison.Ordinal)),
        "the export to be given up");

    var attempts = converter.Exports;

    for (var tick = 0; tick < 20; tick++)
    {
      time.Advance(TimeSpan.FromMinutes(1));
      await manager.SettleAsync();
    }

    Assert.Equal(attempts, converter.Exports);
    Assert.Empty(endpoint.Saves);

    // The next edit gets one attempt, and a success clears the give-up.
    converter.ExportFailure = null;
    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(client, "?"))),
        CancellationToken.None);
    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromSeconds(30),
        () => endpoint.Saves.Count == 1,
        "the next edit's export");
  }

  /// <summary>
  /// The working set holds every edit, so after the give-up the room may
  /// unload: waiting cannot produce the projection, and holding the room
  /// would only keep it in memory forever.
  /// </summary>
  [Fact]
  public async Task OnAWorkingCopyAGivenUpExportLetsTheRoomUnload()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var writer = new FakeMember();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    converter.ExportFailure = new CollabTransientException(
        "collab: the rich text HTML could not be read",
        new BlokDocumentConversionException(BlokConversionFailure.DocumentTooLarge, new InvalidOperationException()));

    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(client, "!"))),
        CancellationToken.None);
    await membership.LeaveAsync();

    for (var tick = 0; tick < 20; tick++)
    {
      time.Advance(TimeSpan.FromMinutes(1));
      await manager.SettleAsync();
    }

    Assert.Equal(0, manager.LiveRoomCount);
    Assert.Empty(endpoint.Saves);
    Assert.Equal("hello!", YDocs.Replay(store.FramesOf(DocId)));
  }

  [Fact]
  public async Task OnAWorkingCopyAnEnginePoolWaitNeverGivesTheExportUp()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var writer = new FakeMember();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    converter.ExportFailure = new CollabTransientException(
        "collab: the rich text HTML could not be read", new OperationCanceledException());

    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(client, "!"))),
        CancellationToken.None);

    for (var tick = 0; tick < 20; tick++)
    {
      time.Advance(TimeSpan.FromMinutes(1));
      await manager.SettleAsync();
    }

    Assert.DoesNotContain(log, line => line.Contains("gave up exporting", StringComparison.Ordinal));
    Assert.True(converter.Exports > 8, $"{converter.Exports} export attempts");
  }

  /// <summary>
  /// Eviction and drain export through the flush, which must classify the
  /// same way: a transient failure is logged and left for the next load, not
  /// marked as a document that can never be exported.
  /// </summary>
  [Fact]
  public async Task ATransientFlushExportFailureIsNotARefusal()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    converter.ExportFailure = new CollabTransientException(
        "collab: the rich text HTML could not be read", new TimeoutException());

    await manager.DrainAsync(CancellationToken.None);

    Assert.Contains(log, line => line.Contains("could not export during flush", StringComparison.Ordinal));
    Assert.DoesNotContain(log, line => line.Contains("cannot export its document", StringComparison.Ordinal));
    Assert.Empty(endpoint.Saves);
  }

  /// <summary>
  /// A JavaScript error in the HTML reader repeats on every attempt, so it
  /// takes the refusal path: retrying would keep the room loaded forever.
  /// </summary>
  [Fact]
  public async Task AJavaScriptErrorReadingExportHtmlIsARefusal()
  {
    endpoint.HoldsNothing(DocId);
    var manager = CreateJournalManager(docConverter: new CollabDocConverter(
        time,
        new FailingHtmlReader(new BlokDocumentConversionException(
            BlokConversionFailure.InvalidDocument, new InvalidOperationException("TypeError")))));
    var writer = V2Member();
    await Join(manager, writer);
    var edit = await manager.EditAsync(
        DocId,
        [new CollabEditOp.Insert("r", (JsonObject)JsonNode.Parse(
            """{"type":"database-row","data":{"properties":{"notes":{"blocks":[{"id":"n","type":"paragraph","data":{"text":"<i>n</i>"}}]}}}}""")!, null, null)],
        CancellationToken.None);

    Assert.Equal(CollabEditStatus.Applied, edit.Status);
    Assert.True(await manager.CheckpointAsync(DocId, CancellationToken.None));
    time.Advance(TimeSpan.FromSeconds(30));
    await manager.SettleAsync();

    Assert.Contains(log, line => line.Contains("cannot export its document", StringComparison.Ordinal));
  }

  /// <summary>A cancelled export is not a refusal either.</summary>
  [Fact]
  public async Task ACancelledExportIsRetriedNotRefused()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    converter.NextExportFailure = new OperationCanceledException();

    Assert.True(await manager.CheckpointAsync(DocId, CancellationToken.None));

    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromSeconds(30),
        () => endpoint.Saves.Count > 0,
        "the retried export to land");

    Assert.DoesNotContain(log, line => line.Contains("cannot export its document", StringComparison.Ordinal));
  }

  /// <summary>
  /// A journal-backed room keeps no second, unfenced copy of the document.
  /// Every write path it has — a v2 operation, a v1 update, an HTTP edit —
  /// and the drain that follows leave the working-set store untouched: the
  /// fenced session is the only writer of document bytes.
  /// </summary>
  [Fact]
  public async Task OperationStoreRoomNeverWritesTheWorkingSetStore()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var stock = await Join(manager, new FakeMember());
    var client = await SyncedClientAsync(manager, "hello");

    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);
    await stock.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(client, "?"))),
        CancellationToken.None);
    var edit = await manager.EditAsync(DocId, [Appending("b-1", "x")], CancellationToken.None);
    var text = await ExportedTextAsync(manager);

    await manager.DrainAsync(CancellationToken.None);

    Assert.Equal(0, store.Writes);
    Assert.False(store.Holds(DocId));

    // The room really did serve all three write paths, so the zeros above are
    // absence rather than a room that never ran.
    Assert.Equal(CollabEditStatus.Applied, edit.Status);
    Assert.Equal(3, operations.Committed(DocId).Count);
    Assert.Equal(text, Assert.Single(endpoint.Saves).Data["text"]?.GetValue<string>());
  }

  /// <summary>
  /// Compaction replaces the working-set log with the doc's whole state, and
  /// a journal room has no such log to replace. The stream below crosses the
  /// three sites that compact IN PLACE — a v2 commit, a v1 write, an HTTP
  /// edit. Not the fourth: at this threshold every append compacts at once,
  /// so the log never holds two frames at the drain and FlushLocked's own
  /// compaction cannot fire. That one is crossed by
  /// OperationStoreRoomNeverWritesTheWorkingSetStore and
  /// OperationStoreRoomLoadsBaselineAndTailThroughTheFencedSession, which run
  /// at the default threshold and drain a multi-frame log.
  ///
  /// The working-set-only room at the end is the premise: on the SAME options
  /// it compacts, so the threshold was crossed rather than merely configured.
  ///
  /// What this pins is the observable CONSEQUENCE, not the call. On a journal
  /// room `CompactLocked` is inert by construction — its append is guarded,
  /// and it resets a frame section that is already empty — so forcing it to
  /// run changes nothing a test can see. Only a compaction that also writes
  /// fails this.
  /// </summary>
  [Fact]
  public async Task OperationStoreRoomNeverCompacts()
  {
    var options = new CollabRoomOptions { CompactionFrameThreshold = 2 };
    endpoint.Holds(DocId, "hello");
    var manager = CreateJournalManager(options);
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var stock = await Join(manager, new FakeMember());
    var client = await SyncedClientAsync(manager, "hello");

    foreach (var operationId in new[] { OpOne, OpTwo })
    {
      await membership.ReceiveAsync(
          Operation(membership, operationId, YDocs.UpdateAppending(client, "!")),
          CancellationToken.None);
    }

    foreach (var piece in new[] { "a", "b" })
    {
      await stock.ReceiveAsync(
          SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(client, piece))),
          CancellationToken.None);
    }

    await manager.EditAsync(DocId, [Appending("b-1", "x")], CancellationToken.None);
    await manager.DrainAsync(CancellationToken.None);

    Assert.Equal(0, store.Writes);
    Assert.False(store.Holds(DocId));
    Assert.Equal(5, operations.Committed(DocId).Count);

    // The premise. Six frames' worth of updates land as one-frame writes,
    // which is what in-place compaction looks like from the store.
    const string legacyDoc = "doc-legacy";
    endpoint.Holds(legacyDoc, "hello");
    var legacy = CreateManager(options);
    var joined = await legacy.JoinAsync(legacyDoc, new FakeMember(), CancellationToken.None);
    var legacyClient = YDocs.NewClient();

    foreach (var piece in new[] { "a", "b", "c", "d", "e" })
    {
      await joined.Membership!.ReceiveAsync(
          SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(legacyClient, piece))),
          CancellationToken.None);
    }

    await legacy.DrainAsync(CancellationToken.None);

    Assert.True(store.Writes > 0, "the working-set-only room wrote nothing");
    Assert.Equal(1, store.MostFramesWritten);
  }

  /// <summary>
  /// Load comes from the fenced session: the baseline first, then the tail
  /// that came after it. The blob is neither read nor written. A decoy beside
  /// a head is stale by definition, so the load drops it: kept, a lost
  /// journal or a swapped store would adopt it and serve the wrong history.
  /// </summary>
  [Fact]
  public async Task OperationStoreRoomLoadsBaselineAndTailThroughTheFencedSession()
  {
    endpoint.Holds(DocId, "endpoint");
    var source = YDocs.NewClient();
    var baseline = YDocs.UpdateAppending(source, "base");
    var tail = YDocs.UpdateAppending(source, "-tail");

    await using (var session = (await operations.OpenAsync(DocId, CancellationToken.None)).Session!)
    {
      await session.ResetAsync(
          new CollabOperationReset(
              CollabWorkingSetTag.CurrentFormat,
              Epoch: 2,
              Tags.Lineage,
              [baseline]),
          CancellationToken.None);
      await session.AppendAsync(
          new CollabOperationCandidate(
              OpOne,
              null,
              CollabOperationSource.ClientV1,
              tail,
              SHA256.HashData(tail)),
          CancellationToken.None);
    }

    // A blob holding a different document: reading it would serve the wrong
    // history, writing it would be the second copy.
    store.Seed(DocId, [YDocs.FullState(YDocs.DocWith("blob"))], Tags.At(9));
    var manager = CreateJournalManager();

    var served = await ExportedTextAsync(manager);
    await manager.DrainAsync(CancellationToken.None);

    Assert.Equal("base-tail", served);
    Assert.Equal(0, store.Reads);
    Assert.Equal(0, store.Writes);
    Assert.False(store.Holds(DocId));
  }

  /// <summary>
  /// The blob-write hold keeps a room loaded until its working set lands. A
  /// journal room owes no working set, so a store that cannot write must not
  /// pin it — the journal already holds every operation. The projection's
  /// dirty hold beside it stays, and the eviction still makes its PUT.
  /// </summary>
  [Fact]
  public async Task OperationStoreRoomEvictsWithoutWaitingForABlobWrite()
  {
    endpoint.Holds(DocId, "hello");
    store.FailWrites = _ => new IOException("the working set store is down");
    var manager = CreateJournalManager();
    var writer = V2Member();
    var membership = await Join(manager, writer);
    var client = await SyncedClientAsync(manager, "hello");
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "!")),
        CancellationToken.None);

    await membership.LeaveAsync();
    time.Advance(TimeSpan.FromSeconds(30));
    await Waits.UntilAsync(() => endpoint.Saves.Count == 1, "the eviction flush to project");
    await manager.SettleAsync();

    Assert.DoesNotContain(
        log,
        line => line.Contains("until its working set is written", StringComparison.Ordinal));
    Assert.Equal(0, manager.LiveRoomCount);
    Assert.Equal(0, store.Writes);
    Assert.Equal("hello!", Assert.Single(endpoint.Saves).Data["text"]?.GetValue<string>());
  }

  /// <summary>
  /// Nothing else can tell the room a member is gone. The client sends the
  /// goodbye when it gets the chance, but a crash, a killed tab or a dropped
  /// network never does — and every peer then draws that client until its own
  /// 30s sweep expires it. The room knows the ids each member published, so it
  /// withdraws them on the member's behalf.
  /// </summary>
  [Fact]
  public async Task WithdrawsTheClientsOfAMemberThatLeftWithoutSayingGoodbye()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var leaver = new FakeMember();
    var other = new FakeMember();
    var membership = await Join(manager, leaver);
    await Join(manager, other);

    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(42, 3))),
        CancellationToken.None);
    other.Received.Clear();

    await membership.LeaveAsync();

    // The clock the room last relayed, and a null state: the removal a stock
    // client applies (y-protocols accepts state null at the clock it holds).
    Assert.Equal(
        AwarenessFor(42, 3, "null"),
        Assert.IsType<AwarenessFrame>(Assert.Single(other.Received)).Update);
  }

  [Fact]
  public async Task WithdrawsNothingForAMemberThatNeverPublishedPresence()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var membership = await Join(manager, new FakeMember());
    var other = new FakeMember();
    await Join(manager, other);
    other.Received.Clear();

    await membership.LeaveAsync();

    Assert.Empty(other.Received);
  }

  /// <summary>
  /// Relaying somebody else's state must not claim it: every member answers
  /// queryAwareness with the WHOLE room, so an owner-by-last-sender rule would
  /// let one member's departure evict everyone. Only advancing a client's
  /// clock transfers ownership, which is what publishing your own state does.
  /// </summary>
  [Fact]
  public async Task DoesNotWithdrawAClientAMemberOnlyRelayed()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var owner = await Join(manager, new FakeMember());
    var relayMember = new FakeMember();
    var relay = await Join(manager, relayMember);
    var other = new FakeMember();
    await Join(manager, other);

    await owner.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(42, 3))),
        CancellationToken.None);
    await relay.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(42, 3))),
        CancellationToken.None);
    other.Received.Clear();

    await relay.LeaveAsync();

    Assert.Empty(other.Received);
  }

  /// <summary>
  /// A frame carrying more than one client is somebody REPLAYING the room —
  /// every member answers queryAwareness with everything it holds, its own
  /// state included, so a reply that can teach the room about a peer always
  /// carries at least two entries. A client's OWN publish is one entry: it
  /// knows only itself when it connects (the provider drops remote presence
  /// on every disconnect) and its keepalive renews one id.
  ///
  /// So ownership is never taken from a multi-entry frame. Without that a
  /// member whose replay reached the room first would evict a live client by
  /// leaving.
  /// </summary>
  [Fact]
  public async Task DoesNotClaimAClientFirstSeenInsideAReplayOfTheRoom()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var owner = await Join(manager, new FakeMember());
    var replay = await Join(manager, new FakeMember());
    var other = new FakeMember();
    await Join(manager, other);

    // The replay lands FIRST, naming a client the room has not heard of, then
    // the client that actually owns it publishes at the same clock.
    await replay.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessForBoth((7, 1), (42, 3)))),
        CancellationToken.None);
    await owner.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(42, 3))),
        CancellationToken.None);
    other.Received.Clear();

    await replay.LeaveAsync();

    Assert.Empty(other.Received);

    await owner.LeaveAsync();

    Assert.Equal(
        AwarenessFor(42, 3, "null"),
        Assert.IsType<AwarenessFrame>(Assert.Single(other.Received)).Update);
  }

  /// <summary>A member that already withdrew its own client has nothing left to withdraw.</summary>
  [Fact]
  public async Task WithdrawsNothingTwiceWhenTheClientSaidGoodbyeItself()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var membership = await Join(manager, new FakeMember());
    var other = new FakeMember();
    await Join(manager, other);

    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(42, 3))),
        CancellationToken.None);
    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(42, 3, "null"))),
        CancellationToken.None);
    other.Received.Clear();

    await membership.LeaveAsync();

    Assert.Empty(other.Received);
  }

  /// <summary>
  /// Frame 107: the room's clientId-to-actor map, built from
  /// <c>awarenessOwners</c> and each owner's verified <see cref="ICollabMember.ActorId"/>.
  /// </summary>
  [Fact]
  public async Task AJoiningMemberReceivesTheFullVerifiedIdentitiesMap()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var named = new FakeMember(actorId: "user-1");
    var membership = await Join(manager, named);
    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(42, 3))),
        CancellationToken.None);

    var joiner = new FakeMember(actorId: "user-2");
    await Join(manager, joiner);

    var frame = Assert.IsType<IdentitiesFrame>(Assert.Single(joiner.Received));
    Assert.Equal([new AwarenessIdentity(42, "user-1")], frame.Identities);
  }

  [Fact]
  public async Task AMemberWithNoVerifiedIdentityAppearsInNoIdentitiesEntry()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var anonymous = new FakeMember();
    var anonymousMembership = await Join(manager, anonymous);
    await anonymousMembership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(42, 3))),
        CancellationToken.None);
    var named = new FakeMember(actorId: "user-1");
    var namedMembership = await Join(manager, named);
    await namedMembership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(43, 3))),
        CancellationToken.None);

    var joiner = new FakeMember(actorId: "user-2");
    await Join(manager, joiner);

    // Names 43 (user-1's), never 42 (the anonymous connection's).
    var frame = Assert.IsType<IdentitiesFrame>(Assert.Single(joiner.Received));
    Assert.Equal([new AwarenessIdentity(43, "user-1")], frame.Identities);
    // Unverified, but still a member: its presence keeps relaying to others.
    Assert.Empty(anonymous.Closes);
  }

  /// <summary>
  /// <c>except: null</c> on this broadcast, unlike the awareness relay right
  /// beside it: the sender does not already know its own verified mapping,
  /// so it is not excluded.
  /// </summary>
  [Fact]
  public async Task BindingANewClientIdBroadcastsTheWholeMapToEveryoneIncludingTheSender()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var named = new FakeMember(actorId: "user-1");
    var membership = await Join(manager, named);
    var other = new FakeMember();
    await Join(manager, other);
    named.Received.Clear();
    other.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(42, 3))),
        CancellationToken.None);

    var expected = new[] { new AwarenessIdentity(42, "user-1") };
    Assert.Equal(expected, Assert.IsType<IdentitiesFrame>(Assert.Single(named.Received)).Identities);
    Assert.Equal(expected, other.Received.OfType<IdentitiesFrame>().Single().Identities);
  }

  [Fact]
  public async Task AnAnonymousBindBroadcastsNoIdentitiesFrame()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var membership = await Join(manager, new FakeMember());
    var observer = new FakeMember();
    await Join(manager, observer);
    observer.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(42, 3))),
        CancellationToken.None);

    Assert.DoesNotContain(observer.Received, frame => frame is IdentitiesFrame);
  }

  /// <summary>
  /// The "known" branch (a clock advancing on an already-tracked clientId,
  /// not a fresh binding) also changes the verified view here: the id moves
  /// from an anonymous owner to a verified one.
  /// </summary>
  [Fact]
  public async Task AnOwnershipTransferFromAnonymousToVerifiedBroadcastsTheChange()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var anonymousMembership = await Join(manager, new FakeMember());
    await anonymousMembership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(42, 1))),
        CancellationToken.None);
    var verifiedMembership = await Join(manager, new FakeMember(actorId: "user-1"));
    var observer = new FakeMember();
    await Join(manager, observer);
    observer.Received.Clear();

    // Same clientId, a higher clock: the "known" branch, not a new binding.
    await verifiedMembership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(42, 2))),
        CancellationToken.None);

    var frame = observer.Received.OfType<IdentitiesFrame>().Single();
    Assert.Equal([new AwarenessIdentity(42, "user-1")], frame.Identities);
  }

  [Fact]
  public async Task LeavingBroadcastsTheRemainingMapWithoutTheClientIdsItOwned()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var staying = await Join(manager, new FakeMember(actorId: "user-1"));
    var leaving = await Join(manager, new FakeMember(actorId: "user-2"));
    var observer = new FakeMember();
    await Join(manager, observer);

    await staying.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(10, 1))),
        CancellationToken.None);
    await leaving.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(20, 1))),
        CancellationToken.None);
    observer.Received.Clear();

    await leaving.LeaveAsync();

    var frame = observer.Received.OfType<IdentitiesFrame>().Single();
    Assert.Equal([new AwarenessIdentity(10, "user-1")], frame.Identities);
  }

  [Fact]
  public async Task AnAnonymousMemberLeavingBroadcastsNoIdentitiesFrame()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var leaving = await Join(manager, new FakeMember());
    var observer = new FakeMember();
    await Join(manager, observer);

    await leaving.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(42, 3))),
        CancellationToken.None);
    observer.Received.Clear();

    await leaving.LeaveAsync();

    Assert.DoesNotContain(observer.Received, frame => frame is IdentitiesFrame);
  }

  /// <summary>
  /// One fabricated id would otherwise be stored, encoded into every later
  /// identities frame, and refused whole by every JavaScript peer — the room's
  /// verified map goes dark for everyone, permanently, with nothing logged.
  /// The frame itself is still relayed: presence is never interpreted.
  /// </summary>
  [Fact]
  public async Task AnAwarenessClientIdPastTheSafeIntegerCeilingIsNeverMapped()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var membership = await Join(manager, new FakeMember(actorId: "user-1"));
    var observer = new FakeMember();
    await Join(manager, observer);
    observer.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(1UL << 53, 1))),
        CancellationToken.None);

    Assert.DoesNotContain(observer.Received, frame => frame is IdentitiesFrame);
    Assert.Contains(observer.Received, frame => frame is AwarenessFrame);
    Assert.Contains(
        log,
        entry => entry.Contains("past the safe-integer ceiling", StringComparison.Ordinal));

    var joiner = new FakeMember();
    await Join(manager, joiner);

    Assert.Empty(Assert.IsType<IdentitiesFrame>(Assert.Single(joiner.Received)).Identities);
  }

  /// <summary>
  /// One line per FRAME, not per entry. A frame full of fabricated ids is
  /// well-formed, is relayed normally and trips no expel path, so a per-entry
  /// log is the amplification the coalesced identities broadcast just removed,
  /// one layer down: 256 ids fit a 3.6 KB frame, and the awareness-byte budget
  /// admits dozens of those a second.
  /// </summary>
  [Fact]
  public async Task AFrameOfFabricatedClientIdsIsLoggedOncePerFrameWithItsCount()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var membership = await Join(manager, new FakeMember(actorId: "user-1"));

    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(
            AwarenessForBoth((1UL << 53, 1), ((1UL << 53) + 1, 1)))),
        CancellationToken.None);

    var line = Assert.Single(
        log,
        entry => entry.Contains("safe-integer ceiling", StringComparison.Ordinal));

    Assert.Contains("ignored 2 awareness client id", line, StringComparison.Ordinal);
  }

  /// <summary>
  /// The last id below the ceiling still binds, so the guard above is a
  /// boundary and not a blanket refusal of large ids.
  /// </summary>
  [Fact]
  public async Task TheLargestSafeAwarenessClientIdStillBinds()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var membership = await Join(manager, new FakeMember(actorId: "user-1"));

    await membership.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor((1UL << 53) - 1, 1))),
        CancellationToken.None);

    var joiner = new FakeMember();
    await Join(manager, joiner);

    Assert.Equal(
        [new AwarenessIdentity((1UL << 53) - 1, "user-1")],
        Assert.IsType<IdentitiesFrame>(Assert.Single(joiner.Received)).Identities);
  }

  /// <summary>
  /// One relayed frame earns at most one identities broadcast. Encoding the
  /// whole map once per changed entry is an amplification the inbound budget
  /// does not price: it charges an awareness frame for one verbatim relay per
  /// member, so 255 transfers in one frame would be 255 full-map encodes to
  /// everybody.
  /// </summary>
  [Fact]
  public async Task ARelayedFrameTransferringTwoClientIdsBroadcastsIdentitiesOnce()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var first = await Join(manager, new FakeMember(actorId: "user-1"));
    await first.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(1, 1))),
        CancellationToken.None);
    await first.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(2, 1))),
        CancellationToken.None);

    var second = await Join(manager, new FakeMember(actorId: "user-2"));
    var observer = new FakeMember();
    await Join(manager, observer);
    observer.Received.Clear();

    // Both ids at a higher clock in ONE frame: two ownership transfers.
    await second.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessForBoth((1, 2), (2, 2)))),
        CancellationToken.None);

    var frame = Assert.Single(observer.Received.OfType<IdentitiesFrame>());

    // Ordered here, not in the room: awarenessOwners is a Dictionary.
    Assert.Equal(
        [new AwarenessIdentity(1, "user-2"), new AwarenessIdentity(2, "user-2")],
        frame.Identities.OrderBy(identity => identity.ClientId).ToArray());
  }

  [Fact]
  public async Task TheIdentitiesFrameNeverExceedsTheAwarenessClientCap()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager(new CollabRoomOptions { MaxAwarenessClients = 2 });
    var first = await Join(manager, new FakeMember(actorId: "user-1"));
    var second = await Join(manager, new FakeMember(actorId: "user-2"));
    var third = await Join(manager, new FakeMember(actorId: "user-3"));

    await first.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(1, 1))),
        CancellationToken.None);
    await second.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(2, 1))),
        CancellationToken.None);
    // Over the cap: dropped from awarenessOwners, so no broadcast either.
    await third.ReceiveAsync(
        SyncWire.Encode(new AwarenessFrame(AwarenessFor(3, 1))),
        CancellationToken.None);

    var joiner = new FakeMember();
    await Join(manager, joiner);

    var frame = Assert.IsType<IdentitiesFrame>(Assert.Single(joiner.Received));
    Assert.Equal(2, frame.Identities.Count);
  }

  [Fact]
  public async Task AJoinReportsTheActorAsJoined()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateActivityManager();

    await Join(manager, new FakeMember(actorId: "user-1"));
    await manager.SettleAsync();

    var record = Assert.Single(activity.Records);

    Assert.Equal(CollabActivityKind.Joined, record.Kind);
    Assert.Equal(DocId, record.DocumentId);
    Assert.Equal("user-1", record.ActorId);
    Assert.Equal(time.GetUtcNow(), record.At);
  }

  /// <summary>
  /// The journalled commit proves the Edited hook was REACHED, so the empty
  /// record list is the null-actor rule and not a dead code path.
  /// </summary>
  [Fact]
  public async Task AConnectionWithNoVerifiedActorIsNeverReported()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateActivityManager(journalled: true);
    var member = V2Member();
    var membership = await Join(manager, member);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");

    await membership.ReceiveAsync(
        SyncWire.Encode(new ActivityFrame()),
        CancellationToken.None);
    await membership.ReceiveAsync(
        Operation(membership, OpOne, update),
        CancellationToken.None);
    await membership.LeaveAsync();
    await manager.SettleAsync();

    Assert.Single(operations.Committed(DocId));
    Assert.Empty(activity.Records);
  }

  [Fact]
  public async Task AnActivityFrameReportsActiveWithTheDocumentAndTheServerClock()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateActivityManager();
    var member = new FakeMember(actorId: "user-1");
    var membership = await Join(manager, member);
    member.Received.Clear();

    // Moved AFTER the join, so the reported time cannot be the join's or the
    // clock's seed value.
    time.Advance(TimeSpan.FromSeconds(90));
    var sent = time.GetUtcNow();

    await membership.ReceiveAsync(
        SyncWire.Encode(new ActivityFrame()),
        CancellationToken.None);
    await manager.SettleAsync();

    Assert.Collection(
        activity.Records,
        record => Assert.Equal(CollabActivityKind.Joined, record.Kind),
        record =>
        {
          Assert.Equal(CollabActivityKind.Active, record.Kind);
          Assert.Equal(DocId, record.DocumentId);
          Assert.Equal("user-1", record.ActorId);
          Assert.Equal(sent, record.At);
        });

    // The frame carries no payload and earns no answer.
    Assert.Empty(member.Received);
  }

  /// <summary>
  /// content.edited keeps its own stamps: a heartbeat that silences the next
  /// Edited must not silence the audit event for a real edit.
  /// </summary>
  [Fact]
  public async Task AnActiveFrameThenAnEditStillSendsContentEdited()
  {
    endpoint.Holds(DocId, "hello");
    var audit = new AuditOnlyObserver();
    var manager = new CollabRoomManager(store, endpoint, converter, new CollabRoomOptions(), time, log.Add, operations, audit);
    var membership = await Join(manager, V2Member("user-1"));
    var client = await SyncedClientAsync(manager, "hello");

    await membership.ReceiveAsync(SyncWire.Encode(new ActivityFrame()), CancellationToken.None);
    time.Advance(TimeSpan.FromSeconds(20));
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "a")),
        CancellationToken.None);
    await manager.SettleAsync();

    var edited = Assert.Single(audit.Events);
    Assert.Equal(CollabAuditEventTypes.ContentEdited, edited.Type);
    Assert.Equal("user-1", edited.Actor?.Id);
  }

  private sealed class AuditOnlyObserver : ICollabActivityObserver
  {
    private readonly List<CollabAuditEvent> events = [];

    internal IReadOnlyList<CollabAuditEvent> Events
    {
      get
      {
        lock (events)
        {
          return [.. events];
        }
      }
    }

    public ValueTask RecordAsync(
        string documentId,
        string actorId,
        DateTimeOffset at,
        CollabActivityKind kind,
        CancellationToken cancellationToken = default) => ValueTask.CompletedTask;

    public ValueTask OnEventAsync(CollabAuditEvent auditEvent, CancellationToken cancellationToken = default)
    {
      lock (events)
      {
        events.Add(auditEvent);
      }

      return ValueTask.CompletedTask;
    }
  }

  /// <summary>
  /// One window, shared: an edit and a heartbeat in the same minute are one
  /// report. The suppressed edit at +30s must NOT re-stamp, or the edit at
  /// +60s would be silenced too and a busy actor would never be reported.
  /// </summary>
  [Fact]
  public async Task ActiveAndEditedShareOneMinuteWindowPerActor()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateActivityManager(journalled: true);
    var member = V2Member("user-1");
    var membership = await Join(manager, member);
    var client = await SyncedClientAsync(manager, "hello");
    var opened = time.GetUtcNow();

    await membership.ReceiveAsync(
        SyncWire.Encode(new ActivityFrame()),
        CancellationToken.None);

    time.Advance(TimeSpan.FromSeconds(30));
    await membership.ReceiveAsync(
        Operation(membership, OpOne, YDocs.UpdateAppending(client, "a")),
        CancellationToken.None);

    time.Advance(TimeSpan.FromSeconds(30));
    await membership.ReceiveAsync(
        Operation(membership, OpTwo, YDocs.UpdateAppending(client, "b")),
        CancellationToken.None);
    await membership.ReceiveAsync(
        SyncWire.Encode(new ActivityFrame()),
        CancellationToken.None);
    await manager.SettleAsync();

    Assert.Equal(2, operations.Committed(DocId).Count);
    Assert.Collection(
        activity.Records,
        record =>
        {
          Assert.Equal(CollabActivityKind.Joined, record.Kind);
          Assert.Equal(opened, record.At);
        },
        record =>
        {
          Assert.Equal(CollabActivityKind.Active, record.Kind);
          Assert.Equal(opened, record.At);
        },
        record =>
        {
          Assert.Equal(CollabActivityKind.Edited, record.Kind);
          Assert.Equal(opened + TimeSpan.FromSeconds(60), record.At);
        });
  }

  /// <summary>
  /// The suppression window has to be SHORTER than the client's 60-second send
  /// cadence. The client measures its gap on its own clock at the moment it
  /// sends; the server measures arrival to arrival on this one. With equal
  /// thresholds any jitter that shortens a gap below a minute drops that
  /// heartbeat, the stamp does not advance, and the next one is accepted —
  /// alternating, which makes the effective resolution two minutes.
  /// </summary>
  [Fact]
  public async Task AHeartbeatArrivingJustUnderTheClientsMinuteIsStillReported()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateActivityManager();
    var membership = await Join(manager, new FakeMember(actorId: "user-1"));

    await membership.ReceiveAsync(
        SyncWire.Encode(new ActivityFrame()),
        CancellationToken.None);

    // A minute of client cadence that lost a second on the way here.
    time.Advance(TimeSpan.FromSeconds(59));
    var late = time.GetUtcNow();
    await membership.ReceiveAsync(
        SyncWire.Encode(new ActivityFrame()),
        CancellationToken.None);
    await manager.SettleAsync();

    Assert.Collection(
        activity.Records,
        record => Assert.Equal(CollabActivityKind.Joined, record.Kind),
        record => Assert.Equal(CollabActivityKind.Active, record.Kind),
        record =>
        {
          Assert.Equal(CollabActivityKind.Active, record.Kind);
          Assert.Equal(late, record.At);
        });
  }

  [Fact]
  public async Task JoinAndLeaveAreNeverSuppressed()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateActivityManager();

    var first = await Join(manager, new FakeMember(actorId: "user-1"));
    await first.LeaveAsync();
    var second = await Join(manager, new FakeMember(actorId: "user-1"));
    await second.LeaveAsync();
    await manager.SettleAsync();

    Assert.Collection(
        activity.Records,
        record => Assert.Equal(CollabActivityKind.Joined, record.Kind),
        record => Assert.Equal(CollabActivityKind.Left, record.Kind),
        record => Assert.Equal(CollabActivityKind.Joined, record.Kind),
        record => Assert.Equal(CollabActivityKind.Left, record.Kind));
    Assert.All(activity.Records, record => Assert.Equal("user-1", record.ActorId));
  }

  /// <summary>
  /// "Opened the document and read for two minutes" is exactly the case this
  /// feature exists for, so a reader that never writes is still a session.
  /// </summary>
  [Fact]
  public async Task AReaderThatNeverEditsIsReportedJoinedThenLeft()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateActivityManager();
    var membership = await Join(
        manager,
        new FakeMember(canWrite: false, actorId: "user-1"));

    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncStep1Frame(YDocs.StateVector(YDocs.NewClient()))),
        CancellationToken.None);
    time.Advance(TimeSpan.FromMinutes(2));
    await membership.LeaveAsync();
    await manager.SettleAsync();

    Assert.Collection(
        activity.Records,
        record => Assert.Equal(CollabActivityKind.Joined, record.Kind),
        record => Assert.Equal(CollabActivityKind.Left, record.Kind));
  }

  /// <summary>
  /// The opposite of a failed append, which closes the room. Host telemetry is
  /// best-effort: it is logged and dropped, the member keeps its connection,
  /// and the lane is free for the next frame.
  /// </summary>
  [Fact]
  public async Task AThrowingObserverIsLoggedAndNeitherClosesTheRoomNorStallsIt()
  {
    endpoint.Holds(DocId, "hello");
    activity.Failure = new InvalidOperationException("the activity table is down");
    var manager = CreateActivityManager();
    var member = new FakeMember(actorId: "user-1");
    var membership = await Join(manager, member);
    await manager.SettleAsync();

    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncStep1Frame(YDocs.StateVector(YDocs.NewClient()))),
        CancellationToken.None);
    await membership.ReceiveAsync(
        SyncWire.Encode(new ActivityFrame()),
        CancellationToken.None);
    await manager.SettleAsync();

    Assert.Collection(
        activity.Records,
        record => Assert.Equal(CollabActivityKind.Joined, record.Kind),
        record => Assert.Equal(CollabActivityKind.Active, record.Kind));
    Assert.Empty(member.Closes);
    Assert.Contains(member.Received, frame => frame is SyncStep2Frame);
    Assert.Contains(
        log,
        entry => entry.Contains("activity observer failed", StringComparison.Ordinal));
  }

  /// <summary>
  /// The pump's outer catch: a logger that throws while reporting a failed
  /// observer must not leave the room's activity dead.
  /// </summary>
  [Fact]
  public async Task AThrowingObserverAndLoggerDoNotStopTheActivityPump()
  {
    endpoint.Holds(DocId, "hello");
    activity.Failure = new InvalidOperationException("the activity table is down");
    var manager = new CollabRoomManager(
        store,
        endpoint,
        converter,
        new CollabRoomOptions(),
        time,
        message =>
        {
          if (message.Contains("activity observer failed", StringComparison.Ordinal))
          {
            throw new InvalidOperationException("logger failed");
          }
        },
        activityObserver: activity);
    var member = new FakeMember(actorId: "user-1");
    var membership = await Join(manager, member);
    await manager.SettleAsync();

    await membership.ReceiveAsync(
        SyncWire.Encode(new ActivityFrame()),
        CancellationToken.None);
    await manager.SettleAsync();

    Assert.Collection(
        activity.Records,
        record => Assert.Equal(CollabActivityKind.Joined, record.Kind),
        record => Assert.Equal(CollabActivityKind.Active, record.Kind));
    Assert.Empty(member.Closes);
  }

  /// <summary>
  /// A host TimeProvider that overrides only the clock, as Go's and Rust's
  /// host Clock does, still runs the room's timers on wall time: the
  /// eviction fires though the clock never moves.
  /// </summary>
  [Fact]
  public async Task AClockOnlyTimeProviderStillEvictsOnWallTime()
  {
    endpoint.Holds(DocId, "hello");
    var manager = new CollabRoomManager(
        store,
        endpoint,
        converter,
        new CollabRoomOptions { EvictionLinger = TimeSpan.FromMilliseconds(100) },
        new FrozenClock(),
        log.Add);
    var membership = await Join(manager, new FakeMember()).WaitAsync(TimeSpan.FromSeconds(10));

    await membership.LeaveAsync();

    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the room to be evicted on wall time");
  }

  /// <summary>
  /// A provider that overrides CreateTimer drives the room's timers: the
  /// eviction fires when its clock moves, with no wall time passing.
  /// </summary>
  [Fact]
  public async Task ARoomTimerFiresOnTheTimeProviderWithNoWallTimePassing()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var membership = await Join(manager, new FakeMember()).WaitAsync(TimeSpan.FromSeconds(10));

    await membership.LeaveAsync();
    await Task.Delay(100);
    Assert.Equal(1, manager.LiveRoomCount);
    time.Advance(TimeSpan.FromSeconds(30));

    await Waits.UntilAsync(() => manager.LiveRoomCount == 0, "the room to be evicted");
  }

  /// <summary>The drain's CommitTimeout bound runs on the provider too.</summary>
  [Fact]
  public async Task ACommitTimeoutBoundRunsOnTheTimeProvider()
  {
    endpoint.Holds(DocId, "hello");
    var gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    activity.Gate = gate;
    var manager = CreateActivityManager();
    await Join(manager, new FakeMember(actorId: "user-1")).WaitAsync(TimeSpan.FromSeconds(10));
    await activity.WaitForAsync(1).WaitAsync(TimeSpan.FromSeconds(10));

    var drain = manager.DrainAsync(CancellationToken.None).AsTask();
    await Task.Delay(200);
    Assert.False(drain.IsCompleted);
    time.Advance(new CollabRoomOptions().CommitTimeout);
    await drain.WaitAsync(TimeSpan.FromSeconds(10));

    Assert.Contains(
        log,
        entry => entry.Contains(
            "abandoned its activity dispatch while draining: the observer is past its bound",
            StringComparison.Ordinal));
    gate.SetResult();
  }

  private sealed class FrozenClock : TimeProvider
  {
    public override DateTimeOffset GetUtcNow() => new(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);
  }

  /// <summary>
  /// A logger that throws restarts the pump. A settle that
  /// began before the restart still waits for the records the new pump
  /// delivers.
  /// </summary>
  [Fact]
  public async Task ASettleWaitsForRecordsARestartedPumpDelivers()
  {
    endpoint.Holds(DocId, "hello");
    var observer = new RestartingObserver();
    var manager = new CollabRoomManager(
        store,
        endpoint,
        converter,
        new CollabRoomOptions(),
        time,
        message =>
        {
          if (message.Contains("activity observer failed", StringComparison.Ordinal))
          {
            throw new InvalidOperationException("logger failed");
          }
        },
        activityObserver: observer);
    var member = new FakeMember(actorId: "user-1");
    var membership = await Join(manager, member).WaitAsync(TimeSpan.FromSeconds(10));
    await observer.FirstEntered.Task.WaitAsync(TimeSpan.FromSeconds(10));

    await membership.ReceiveAsync(
        SyncWire.Encode(new ActivityFrame()),
        CancellationToken.None)
        .AsTask()
        .WaitAsync(TimeSpan.FromSeconds(10));
    var settling = manager.SettleAsync();
    // Long enough for the settle to pass the lane and hold the first pump.
    await Task.Delay(100);

    observer.First.SetResult();
    await observer.SecondEntered.Task.WaitAsync(TimeSpan.FromSeconds(10));
    await Task.Delay(200);
    var settledEarly = settling.IsCompleted;

    observer.Second.SetResult();
    await settling.WaitAsync(TimeSpan.FromSeconds(10));
    Assert.False(settledEarly);
  }

  /// <summary>
  /// A backlog that makes the logger throw on every record still drains,
  /// and a settle still waits for all of it. The restart goes round in the
  /// same task, so it holds no task per throw.
  /// </summary>
  [Fact]
  public async Task PumpRestartsUnderABacklogDeliverEveryRecord()
  {
    const int throws = 40;
    endpoint.Holds(DocId, "hello");
    var observer = new BacklogObserver();
    var manager = new CollabRoomManager(
        store,
        endpoint,
        converter,
        new CollabRoomOptions(),
        time,
        message =>
        {
          if (message.Contains("activity observer failed", StringComparison.Ordinal))
          {
            throw new InvalidOperationException("logger failed");
          }
        },
        activityObserver: observer);
    await Join(manager, new FakeMember(actorId: "user-0")).WaitAsync(TimeSpan.FromSeconds(10));
    await observer.FirstEntered.Task.WaitAsync(TimeSpan.FromSeconds(10));
    for (var i = 1; i <= throws; i++)
    {
      await Join(manager, new FakeMember(actorId: $"user-{i}")).WaitAsync(TimeSpan.FromSeconds(10));
    }

    observer.First.SetResult();
    await manager.SettleAsync().WaitAsync(TimeSpan.FromSeconds(10));

    Assert.Equal(throws + 1, observer.Calls);
  }

  /// <summary>The first call waits on its gate; every call fails.</summary>
  private sealed class BacklogObserver : ICollabActivityObserver
  {
    private int calls;

    internal int Calls => Volatile.Read(ref calls);

    internal TaskCompletionSource First { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

    internal TaskCompletionSource FirstEntered { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public async ValueTask RecordAsync(
        string documentId,
        string actorId,
        DateTimeOffset at,
        CollabActivityKind kind,
        CancellationToken cancellationToken = default)
    {
      if (Interlocked.Increment(ref calls) == 1)
      {
        FirstEntered.TrySetResult();
        await First.Task;
      }

      throw new InvalidOperationException("the activity table is down");
    }
  }

  /// <summary>The first call throws once released; the second waits on its gate.</summary>
  private sealed class RestartingObserver : ICollabActivityObserver
  {
    private int calls;

    internal TaskCompletionSource First { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

    internal TaskCompletionSource FirstEntered { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

    internal TaskCompletionSource Second { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

    internal TaskCompletionSource SecondEntered { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public async ValueTask RecordAsync(
        string documentId,
        string actorId,
        DateTimeOffset at,
        CollabActivityKind kind,
        CancellationToken cancellationToken = default)
    {
      if (Interlocked.Increment(ref calls) == 1)
      {
        FirstEntered.TrySetResult();
        await First.Task;
        throw new InvalidOperationException("the activity table is down");
      }

      SecondEntered.TrySetResult();
      await Second.Task;
    }
  }

  /// <summary>
  /// What this measures is AWAIT PLACEMENT: the observer has returned a
  /// ValueTask that has not completed, and the question is whether the room
  /// awaited it with the lane held. It is the only test that asks — running
  /// the observer under the lane passes every other test here, because the
  /// throwing one returns in microseconds. A wrong answer hangs rather than
  /// asserts, so every wait below is bounded.
  /// </summary>
  [Fact]
  public async Task AnObserverStillInsideRecordAsyncDoesNotHoldTheLane()
  {
    endpoint.Holds(DocId, "hello");
    var gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    activity.Gate = gate;
    var manager = CreateActivityManager();
    var member = new FakeMember(actorId: "user-1");
    var membership = await Join(manager, member).WaitAsync(TimeSpan.FromSeconds(10));

    // The record is added before the incomplete ValueTask is returned, so once
    // it appears the room's own await is the only thing left outstanding.
    await activity.WaitForAsync(1).WaitAsync(TimeSpan.FromSeconds(10));

    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncStep1Frame(YDocs.StateVector(YDocs.NewClient()))),
        CancellationToken.None)
        .AsTask()
        .WaitAsync(TimeSpan.FromSeconds(10));

    Assert.Contains(member.Received, frame => frame is SyncStep2Frame);
    Assert.False(gate.Task.IsCompleted);

    gate.SetResult();
    await manager.SettleAsync();
  }

  /// <summary>
  /// DrainAsync's own contract is that no sick dependency holds the shutdown
  /// open, and the observer is the one dependency here with no token of its
  /// own — so the wait for the final Left events is bounded and then
  /// abandoned.
  /// </summary>
  [Fact]
  public async Task ADrainAbandonsAnActivityObserverThatNeverCompletes()
  {
    endpoint.Holds(DocId, "hello");
    var gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    activity.Gate = gate;
    var manager = CreateActivityManager();
    await Join(manager, new FakeMember(actorId: "user-1"))
        .WaitAsync(TimeSpan.FromSeconds(10));
    await activity.WaitForAsync(1).WaitAsync(TimeSpan.FromSeconds(10));

    var drain = manager.DrainAsync(CancellationToken.None).AsTask();

    await Waits.UntilAdvancingAsync(
        time,
        TimeSpan.FromSeconds(2),
        () => drain.IsCompleted,
        "the drain to abandon the stuck activity observer");
    await drain;

    Assert.False(gate.Task.IsCompleted);
    Assert.Contains(
        log,
        entry => entry.Contains(
            "abandoned its activity dispatch while draining: the observer is past its bound",
            StringComparison.Ordinal));

    gate.SetResult();
  }

  /// <summary>
  /// The other escape, and the one the clock cannot supply: the caller is
  /// aborting its own shutdown, so nothing here may outlast it. The manual
  /// clock NEVER moves in this test, so the CommitTimeout timer is never due
  /// and only the token can end the wait.
  /// </summary>
  [Fact]
  public async Task ADrainAlreadyCancelledDoesNotWaitOutTheActivityObserver()
  {
    endpoint.Holds(DocId, "hello");
    var gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    activity.Gate = gate;
    var manager = CreateActivityManager();
    await Join(manager, new FakeMember(actorId: "user-1"))
        .WaitAsync(TimeSpan.FromSeconds(10));
    await activity.WaitForAsync(1).WaitAsync(TimeSpan.FromSeconds(10));
    using var cancelled = new CancellationTokenSource();
    cancelled.Cancel();

    await manager.DrainAsync(cancelled.Token)
        .AsTask()
        .WaitAsync(TimeSpan.FromSeconds(10));

    Assert.False(gate.Task.IsCompleted);
    Assert.Contains(
        log,
        entry => entry.Contains(
            "abandoned its activity dispatch while draining: the drain was cancelled",
            StringComparison.Ordinal));

    gate.SetResult();
  }

  /// <summary>
  /// SettleAsync queues on the lane at the call. With lane work queued behind
  /// the drain it cannot complete at once, so a cancelled drain says it gave
  /// up even with no activity observer. No public call queues slow lane work
  /// on a closed room, so the room's private Post queues it.
  /// </summary>
  [Fact]
  public async Task ACancelledDrainWithLaneWorkQueuedBehindItSaysItWasCancelled()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var member = new FakeMember(actorId: "user-1");
    await Join(manager, member).WaitAsync(TimeSpan.FromSeconds(10));
    var room = ((Dictionary<string, CollabRoom>)typeof(CollabRoomManager)
        .GetField("rooms", BindingFlags.NonPublic | BindingFlags.Instance)!
        .GetValue(manager)!)[DocId];
    var post = typeof(CollabRoom).GetMethod("Post", BindingFlags.NonPublic | BindingFlags.Instance)!;
    var holding = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var behind = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

    post.Invoke(room, [(Func<Task>)(async () =>
    {
      entered.TrySetResult();
      await holding.Task;
    })]);
    await entered.Task.WaitAsync(TimeSpan.FromSeconds(10));
    using var cancelled = new CancellationTokenSource();
    cancelled.Cancel();
    var drain = manager.DrainAsync(cancelled.Token).AsTask();
    post.Invoke(room, [(Func<Task>)(() => behind.Task)]);

    holding.SetResult();
    await drain.WaitAsync(TimeSpan.FromSeconds(10));
    behind.SetResult();

    Assert.Contains(
        log,
        entry => entry.Contains(
            "abandoned its activity dispatch while draining: the drain was cancelled",
            StringComparison.Ordinal));
  }

  /// <summary>
  /// The boundary exemption is worth nothing if the bound can drop a Left. A
  /// heartbeat flood from OTHER actors must not cost the queue the Left that
  /// ends an already-delivered Joined, or that person is in the document for
  /// good and the host never learns otherwise.
  /// </summary>
  [Fact]
  public async Task AHeartbeatFloodIsDroppedBeforeASessionBoundary()
  {
    endpoint.Holds(DocId, "hello");
    var gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    activity.Gate = gate;
    var manager = CreateActivityManager();
    var leaving = await Join(manager, new FakeMember(actorId: "user-a"))
        .WaitAsync(TimeSpan.FromSeconds(10));

    // Joined(user-a) is now DELIVERED and stuck in the observer, so the Left
    // below is the only thing that can still end that session.
    await activity.WaitForAsync(1).WaitAsync(TimeSpan.FromSeconds(10));
    await leaving.LeaveAsync();

    var beating = await Join(manager, new FakeMember(actorId: "user-b"));

    // Two boundaries plus 256 heartbeats against a bound of 256: the last two
    // enqueues have to give something up, and it must not be a boundary.
    for (var beat = 0; beat < 256; beat++)
    {
      time.Advance(TimeSpan.FromSeconds(60));
      await beating.ReceiveAsync(
          SyncWire.Encode(new ActivityFrame()),
          CancellationToken.None);
    }

    gate.SetResult();
    await manager.SettleAsync();

    Assert.Contains(
        activity.Records,
        record => record.Kind == CollabActivityKind.Left && record.ActorId == "user-a");
    Assert.Contains(
        activity.Records,
        record => record.Kind == CollabActivityKind.Joined && record.ActorId == "user-b");
    Assert.Contains(
        log,
        entry => entry.Contains("dropped an activity record (Active)", StringComparison.Ordinal));
    Assert.DoesNotContain(
        log,
        entry => entry.Contains("dropped an activity record (Left)", StringComparison.Ordinal) ||
            entry.Contains("dropped an activity record (Joined)", StringComparison.Ordinal));
  }

  /// <summary>
  /// Joined and Left are exempt from the 60-second window, so nothing else
  /// bounds the queue: a client flapping against a slow host would grow it
  /// without limit.
  /// </summary>
  [Fact]
  public async Task TheActivityQueueDropsItsOldestPastTheBound()
  {
    endpoint.Holds(DocId, "hello");
    var gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    activity.Gate = gate;
    var manager = CreateActivityManager();

    // Held inside the observer with the queue empty behind it, so everything
    // below queues up and the arithmetic is exact.
    await Join(manager, new FakeMember(actorId: "user-0"))
        .WaitAsync(TimeSpan.FromSeconds(10));
    await activity.WaitForAsync(1).WaitAsync(TimeSpan.FromSeconds(10));

    // 258 records against a bound of 256, one join and one leave apiece. The
    // room never holds two of them at once, so no join broadcasts to another.
    for (var index = 1; index <= 129; index++)
    {
      var flapping = await Join(manager, new FakeMember(actorId: $"user-{index}"));
      await flapping.LeaveAsync();
    }

    gate.SetResult();
    await manager.SettleAsync();

    // user-1's pair is the oldest, so it is the pair that goes.
    Assert.Equal(257, activity.Records.Count);
    Assert.DoesNotContain(activity.Records, record => record.ActorId == "user-1");
    Assert.Contains(
        log,
        entry => entry.Contains("the activity observer is behind", StringComparison.Ordinal));
  }

  /// <summary>
  /// A close CLEARS the member set with no per-member leave, so without a hook
  /// there every Joined it holds is stranded and a host keeps those people in
  /// the document forever.
  /// </summary>
  [Fact]
  public async Task ARoomThatClosesOnACommitFailureReportsLeftForEveryMember()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateActivityManager(journalled: true);
    var writer = V2Member("user-1");
    var reader = new FakeMember(canWrite: false, actorId: "user-2");
    var membership = await Join(manager, writer);
    await Join(manager, reader);
    var client = await SyncedClientAsync(manager, "hello");
    var update = YDocs.UpdateAppending(client, "!");
    operations.FailAppends = _ => new IOException("the journal is down");

    await membership.ReceiveAsync(
        Operation(membership, OpOne, update),
        CancellationToken.None);

    // The manager forgets a closed room, so its settle has nothing to drain
    // here and the record count is the only seam.
    await activity.WaitForAsync(4).WaitAsync(TimeSpan.FromSeconds(10));

    Assert.Equal([CollabCloseReason.CommitUnavailable], writer.Closes);
    Assert.Equal([CollabCloseReason.CommitUnavailable], reader.Closes);
    Assert.Collection(
        activity.Records
            .Where(record => record.Kind == CollabActivityKind.Left)
            .Select(record => record.ActorId)
            .OrderBy(actor => actor, StringComparer.Ordinal),
        actor => Assert.Equal("user-1", actor),
        actor => Assert.Equal("user-2", actor));
  }

  /// <summary>
  /// The drain awaits the dispatch itself, so this list is exact rather than a
  /// snapshot — which is also what proves the anonymous member's silence is
  /// the null-actor rule and not a race. Its close reason proves the room
  /// walked it.
  /// </summary>
  [Fact]
  public async Task ADrainReportsLeftForEveryVerifiedMemberItStillHeld()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateActivityManager();
    var member = new FakeMember(actorId: "user-1");
    var anonymous = new FakeMember();
    await Join(manager, member);
    await Join(manager, anonymous);

    await manager.DrainAsync(CancellationToken.None);

    Assert.Collection(
        activity.Records,
        record => Assert.Equal(CollabActivityKind.Joined, record.Kind),
        record =>
        {
          Assert.Equal(CollabActivityKind.Left, record.Kind);
          Assert.Equal("user-1", record.ActorId);
          Assert.Equal(time.GetUtcNow(), record.At);
        });
    Assert.Equal([CollabCloseReason.Draining], member.Closes);
    Assert.Equal([CollabCloseReason.Draining], anonymous.Closes);
  }

  [Fact]
  public async Task AMemberThatLeftIsNotReportedLeftAgainWhenTheRoomCloses()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateActivityManager();
    var member = new FakeMember(actorId: "user-1");
    var membership = await Join(manager, member);

    await membership.LeaveAsync();
    await manager.DrainAsync(CancellationToken.None);

    Assert.Collection(
        activity.Records,
        record => Assert.Equal(CollabActivityKind.Joined, record.Kind),
        record => Assert.Equal(CollabActivityKind.Left, record.Kind));

    // Never closed by the room: it was already out of the member set.
    Assert.Empty(member.Closes);
  }

  /// <summary>
  /// An expelled member's session has to END. The expel drops it from the
  /// member set, so the socket close that follows finds nothing to remove and
  /// reports nothing of its own — without a report at the expel a host reads
  /// Joined, Joined, Left across a reconnect and holds that person in the
  /// document for good. The drain makes this list exact, which is what proves
  /// the report is made ONCE across all three paths.
  /// </summary>
  [Fact]
  public async Task AnExpelledMemberIsReportedLeftExactlyOnce()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateActivityManager();
    var member = new FakeMember(actorId: "user-1");
    var membership = await Join(manager, member);
    var malformed = SyncWire.Encode(new AwarenessFrame([0x01, 0x02, 0x03]));
    var expelled = time.GetUtcNow();

    await membership.ReceiveAsync(malformed, CancellationToken.None);
    await membership.ReceiveAsync(malformed, CancellationToken.None);
    await membership.ReceiveAsync(malformed, CancellationToken.None);

    // What the socket does next: its close calls LeaveAsync on a membership
    // the room has already let go.
    await membership.LeaveAsync();
    await manager.DrainAsync(CancellationToken.None);

    Assert.Equal([CollabCloseReason.BadAwareness], member.Closes);
    Assert.Collection(
        activity.Records,
        record => Assert.Equal(CollabActivityKind.Joined, record.Kind),
        record =>
        {
          Assert.Equal(CollabActivityKind.Left, record.Kind);
          Assert.Equal("user-1", record.ActorId);
          Assert.Equal(expelled, record.At);
        });
  }

  [Fact]
  public async Task AnExpelledMemberWithNoVerifiedActorIsNeverReported()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateActivityManager();
    var membership = await Join(manager, new FakeMember());
    var malformed = SyncWire.Encode(new AwarenessFrame([0x01, 0x02, 0x03]));

    await membership.ReceiveAsync(malformed, CancellationToken.None);
    await membership.ReceiveAsync(malformed, CancellationToken.None);
    await membership.ReceiveAsync(malformed, CancellationToken.None);
    await manager.DrainAsync(CancellationToken.None);

    Assert.Empty(activity.Records);
  }

  /// <summary>
  /// The one test here that watches what the HOST is told rather than the map
  /// behind it: a sweep that drops a stamp the window still covers
  /// double-reports that actor the moment it heartbeats again. It is also the
  /// only one that pins the window the sweep uses — the two tests below hold
  /// every stamp at one instant apiece, so a shortened window leaves their
  /// arithmetic intact and only this one goes red.
  /// </summary>
  [Fact]
  public async Task AnActorInsideItsWindowIsStillSuppressedAfterASweep()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateActivityManager();

    // Never leaves, so the room never empties and so never arms its eviction
    // linger while the clock is driven past the activity window below.
    await Join(manager, new FakeMember(actorId: "anchor"));

    await HeartbeatDistinctActorsAsync(manager, "old", CollabRoom.ActivityStampLimit + 1);
    time.Advance(TimeSpan.FromSeconds(56));

    var subject = await Join(manager, new FakeMember(actorId: "subject"));
    await subject.ReceiveAsync(
        SyncWire.Encode(new ActivityFrame()),
        CancellationToken.None);

    // Well inside the subject's own window when the sweep below runs.
    time.Advance(TimeSpan.FromSeconds(10));
    await HeartbeatDistinctActorsAsync(manager, "new", CollabRoom.ActivityStampLimit + 1);
    await subject.ReceiveAsync(
        SyncWire.Encode(new ActivityFrame()),
        CancellationToken.None);
    await manager.SettleAsync();

    Assert.Single(
        activity.Records,
        record => record.ActorId == "subject" && record.Kind == CollabActivityKind.Active);
  }

  /// <summary>
  /// Nothing else bounds the map: a stamp is deliberately NOT dropped when its
  /// actor leaves (a reconnect inside the window would be reported Active
  /// twice), so a room that never sits empty long enough to be evicted would
  /// otherwise hold one entry per actor it has ever seen.
  /// </summary>
  [Fact]
  public async Task DistinctActorsAcrossTwoWindowsLeaveTheStampMapBounded()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateActivityManager();
    var anchor = await Join(manager, new FakeMember(actorId: "anchor"));
    var round = CollabRoom.ActivityStampLimit + 1;

    await HeartbeatDistinctActorsAsync(manager, "first", round);
    time.Advance(TimeSpan.FromSeconds(56));
    await HeartbeatDistinctActorsAsync(manager, "second", round);

    Assert.Equal(round, anchor.RoomActivityStampCount);
  }

  /// <summary>
  /// The read side suppresses on "now - stamp is UNDER the window", so a stamp
  /// exactly one window old already silences nothing and is pure memory. The
  /// sweep's edge has to be the read's edge or the two disagree about which
  /// entries still do work.
  /// </summary>
  [Fact]
  public async Task AStampExactlyOneWindowOldIsSwept()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateActivityManager();
    var anchor = await Join(manager, new FakeMember(actorId: "anchor"));
    var edge = await Join(manager, new FakeMember(actorId: "edge"));

    await edge.ReceiveAsync(
        SyncWire.Encode(new ActivityFrame()),
        CancellationToken.None);
    await edge.LeaveAsync();
    time.Advance(TimeSpan.FromSeconds(55));
    await HeartbeatDistinctActorsAsync(manager, "fresh", CollabRoom.ActivityStampLimit + 1);

    Assert.Equal(CollabRoom.ActivityStampLimit + 1, anchor.RoomActivityStampCount);
  }

  /// <summary>
  /// A busy room that goes quiet still records the joins and leaves of whoever
  /// arrives after it, and those are the last chance its inert stamps get: one
  /// member who never heartbeats — a read-only viewer — holds the room off its
  /// eviction linger for as long as it sits there, so "the room is dropped
  /// eventually" is not a bound. Sweeping only where a heartbeat was REPORTED
  /// leaves that room holding every stamp it had when the heartbeats stopped.
  /// </summary>
  [Fact]
  public async Task AJoinAndLeaveAfterTheLimitStillSweepsTheInertStamps()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateActivityManager();
    var anchor = await Join(manager, new FakeMember(actorId: "anchor"));

    await HeartbeatDistinctActorsAsync(manager, "gone", CollabRoom.ActivityStampLimit + 1);
    time.Advance(TimeSpan.FromSeconds(56));

    // Never heartbeats: the only activity a quiet room still produces.
    var latecomer = await Join(manager, new FakeMember(actorId: "latecomer"));
    await latecomer.LeaveAsync();
    await manager.SettleAsync();

    Assert.Equal(0, anchor.RoomActivityStampCount);
  }

  /// <summary>
  /// One Active report apiece from <paramref name="count"/> actors the room
  /// has never seen, each gone again before the next arrives. Settled along
  /// the way because the activity queue is bounded at 256 and sacrifices
  /// heartbeats first — a backlog here would eat the records under test.
  /// </summary>
  private static async Task HeartbeatDistinctActorsAsync(
      CollabRoomManager manager,
      string prefix,
      int count)
  {
    for (var index = 0; index < count; index++)
    {
      var membership = await Join(manager, new FakeMember(actorId: $"{prefix}-{index}"));

      await membership.ReceiveAsync(
          SyncWire.Encode(new ActivityFrame()),
          CancellationToken.None);
      await membership.LeaveAsync();

      if (index % 16 == 15)
      {
        await manager.SettleAsync();
      }
    }
  }

  [Fact]
  public async Task WithNoObserverAnActivityFrameChangesNothing()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var member = new FakeMember(actorId: "user-1");
    var membership = await Join(manager, member);
    member.Received.Clear();

    await membership.ReceiveAsync(
        SyncWire.Encode(new ActivityFrame()),
        CancellationToken.None);
    await manager.SettleAsync();

    Assert.Empty(activity.Records);
    Assert.Empty(member.Received);
    Assert.DoesNotContain(
        log,
        entry => entry.Contains("activity", StringComparison.OrdinalIgnoreCase) ||
            entry.Contains("dropped a frame", StringComparison.Ordinal));

    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncStep1Frame(YDocs.StateVector(YDocs.NewClient()))),
        CancellationToken.None);
    await manager.SettleAsync();

    Assert.Contains(member.Received, frame => frame is SyncStep2Frame);
  }

  /// <summary>
  /// A well-formed awareness payload carrying <paramref name="clients"/>
  /// entries: y-protocols writes [varuint clients]{[clientId][clock][varstring
  /// state]}* and never checks that a sender owns the ids it encodes, so
  /// 100_000 fabricated peers fit one frame under the message cap.
  /// </summary>
  /// <summary>
  /// One well-formed awareness entry, exactly as y-protocols writes it:
  /// [1][clientId][clock][varstring state].
  /// </summary>
  private static byte[] AwarenessFor(ulong clientId, ulong clock, string state = "{}")
  {
    var payload = new List<byte> { 0x01 };
    WriteVarUint(payload, clientId);
    WriteVarUint(payload, clock);
    WriteVarUint(payload, (ulong)state.Length);
    payload.AddRange(Encoding.UTF8.GetBytes(state));

    return [.. payload];
  }

  /// <summary>Two well-formed entries in one frame — the shape a queryAwareness reply has.</summary>
  private static byte[] AwarenessForBoth(
      (ulong ClientId, ulong Clock) first,
      (ulong ClientId, ulong Clock) second)
  {
    var payload = new List<byte> { 0x02 };

    foreach (var entry in new[] { first, second })
    {
      WriteVarUint(payload, entry.ClientId);
      WriteVarUint(payload, entry.Clock);
      payload.AddRange([0x02, (byte)'{', (byte)'}']);
    }

    return [.. payload];
  }

  private static byte[] AwarenessClaiming(ulong clients)
  {
    var payload = new List<byte>();
    WriteVarUint(payload, clients);

    for (var client = 0UL; client < clients; client++)
    {
      WriteVarUint(payload, 1000 + client);
      payload.AddRange([0x01, 0x02, (byte)'{', (byte)'}']);
    }

    return [.. payload];
  }

  private static void WriteVarUint(List<byte> payload, ulong value)
  {
    do
    {
      var current = (byte)(value & 0x7f);
      value >>= 7;
      payload.Add(value == 0 ? current : (byte)(current | 0x80));
    }
    while (value != 0);
  }

  private static byte[] Operation(
      CollabMembership membership,
      string operationId,
      byte[] update)
  {
    return SyncWire.Encode(
        new OperationFrame(membership.Tag.Lineage, operationId, update));
  }

  private static CollabEditOp.Insert Appending(string id, string text)
  {
    return new CollabEditOp.Insert(
        id,
        new JsonObject
        {
          ["id"] = id,
          ["type"] = "paragraph",
          ["data"] = new JsonObject { ["text"] = text },
        },
        After: null,
        Parent: null);
  }

  private static CollabEditOp.Insert AppendingSegments(string id, string text)
  {
    return new CollabEditOp.Insert(
        id,
        new JsonObject
        {
          ["id"] = id,
          ["type"] = "paragraph",
          ["data"] = new JsonObject { ["text"] = new JsonArray(new JsonObject { ["text"] = text }) },
        },
        After: null,
        Parent: null);
  }

  private static BlokDocumentConversionException TimedOut()
  {
    return new BlokDocumentConversionException(BlokConversionFailure.TimedOut, new TimeoutException());
  }

  private static FakeMember V2Member(string? actorId = null, bool canWrite = true)
  {
    return new FakeMember(
        canWrite,
        acceptsControlFrames: true,
        actorId,
        CollabOperationSource.ClientV2);
  }

  private CollabRoomManager CreateManager(
      CollabRoomOptions? options = null,
      ICollabDocConverter? docConverter = null)
  {
    return new CollabRoomManager(
        store,
        endpoint,
        docConverter ?? converter,
        options ?? new CollabRoomOptions(),
        time,
        log.Add);
  }

  /// <summary>
  /// A room that reports activity to the host. <paramref name="journalled"/>
  /// also gives it an operation store, which the Edited hook needs: it hangs
  /// off the append, and a store-less room never appends.
  /// </summary>
  private CollabRoomManager CreateActivityManager(bool journalled = false)
  {
    return new CollabRoomManager(
        store,
        endpoint,
        converter,
        new CollabRoomOptions(),
        time,
        log.Add,
        journalled ? operations : null,
        activity);
  }

  /// <summary>
  /// Runs every debounce, retry and idle-eviction timer well past its window.
  /// The waits let posted lane callbacks arm their timers between advances.
  /// </summary>
  private async Task RunTimersAsync(CollabRoomManager manager)
  {
    for (var tick = 0; tick < 5; tick++)
    {
      await Task.Delay(10);
      time.Advance(TimeSpan.FromSeconds(30));
      await manager.SettleAsync();
    }
  }

  /// <summary>A room backed by an operation store, which is what turns on the commit path.</summary>
  /// <summary>An HTTP edit whose idempotency digest is the canonical body, as the endpoint sends it.</summary>
  private static async Task<CollabEditResult> HttpEdit(
      CollabRoomManager manager,
      string operationId,
      string text,
      CollabEditPrecondition? expect = null)
  {
    CollabEditOp[] ops = [Appending($"b-{text}", text)];

    return await manager.EditAsync(
        DocId,
        ops,
        operationId,
        CollabEditOps.CanonicalBodyDigest(ops),
        actorId: null,
        expect,
        CancellationToken.None);
  }

  private CollabRoomManager CreateJournalManager(
      CollabRoomOptions? options = null,
      ICollabDocConverter? docConverter = null)
  {
    return new CollabRoomManager(
        store,
        endpoint,
        docConverter ?? converter,
        options ?? new CollabRoomOptions(),
        time,
        log.Add,
        operations);
  }

  /// <summary>
  /// Joins, and for a v2 member also completes the sync exchange the room
  /// requires before it accepts an operation frame — without it every commit
  /// test below would be exercising the not-synced gate instead.
  /// <paramref name="synced"/> false is for the tests of that gate.
  /// </summary>
  private static async Task<CollabMembership> Join(
      CollabRoomManager manager,
      FakeMember member,
      bool synced = true)
  {
    var result = await manager.JoinAsync(DocId, member, CancellationToken.None);

    Assert.Equal(CollabJoinStatus.Joined, result.Status);
    var membership = result.Membership!;

    if (synced && member.ProtocolSource == CollabOperationSource.ClientV2)
    {
      await membership.ReceiveAsync(
          SyncWire.Encode(new SyncStep1Frame(YDocs.StateVector(YDocs.NewClient()))),
          CancellationToken.None);
    }

    return membership;
  }

  /// <summary>A client doc holding the room's current state, obtained the way a stock client would.</summary>
  private static async Task<YDoc> SyncedClientAsync(CollabRoomManager manager, string expectedText)
  {
    var probe = new FakeMember(canWrite: false);
    var membership = await Join(manager, probe);
    var client = YDocs.NewClient();
    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncStep1Frame(YDocs.StateVector(client))),
        CancellationToken.None);
    YDocs.Apply(client, Assert.IsType<SyncStep2Frame>(probe.Received.First(frame => frame is SyncStep2Frame)).Update);
    await membership.LeaveAsync();
    Assert.Equal(expectedText, YDocs.Text(client));

    return client;
  }

  /// <summary>
  /// The room's own state vector, as it answers a SyncStep1 with. A stock
  /// provider's SyncStep2 is the diff its doc computes against exactly this.
  /// </summary>
  private static async Task<byte[]> ServerStateVectorAsync(CollabRoomManager manager, YDoc client)
  {
    var probe = new FakeMember(canWrite: false);
    var membership = await Join(manager, probe);
    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncStep1Frame(YDocs.StateVector(client))),
        CancellationToken.None);
    await membership.LeaveAsync();

    return Assert.IsType<SyncStep1Frame>(
        probe.Received.First(frame => frame is SyncStep1Frame)).StateVector;
  }

  private static async Task Edit(CollabRoomManager manager, CollabMembership membership, string value)
  {
    var client = await SyncedClientAsync(manager, await ExportedTextAsync(manager));
    var update = YDocs.UpdateAppending(client, value);

    await membership.ReceiveAsync(SyncWire.Encode(new SyncUpdateFrame(update)), CancellationToken.None);
  }

  private static async Task<string> ExportedTextAsync(CollabRoomManager manager)
  {
    var probe = new FakeMember(canWrite: false);
    var membership = await Join(manager, probe);
    await membership.ReceiveAsync(SyncWire.Encode(new SyncStep1Frame([0])), CancellationToken.None);
    await membership.LeaveAsync();
    var replica = YDocs.NewClient();
    YDocs.Apply(replica, Assert.IsType<SyncStep2Frame>(probe.Received.First(frame => frame is SyncStep2Frame)).Update);

    return YDocs.Text(replica);
  }

  /// <summary>
  /// R5 moved the blob write beside the lane. A reset raises the epoch and
  /// mints a fresh lineage; if a pre-reset write were still in the air it
  /// would land AFTER the reset and quietly restore the old log under the old
  /// tag. ResetAsync settles the in-flight write first, so the reset's tag is
  /// always the last one the store keeps.
  /// </summary>
  [Fact]
  public async Task ResetSettlesAnInFlightWriteSoItCannotOvertakeTheReset()
  {
    endpoint.Holds(DocId, "hello");
    var manager = CreateManager();
    var membership = await Join(manager, new FakeMember());
    var client = await SyncedClientAsync(manager, "hello");

    // Gate the off-lane write so the edit's persist is still in flight.
    var stuck = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    store.BeforeWrite = () => stuck.Task;
    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(client, "!"))),
        CancellationToken.None);

    var reset = manager.ResetAsync(DocId, CancellationToken.None).AsTask();

    // Release the stale write; the reset finishes only after it landed.
    stuck.SetResult();
    store.BeforeWrite = null;
    var minted = Tags.AssertMinted(1, await reset);

    Assert.Equal(["write:0", "reset:1"], store.Journal[^2..]);
    Assert.Equal(Tags.At(1, minted), store.Stored(DocId).Tag);
  }

  [Fact]
  public void DisposeIsIdempotent()
  {
    var room = new CollabRoom(
        DocId,
        store,
        endpoint,
        converter,
        new CollabRoomOptions(),
        time,
        log.Add);

    room.Dispose();
    room.Dispose();

    Assert.Equal(0, time.ArmedTimerCount);
  }
}

/// <summary>An HTML reader that always fails with <paramref name="failure"/>.</summary>
/// <summary>Times out on the runtime's default; reads to empty text with a longer budget.</summary>
internal sealed class DefaultTimeoutTooShortReader : IRichTextHtmlReader
{
  public ValueTask<IReadOnlyList<JsonArray>> ReadAsync(
      IReadOnlyList<RichTextHtml> fields,
      TimeSpan? timeout = null,
      CancellationToken cancellationToken = default)
  {
    if (timeout is null)
    {
      throw new BlokDocumentConversionException(BlokConversionFailure.TimedOut, new TimeoutException());
    }

    return ValueTask.FromResult<IReadOnlyList<JsonArray>>([.. fields.Select(_ => new JsonArray())]);
  }
}

internal sealed class FailingHtmlReader(Exception? failure = null) : IRichTextHtmlReader
{
  public ValueTask<IReadOnlyList<JsonArray>> ReadAsync(
      IReadOnlyList<RichTextHtml> fields,
      TimeSpan? timeout = null,
      CancellationToken cancellationToken = default)
  {
    throw failure ?? new TimeoutException("the runtime took too long");
  }
}
