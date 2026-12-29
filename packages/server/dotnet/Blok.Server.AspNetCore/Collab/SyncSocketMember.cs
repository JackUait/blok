using System.Buffers;
using System.Net.WebSockets;
using System.Runtime.CompilerServices;
using System.Threading.Channels;
using Blok.Server.Collab;

namespace Blok.Server.AspNetCore.Collab;

/// <summary>
/// One WebSocket as the room sees it. The room calls <see cref="Send"/> and
/// <see cref="Close"/> inside its lane, so both only enqueue onto an
/// outbound channel that a single pump task drains onto the socket; the
/// receive loop never sends, so the socket's one-sender rule holds.
///
/// Inbound frames are metered by <see cref="SyncInboundBudget"/> before they
/// reach the room; over budget is closed 1008 rather than served.
///
/// Backpressure: a frame is accepted while the backlog queued BEFORE it is
/// within budget, so one large SyncStep2 always fits and memory is bounded by
/// budget + one frame. A consumer that falls further behind is closed 1008
/// rather than buffered without limit — it resyncs on reconnect.
/// </summary>
internal sealed class SyncSocketMember : ICollabMember
{
  private const int ReceiveBufferSize = 16 * 1024;

  /// <summary>
  /// Every receive costs a loop turn however few bytes it carries, so a
  /// message sent as empty or one-byte fragments would spend the server's
  /// CPU for almost nothing — and the budget only sees a message once it
  /// ends. A message may therefore take this many receives plus one per
  /// <see cref="MinBytesPerReceive"/> of its bytes: far more than any real
  /// transport needs (a stream read hands back at least a TCP segment),
  /// and the flood is closed at the seventeenth fragment.
  /// </summary>
  private const int ReceiveSlack = 16;

  private const int MinBytesPerReceive = 64;

  /// <summary>
  /// What a connection may have waiting for the room, as Kestrel's transport
  /// buffers by default. What is over it counts as sent later.
  /// </summary>
  private const long ReadAheadLimit = 1024 * 1024;

  private const int MessageOverhead = 128;

  /// <summary>
  /// How long a socket the runtime closed on a refused frame stays open for
  /// its close to reach the wire. Short: the lease is held all that time.
  /// </summary>
  private static readonly TimeSpan FaultCloseGrace = TimeSpan.FromSeconds(1);

  /// <summary>How long a peer gets to answer our close before the socket is torn down.</summary>
  private static readonly TimeSpan DefaultCloseGrace = TimeSpan.FromSeconds(5);

  /// <summary>
  /// How long our close may wait behind a message the peer does not take. The
  /// default keep-alive gives a silent peer as long. Sooner would cut a slow
  /// one in the middle of a message it is still taking.
  /// </summary>
  private static readonly TimeSpan DefaultStuckClose = TimeSpan.FromSeconds(45);

  private readonly Channel<Outbound> outbound = Channel.CreateUnbounded<Outbound>(
      new UnboundedChannelOptions { SingleReader = true, SingleWriter = false });
  private readonly Channel<Inbound> ahead = Channel.CreateUnbounded<Inbound>(
      new UnboundedChannelOptions { SingleReader = true, SingleWriter = false });
  /// <summary>Written when the read-ahead may take more, or must stop.</summary>
  private readonly Channel<bool> space = Channel.CreateBounded<bool>(
      new BoundedChannelOptions(1) { FullMode = BoundedChannelFullMode.DropWrite });
  private readonly TaskCompletionSource served = new(TaskCreationOptions.RunContinuationsAsynchronously);
  private long aheadBytes;
  private bool serving;
  private readonly long maxQueuedBytes;
  private readonly TimeSpan closeGrace;
  private readonly TimeSpan stuckClose;
  private readonly TimeProvider time;
  private readonly SyncInboundBudget? inbound;
  private readonly Func<CancellationToken, ValueTask<bool>>? recheckAccess;
  private readonly TaskCompletionSource closing = new(TaskCreationOptions.RunContinuationsAsynchronously);
  private long queuedBytes;
  private StrongBox<SyncCloseFrame>? requestedClose;

