using System.Security.Claims;
using Blok.Server.Collab;
using Blok.Server.Yjs;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Blok.Server.AspNetCore.Tests.Collab;

/// <summary>
/// Words that came before a right was taken away, while the document was busy.
/// Real Kestrel, so the messages wait where they wait in a live server.
/// </summary>
public sealed class SyncAfterReceivedTests
{
  private static readonly string Filler = new('w', 9000);

  private readonly WriteHook hook = new();

  [Fact]
  public async Task WhatCameBeforeARightWasTakenAwayIsKept()
  {
    await using var app = await StartAsync();
    await using var ben = await JoinAsync(app);
    var release = await BusyAsync(app);

    for (var i = 0; i < 5; i++)
    {
      await ben.WriteAsync($"early{i}-");
    }

    await Task.Delay(200);
    var call = AfterReceivedAsync(app, async _ =>
    {
      await ben.WriteAsync("late-");
      await Task.Delay(200, CancellationToken.None);
      hook.Writes = false;
    });
    await Task.Delay(200);
    await release();
    await call.WaitAsync(Deadline.Token());

    Assert.Equal(["kept", "kept", "kept", "kept", "kept", "read-only"], await ben.AnswersAsync(6));
  }

  /// <summary>A plain recheck takes the right away at once: words that still wait are lost.</summary>
  [Fact]
  public async Task APlainRecheckRefusesTheWordsThatStillWait()
  {
    await using var app = await StartAsync();
    await using var ben = await JoinAsync(app);
    var release = await BusyAsync(app);

    for (var i = 0; i < 3; i++)
    {
      await ben.WriteAsync($"early{i}-");
    }

    await Task.Delay(200);
    // The change that keeps the document busy has a recheck of its own.
    hook.AllowOnce();
    var recheck = app.Fakes.Manager.RecheckAccessAsync(SyncApp.Doc).AsTask();
    await release();
    await recheck.WaitAsync(Deadline.Token());

    Assert.Equal(["kept", "read-only", "read-only"], await ben.AnswersAsync(3));
  }

  /// <summary>A refusal waits for its place too: the words before it are kept.</summary>
  [Fact]
  public async Task WordsBeforeARefusedFrameAreKept()
  {
    await using var app = await StartAsync();
    await using var ben = await JoinAsync(app);
    var release = await BusyAsync(app);

    await ben.WriteAsync("one-");
    await ben.WriteAsync("two-");
    await ben.Client.SendTextAsync("not a sync frame");
    await Task.Delay(200);
    await release();

    Assert.Equal(["kept", "kept"], await ben.AnswersAsync(2));
    Assert.Equal(1003, (await ben.Client.ReceiveCloseAsync()).Status);
  }

  /// <summary>A client that is gone cannot hold a change up, whatever it left unread.</summary>
  [Fact]
  public async Task AConnectionThatEndedIsNotWaitedFor()
  {
    await using var app = await StartAsync();
    await using var ada = await JoinAsync(app);
    var release = await BusyAsync(app);

    for (var i = 0; i < 3; i++)
    {
      await ada.WriteAsync($"{i}-");
    }

    await Task.Delay(100);
    var call = AfterReceivedAsync(app, _ => Task.CompletedTask);
    await Task.Delay(100);
    ada.Client.Socket.Abort();
    await Task.Delay(100);
    await release();

    await call.WaitAsync(Deadline.Token());
  }

  [Fact]
  public async Task AMessageThatNeverEndsIsNotWaitedFor()
  {
    await using var app = await StartAsync();
    await using var ben = await JoinAsync(app);
    await ben.Client.SendFragmentAsync([0, 2], endOfMessage: false);
    await Task.Delay(100);

    await AfterReceivedAsync(app, _ => Task.CompletedTask).WaitAsync(Deadline.Token());
  }

  [Fact]
  public async Task AFloodAfterTheCallDoesNotHoldIt()
  {
    await using var app = await StartAsync(options =>
    {
      options.CollabInboundFramesPerSecond = 1_000_000;
      options.CollabInboundBurstFrames = 1_000_000;
    });
    await using var ben = await JoinAsync(app);
    using var stop = new CancellationTokenSource();
    var flood = Task.Run(async () =>
    {
      // An unknown message: the room drops it.
      while (!stop.IsCancellationRequested)
      {
        await ben.Client.SendRawAsync([99, .. new byte[5000]]);
      }
    });

    for (var i = 0; i < 5; i++)
    {
      await AfterReceivedAsync(app, _ => Task.CompletedTask).WaitAsync(Deadline.Token());
    }

    await stop.CancelAsync();
    await flood;
  }

