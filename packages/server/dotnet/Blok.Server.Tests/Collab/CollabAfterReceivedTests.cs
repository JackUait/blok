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
    Assert.Equal(CollabJoinStatus.Joined, (await manager.JoinAsync(DocId, member)).Status);

    return member;
  }

  private static TaskCompletionSource NewSource()
  {
    return new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
  }
}