  internal SyncSocketMember(
      bool canWrite,
      bool acceptsControlFrames,
      long maxQueuedBytes,
      SyncInboundBudget? inbound = null,
      TimeSpan? closeGrace = null,
      string? actorId = null,
      CollabOperationSource protocolSource = CollabOperationSource.ClientV1,
      Func<CancellationToken, ValueTask<bool>>? recheckAccess = null,
      TimeProvider? time = null,
      bool followsAccess = false,
      TimeSpan? stuckClose = null)
  {
    CanWrite = canWrite;
    AcceptsControlFrames = acceptsControlFrames;
    this.maxQueuedBytes = maxQueuedBytes;
    this.inbound = inbound;
    this.closeGrace = closeGrace ?? DefaultCloseGrace;
    this.stuckClose = stuckClose ?? DefaultStuckClose;
    ActorId = actorId;
    ProtocolSource = protocolSource;
    FollowsAccess = followsAccess;
    this.recheckAccess = recheckAccess;
    this.time = time ?? TimeProvider.System;
  }

  /// <summary>Set by the recheck inside the room's lane, which is also where it is read.</summary>
  public bool CanWrite { get; internal set; }

  public bool AcceptsControlFrames { get; }

  public string? ActorId { get; }

  public CollabOperationSource ProtocolSource { get; }

  public bool FollowsAccess { get; }

  public ValueTask<bool> RecheckAccessAsync(CancellationToken cancellationToken)
  {
    return recheckAccess?.Invoke(cancellationToken) ?? ValueTask.FromResult(true);
  }

  public Task WorkedThroughAsync()
  {
    if (!Volatile.Read(ref serving) || served.Task.IsCompleted)
    {
      return Task.CompletedTask;
    }

    var mark = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

    // Nothing more is read once the line is complete; the rest is still served.
    return ahead.Writer.TryWrite(new Inbound(null, null, mark))
        ? Task.WhenAny(mark.Task, served.Task)
        : served.Task;
  }

  /// <summary>The close that won, once one was requested.</summary>
  internal SyncCloseFrame? RequestedClose => Volatile.Read(ref requestedClose)?.Value;

  public void Send(byte[] frame)
  {
    if (RequestedClose is not null)
    {
      return;
    }

    var backlog = Interlocked.Add(ref queuedBytes, frame.Length) - frame.Length;

    if (backlog > maxQueuedBytes)
    {
      RequestClose(SyncClose.SlowConsumer);

      return;
    }

    // False only after a close completed the writer; that frame is moot.
    outbound.Writer.TryWrite(new Outbound(frame, null));
  }

  public void Close(CollabCloseReason reason)
  {
    RequestClose(SyncClose.For(reason));
  }

  /// <summary>Queues a close; Forbidden overtakes it so revoked members cannot drain queued frames.</summary>
  internal void RequestClose(SyncCloseFrame close)
  {
    var box = new StrongBox<SyncCloseFrame>(close);

    var previous = close == SyncClose.Forbidden
        ? Interlocked.Exchange(ref requestedClose, box)
        : Interlocked.CompareExchange(ref requestedClose, box, null);

    if (previous is not null)
    {
      return;
    }

    outbound.Writer.TryWrite(new Outbound(null, close));
    outbound.Writer.TryComplete();
    closing.TrySetResult();
  }

  /// <summary>
  /// Pumps outbound frames and reads inbound ones until the peer closes, the
  /// request aborts, or a requested close goes unanswered for the grace
  /// period. Leaves the room and frees the connection slot BEFORE answering
  /// the peer's close, so a reconnecting client never races its own slot. A
  /// socket that failed on its own keeps its slot until it is let go.
  /// </summary>
  internal async Task RunAsync(
      WebSocket socket,
      CollabMembership? membership,
      int maxMessageBytes,
      IDisposable? lease,
      CancellationToken requestAborted)
  {
    using var receiving = CancellationTokenSource.CreateLinkedTokenSource(requestAborted);
    var pump = PumpAsync(socket, receiving, requestAborted);
    _ = CutWhenTheCloseIsStuckAsync(pump, receiving);
    var faulted = false;

    try
    {
      faulted = await ReceiveLoopAsync(socket, membership, maxMessageBytes, receiving.Token);
    }
    finally
    {
      if (membership is not null)
      {
        await membership.LeaveAsync();
      }

      // A faulted socket stays open below, so it keeps its lease until then.
      if (!faulted)
      {
        lease?.Dispose();
      }

      RequestClose(SyncClose.Normal);

      try
      {
        try
        {
          await pump.WaitAsync(closeGrace, CancellationToken.None);
        }
        catch (TimeoutException)
        {
          socket.Abort();
        }

        if (faulted)
        {
          await AwaitPeerAfterFaultAsync(requestAborted);
        }
      }
      finally
      {
        if (faulted)
        {
          lease?.Dispose();
        }
      }
    }
  }

