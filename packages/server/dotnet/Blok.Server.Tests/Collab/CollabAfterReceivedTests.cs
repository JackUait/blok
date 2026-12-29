using Blok.Server.Collab;
using Xunit;

namespace Blok.Server.Tests.Collab;

/// <summary>A right is taken away after what was already received: waits, changes and rechecks in one turn.</summary>
public sealed class CollabAfterReceivedTests
{
  private const string DocId = "doc-received";
  private static readonly TimeSpan Short = TimeSpan.FromMilliseconds(50);
  private static readonly TimeSpan Long = TimeSpan.FromSeconds(10);

  private readonly ManualTimeProvider time = new();
  private readonly CollabRoomManager manager;

  public CollabAfterReceivedTests()
  {
    var endpoint = new FakeDocEndpoint();
    endpoint.Holds(DocId, "seeded");
    manager = new CollabRoomManager(
        new FakeWorkingSetStore(), endpoint, new FakeDocConverter(), new CollabRoomOptions(), time);
  }

  [Fact]
  public async Task WaitsThenChangesAndRechecksInOneTurn()
  {
    var member = await JoinAsync(reading: true);
    var changed = false;

    var call = AfterReceivedAsync(_ =>
    {
      changed = true;
      member.Allowed = false;

      return Task.CompletedTask;
    });
    await Task.Delay(Short);

    Assert.False(changed);

    member.Reading!.SetResult();

    Assert.Equal(1, await call);
    Assert.Equal([CollabCloseReason.Forbidden], member.Closes);
  }

  [Fact]
  public async Task ChangesNothingWhenTheTimeIsOver()
  {
    await JoinAsync(reading: true);

    await AssertGivenUpAsync();
  }

  [Fact]
  public async Task ChangesNothingWhenTheDocumentStaysBusy()
  {
    await JoinAsync();
    var busy = NewSource();
    var free = NewSource();
    var first = AfterReceivedAsync(async _ =>
    {
      busy.SetResult();
      await free.Task;
    });
    await busy.Task.WaitAsync(Long);

    await AssertGivenUpAsync();

    free.SetResult();
    await first;
  }

  /// <summary>A change that failed may still have been made, so the rights are asked again.</summary>
  [Fact]
  public async Task RechecksAfterAFailedChange()
  {
    var member = await JoinAsync();
    var broken = new InvalidOperationException("the commit was not answered");

    var thrown = await Assert.ThrowsAsync<InvalidOperationException>(() => AfterReceivedAsync(_ =>
    {
      member.Allowed = false;

      throw broken;
    }));

    Assert.Same(broken, thrown);
    Assert.Equal([CollabCloseReason.Forbidden], member.Closes);
  }

  /// <summary>The caller may be gone by then, and the change is made.</summary>
  [Fact]
  public async Task RechecksForACallerThatLeft()
  {
    var member = await JoinAsync();
    using var caller = new CancellationTokenSource();

    var closed = await AfterReceivedAsync(
        async limit =>
        {
          await caller.CancelAsync();
          member.Allowed = false;
          Assert.True(limit.CanBeCanceled);
          Assert.False(limit.IsCancellationRequested);
        },
        caller.Token);

    Assert.Equal(1, closed);
  }

  [Fact]
  public async Task AChangeThatOverrunsIsCancelledAndTheRightsAreAskedAgain()
  {
    var member = await JoinAsync();

    await Assert.ThrowsAnyAsync<OperationCanceledException>(() => AfterReceivedAsync(async limit =>
    {
      member.Allowed = false;
      time.Advance(TimeSpan.FromSeconds(5));
      await Task.Delay(Long, limit);
    }));

    Assert.Equal([CollabCloseReason.Forbidden], member.Closes);
  }

  [Fact]
  public async Task ChangesADocumentThatNobodyHasOpen()
  {
    var ran = 0;
    FakeMember? member = null;

    var closed = await AfterReceivedAsync(async _ =>
    {
      ran++;
      // Somebody opens it just before the change is made.
      member = await JoinAsync();
      member.Allowed = false;
    });

    Assert.Equal((1, 1), (ran, closed));
    Assert.Equal([CollabCloseReason.Forbidden], member!.Closes);
  }

  [Fact]
  public async Task RefusesAnEmptyDocumentId()
  {
    await Assert.ThrowsAsync<ArgumentException>(() =>
        manager.AfterReceivedAsync("", _ => Task.CompletedTask).AsTask());
  }