  /// <summary>What waits for a busy document is bounded, so a client that keeps sending is held up.</summary>
  [Fact]
  public async Task ABusyDocumentStopsReadingAClientThatKeepsSending()
  {
    await using var app = await StartAsync();
    await using var ben = await JoinAsync(app);
    var release = await BusyAsync(app);
    var frame = new byte[64 * 1024];
    var sent = 0;
    var sending = Task.CompletedTask;

    // Far more than the read-ahead and the buffers under it.
    while (sent < 1000)
    {
      sending = ben.Client.SendRawAsync(frame);
      sent++;

      try
      {
        await sending.WaitAsync(TimeSpan.FromSeconds(1));
      }
      catch (TimeoutException)
      {
        break;
      }
    }

    Assert.InRange(sent, 16, 999);
    ben.Client.Socket.Abort();
    await release();
    await Assert.ThrowsAnyAsync<Exception>(() => sending);
  }

  private Task<SyncApp> StartAsync(Action<BlokServerOptions>? configure = null)
  {
    var operations = new FakeCollabOperationStore();

    return SyncApp.StartAsync(
        configure: configure,
        services: services => services
            .AddSingleton<ICollabOperationStore>(operations)
            .AddSingleton<IBlokAuthorization>(hook),
        fakes: new SyncFakes(null, operations),
        kestrel: true);
  }

  private static Task<int> AfterReceivedAsync(SyncApp app, Func<CancellationToken, Task> change)
  {
    return ((ICollabRoomManager)app.Fakes.Manager).AfterReceivedAsync(SyncApp.Doc, change).AsTask();
  }

  /// <summary>Keeps the document from serving anything until the answer is called.</summary>
  private static async Task<Func<Task>> BusyAsync(SyncApp app)
  {
    var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var free = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var held = AfterReceivedAsync(app, async _ =>
    {
      entered.SetResult();
      await free.Task;
    });
    await entered.Task.WaitAsync(Deadline.Token());

    return async () =>
    {
      free.SetResult();
      await held.WaitAsync(Deadline.Token());
    };
  }

  private static async Task<Writer> JoinAsync(SyncApp app)
  {
    var client = await app.ConnectAsync(protocols: [SyncApp.ProtocolV2, SyncApp.AccessToken]);
    var doc = YDocs.NewClient();
    var lineage = (await client.ReceiveAsync<BlokControlFrame>()).Tag.Lineage;
    await client.SendAsync(new SyncStep1Frame(YDocs.StateVector(doc)));
    YDocs.Apply(doc, (await client.ReceiveAsync<SyncStep2Frame>()).Update);

    return new Writer(client, doc, lineage);
  }

  private sealed class Writer(SyncClient client, YDoc doc, string lineage) : IAsyncDisposable
  {
    private int sent;

    internal SyncClient Client => client;

    /// <summary>One operation, bigger than one read of the framing, without waiting for its answer.</summary>
    internal Task WriteAsync(string text)
    {
      return client.SendAsync(new OperationFrame(lineage, $"{++sent:x32}", YDocs.UpdateAppending(doc, text + Filler)));
    }

    /// <summary>What became of the operations, in the order of the answers.</summary>
    internal async Task<List<string>> AnswersAsync(int count)
    {
      var answers = new List<string>();

      while (answers.Count < count)
      {
        switch (await client.ReceiveAsync())
        {
          case AcknowledgementFrame:
            answers.Add("kept");
            break;
          case RejectionFrame refused:
            answers.Add(refused.Code);
            break;
        }
      }

      return answers;
    }

    public ValueTask DisposeAsync() => client.DisposeAsync();
  }

  private sealed class WriteHook : IBlokAuthorization
  {
    private int left = int.MaxValue;

    internal bool Writes { set => Volatile.Write(ref left, value ? int.MaxValue : 0); }

    /// <summary>The next question is answered with yes, and all after it with no.</summary>
    internal void AllowOnce() => Volatile.Write(ref left, 1);

    public ValueTask<bool> CanReadDocumentAsync(
        ClaimsPrincipal user, string documentId, CancellationToken cancellationToken = default)
    {
      return ValueTask.FromResult(true);
    }

    public ValueTask<bool> CanWriteDocumentAsync(
        ClaimsPrincipal user, string documentId, CancellationToken cancellationToken = default)
    {
      return ValueTask.FromResult(Interlocked.Decrement(ref left) >= 0);
    }
  }
}