  /// <summary>
  /// A frame RFC 6455 refuses (1002, 1007) is closed by the runtime's socket,
  /// which then marks itself Aborted without tearing down. Disposing it in that
  /// state aborts the HTTP connection (ASP.NET's AbortStream), and Kestrel drops
  /// the close frame its transport has not written yet. So the peer gets a
  /// short grace to end its side first.
  /// </summary>
  private async Task AwaitPeerAfterFaultAsync(CancellationToken requestAborted)
  {
    try
    {
      await Task.Delay(closeGrace < FaultCloseGrace ? closeGrace : FaultCloseGrace, time, requestAborted);
    }
    catch (OperationCanceledException)
    {
    }
  }

  private async Task CutWhenTheCloseIsStuckAsync(Task pump, CancellationTokenSource receiving)
  {
    if (await Task.WhenAny(closing.Task, pump) == pump)
    {
      return;
    }

    try
    {
      await pump.WaitAsync(stuckClose, CancellationToken.None);
    }
    catch (TimeoutException)
    {
      TryCancel(receiving, TimeSpan.Zero);
    }
  }

  private static bool IsSocketGone(Exception error)
  {
    return error is WebSocketException
        or IOException
        or ObjectDisposedException
        or OperationCanceledException;
  }

  private async Task PumpAsync(
      WebSocket socket,
      CancellationTokenSource receiving,
      CancellationToken cancellationToken)
  {
    try
    {
      await foreach (var item in outbound.Reader.ReadAllAsync(cancellationToken))
      {
        if (item.Frame is { } frame)
        {
          if (RequestedClose != SyncClose.Forbidden)
          {
            await socket.SendAsync(
                frame,
                WebSocketMessageType.Binary,
                endOfMessage: true,
                cancellationToken);
          }

          Interlocked.Add(ref queuedBytes, -frame.Length);

          continue;
        }

        var close = RequestedClose ?? item.Close!.Value;
        await socket.CloseOutputAsync(close.Status, close.Reason, cancellationToken);
        // The peer now owes us its close; do not wait for it forever.
        TryCancel(receiving, closeGrace);

        return;
      }
    }
    catch (Exception error) when (IsSocketGone(error))
    {
      TryCancel(receiving, TimeSpan.Zero);
    }
  }

  /// <summary>RunAsync may already have torn the source down after a pump that overran the grace.</summary>
  private static void TryCancel(CancellationTokenSource source, TimeSpan after)
  {
    try
    {
      source.CancelAfter(after);
    }
    catch (ObjectDisposedException)
    {
    }
  }

  /// <summary>True when the socket failed a receive on its own: a refused frame, or a dropped peer.</summary>
  private async Task<bool> ReceiveLoopAsync(
      WebSocket socket,
      CollabMembership? membership,
      int maxMessageBytes,
      CancellationToken cancellationToken)
  {
    var reading = ReadAheadAsync(socket, membership is not null, maxMessageBytes, cancellationToken);

    try
    {
      if (membership is not null)
      {
        Volatile.Write(ref serving, true);
        await ServeAsync(membership, cancellationToken);
      }
    }
    catch (Exception error) when (IsSocketGone(error))
    {
      // Our own abort lands here as a cancelled wait for the room.
      return false;
    }
    finally
    {
      served.TrySetResult();
      space.Writer.TryWrite(true);
    }

    return await reading;
  }