  /// <summary>
  /// One check that does not end in time must not keep the members after it in
  /// the document unchecked.
  /// </summary>
  [Theory]
  [InlineData(false, false)]
  [InlineData(false, true)]
  [InlineData(true, false)]
  [InlineData(true, true)]
  public async Task ClosesEverybodyItCouldNotCheckInTime(bool openedMeanwhile, bool ignoresTheLimit)
  {
    var slow = new FakeMember { RecheckIgnoresCancellation = ignoresTheLimit };
    var lost = new FakeMember();
    var entered = NewSource();
    var gate = NewSource();
    CollabMembership? membership = null;

    async Task EnterAsync()
    {
      await JoinAsync(slow);
      membership = await JoinAsync(lost);
    }

    if (!openedMeanwhile)
    {
      await EnterAsync();
    }

    var call = AfterReceivedAsync(async _ =>
    {
      if (openedMeanwhile)
      {
        await EnterAsync();
      }

      slow.RecheckEntered = entered;
      slow.RecheckGate = gate;
      lost.Allowed = false;
    });
    await entered.Task.WaitAsync(Long);
    time.Advance(TimeSpan.FromSeconds(5));

    await Assert.ThrowsAnyAsync<OperationCanceledException>(() => call);
    Assert.Equal([CollabCloseReason.AccessUnknown], slow.Closes);
    Assert.Equal([CollabCloseReason.AccessUnknown], lost.Closes);
    await AssertWritesNothingAsync(membership!);
    gate.SetResult();
  }

  [Fact]
  public async Task GoesOnAfterACheckThatFails()
  {
    var failing = new FakeMember();
    var lost = new FakeMember();
    var allowed = new FakeMember();
    await JoinAsync(failing);
    var membership = await JoinAsync(lost);
    await JoinAsync(allowed);

    var closed = await AfterReceivedAsync(_ =>
    {
      failing.RecheckFailure = new InvalidOperationException("the policy failed");
      lost.Allowed = false;

      return Task.CompletedTask;
    });

    Assert.Equal(2, closed);
    Assert.Equal([CollabCloseReason.AccessUnknown], failing.Closes);
    Assert.Equal([CollabCloseReason.Forbidden], lost.Closes);
    Assert.Empty(allowed.Closes);
    await AssertWritesNothingAsync(membership);
  }

  [Fact]
  public async Task ClosesNobodyWhoseCheckIsFine()
  {
    var first = await JoinAsync();
    var second = await JoinAsync();

    Assert.Equal(0, await AfterReceivedAsync(_ => Task.CompletedTask));
    Assert.Empty(first.Closes);
    Assert.Empty(second.Closes);
  }

  /// <summary>
  /// The time limit is for the checks. A document that is busy for longer must
  /// not keep its members unchecked.
  /// </summary>
  [Fact]
  public async Task WaitsForABusyDocumentOpenedMeanwhile()
  {
    var lost = new FakeMember();
    var entered = NewSource();
    var gate = NewSource();
    var joining = new FakeMember { RecheckEntered = entered, RecheckGate = gate };
    var changed = NewSource();
    CollabMembership? membership = null;
    Task? joined = null;

    var call = AfterReceivedAsync(async _ =>
    {
      membership = await JoinAsync(lost);
      lost.Allowed = false;
      // Its access check holds the document.
      joined = manager.JoinAsync(DocId, joining, CancellationToken.None).AsTask();
      await entered.Task;
      changed.SetResult();
    });
    await changed.Task.WaitAsync(Long);
    await Task.Delay(Short);
    time.Advance(TimeSpan.FromSeconds(5));
    gate.SetResult();
    await joined!;

    Assert.Equal(1, await call);
    Assert.Equal([CollabCloseReason.Forbidden], lost.Closes);
    await AssertWritesNothingAsync(membership!);
  }

  /// <summary>What the member still sends reaches nobody.</summary>
  private async Task AssertWritesNothingAsync(CollabMembership membership)
  {
    var later = new FakeMember();
    await JoinAsync(later);
    await membership.ReceiveAsync(
        SyncWire.Encode(new SyncUpdateFrame(YDocs.UpdateAppending(YDocs.NewClient(), " stolen"))));

    Assert.Empty(later.Received.OfType<SyncUpdateFrame>());
  }

  private async Task AssertGivenUpAsync()
  {
    using var limit = new CancellationTokenSource(Short);
    var ran = false;

    await Assert.ThrowsAsync<CollabStillReceivingException>(() => AfterReceivedAsync(
        _ =>
        {
          ran = true;

          return Task.CompletedTask;
        },
        limit.Token));

    Assert.False(ran);
  }

  private Task<int> AfterReceivedAsync(Func<CancellationToken, Task> change, CancellationToken cancellationToken = default)
  {
    return ((ICollabRoomManager)manager).AfterReceivedAsync(DocId, change, cancellationToken).AsTask().WaitAsync(Long, CancellationToken.None);
  }

  private async Task<FakeMember> JoinAsync(bool reading = false)
  {
    var member = new FakeMember { Reading = reading ? NewSource() : null };
    await JoinAsync(member);

    return member;
  }

  private async Task<CollabMembership> JoinAsync(FakeMember member)
  {
    var result = await manager.JoinAsync(DocId, member);
    Assert.Equal(CollabJoinStatus.Joined, result.Status);

    return result.Membership!;
  }

  private static TaskCompletionSource NewSource()
  {
    return new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
  }
}