  /// <summary>Hands the room one message after the other, in the order they came.</summary>
  private async Task ServeAsync(CollabMembership membership, CancellationToken cancellationToken)
  {
    await foreach (var item in ahead.Reader.ReadAllAsync(cancellationToken))
    {
      if (item.Mark is not null)
      {
        item.Mark.TrySetResult();

        continue;
      }

      if (RequestedClose is null)
      {
        if (item.Close is { } close)
        {
          RequestClose(close);
        }
        else if (inbound?.Allows(item.Frame!) == false)
        {
          RequestClose(SyncClose.InboundRateExceeded);
        }
        else
        {
          await membership.ReceiveAsync(item.Frame!, cancellationToken);
        }
      }

      if (Interlocked.Add(ref aheadBytes, -item.Cost) < ReadAheadLimit)
      {
        space.Writer.TryWrite(true);
      }
    }
  }

  /// <summary>
  /// Reads messages while the room works on earlier ones, so that
  /// <see cref="WorkedThroughAsync"/> knows what came. A message is taken while
  /// the ones before it are within <see cref="ReadAheadLimit"/>.
  /// </summary>
  /// <returns>True when the socket failed a receive on its own.</returns>
  private async Task<bool> ReadAheadAsync(
      WebSocket socket,
      bool joined,
      int maxMessageBytes,
      CancellationToken cancellationToken)
  {
    var buffer = ArrayPool<byte>.Shared.Rent(ReceiveBufferSize);
    using var message = new MemoryStream();
    // With no membership (a rejected handshake), or once a close was
    // requested, frames are read only to reach the peer's close.
    var discarding = !joined;
    var receives = 0;

    try
    {
      while (true)
      {
        while (!discarding && Interlocked.Read(ref aheadBytes) >= ReadAheadLimit)
        {
          await space.Reader.ReadAsync(cancellationToken);

          if (served.Task.IsCompleted)
          {
            return false;
          }
        }

        var result = await socket.ReceiveAsync(buffer.AsMemory(), cancellationToken);

        if (result.MessageType == WebSocketMessageType.Close)
        {
          return false;
        }

        if (discarding || RequestedClose is not null)
        {
          discarding = true;

          continue;
        }

        var received = message.Length + result.Count;
        // Refused only after the messages before it are served.
        SyncCloseFrame? refusal =
            result.MessageType == WebSocketMessageType.Text ? SyncClose.TextFrame
            : ++receives > ReceiveSlack + (received / MinBytesPerReceive) ? SyncClose.InboundRateExceeded
            : received > maxMessageBytes ? SyncClose.TooBig
            : null;

        if (refusal is not null)
        {
          ahead.Writer.TryWrite(new Inbound(null, refusal, null));
          discarding = true;

          continue;
        }

        message.Write(buffer, 0, result.Count);

        if (!result.EndOfMessage)
        {
          continue;
        }

        var item = new Inbound(message.ToArray(), null, null);
        message.SetLength(0);
        receives = 0;
        Interlocked.Add(ref aheadBytes, item.Cost);
        ahead.Writer.TryWrite(item);
      }
    }
    catch (WebSocketException) when (socket.State == WebSocketState.Aborted)
    {
      return true;
    }
    catch (Exception error) when (IsSocketGone(error))
    {
      // The peer vanished or the grace period ran out; the caller cleans up.
      // Our own abort lands here as a cancelled receive.
      return false;
    }
    finally
    {
      ahead.Writer.TryComplete();
      ArrayPool<byte>.Shared.Return(buffer);
    }
  }

  /// <summary>A message, a refusal in its place in line, or a mark that a caller waits for.</summary>
  private readonly record struct Inbound(byte[]? Frame, SyncCloseFrame? Close, TaskCompletionSource? Mark)
  {
    /// <summary>Never only the bytes: a flood of empty messages takes memory too.</summary>
    internal long Cost => Frame is null ? 0 : Frame.Length + MessageOverhead;
  }

  private readonly record struct Outbound(byte[]? Frame, SyncCloseFrame? Close);
}
