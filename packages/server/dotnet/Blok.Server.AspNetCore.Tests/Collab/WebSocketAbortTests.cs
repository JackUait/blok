using System.Net.Sockets;
using System.Net.WebSockets;
using System.Text;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Xunit;

namespace Blok.Server.AspNetCore.Tests.Collab;

/// <summary>
/// Pins what Kestrel's WebSocket hands out after an abort: Go and Rust read
/// ahead too, and must not serve buffered frames once the socket is dead.
/// </summary>
public sealed class WebSocketAbortTests
{
  private const int Frames = 200;

  [Theory]
  [InlineData(false)]
  [InlineData(true)]
  public async Task NoBufferedFrameIsReceivedAfterAnAbort(bool slowPeer)
  {
    var outcome = await ReceiveAfterAbortAsync(keepAlive: false, slowPeer);

    Assert.True(outcome.FramesWereSent, "the abort came before the frames, so it proves nothing");
    Assert.Equal(0, outcome.Frames);
    Assert.NotNull(outcome.Error);
  }

  [Theory]
  [InlineData(false)]
  [InlineData(true)]
  public async Task NoBufferedFrameIsReceivedAfterAKeepAliveTimeout(bool slowPeer)
  {
    var outcome = await ReceiveAfterAbortAsync(keepAlive: true, slowPeer);

    Assert.True(outcome.FramesWereSent, "the abort came before the frames, so it proves nothing");
    Assert.Equal(0, outcome.Frames);
    Assert.NotNull(outcome.Error);
  }

  /// <summary>Without the abort every frame arrives, so the tests above can fail.</summary>
  [Fact]
  public async Task EveryFrameIsReceivedWithoutAnAbort()
  {
    var outcome = await ReceiveAfterAbortAsync(keepAlive: null);

    Assert.Equal(Frames, outcome.Frames);
  }

  private sealed record Outcome(int Frames, string? Error, bool FramesWereSent);

  private static async Task<Outcome> ReceiveAfterAbortAsync(bool? keepAlive, bool slowPeer = false)
  {
    var outcome = new TaskCompletionSource<Outcome>(TaskCreationOptions.RunContinuationsAsynchronously);
    var sent = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var builder = WebApplication.CreateBuilder();
    builder.WebHost.UseUrls("http://127.0.0.1:0");
    await using var app = builder.Build();
    app.UseWebSockets();
    app.Map("/probe", async context =>
    {
      var accept = new WebSocketAcceptContext();

      if (keepAlive == true)
      {
        accept.KeepAliveInterval = TimeSpan.FromMilliseconds(100);
        accept.KeepAliveTimeout = TimeSpan.FromMilliseconds(200);
      }

      // Before the accept, which starts the keep-alive clock. An abort during
      // the peer's send would reset the connection under it.
      await sent.Task.WaitAsync(TimeSpan.FromSeconds(10));
      using var socket = await context.WebSockets.AcceptWebSocketAsync(accept);

      if (keepAlive == true)
      {
        var until = DateTime.UtcNow.AddSeconds(5);

        while (socket.State != WebSocketState.Aborted && DateTime.UtcNow < until)
        {
          await Task.Delay(20);
        }

        Assert.Equal(WebSocketState.Aborted, socket.State);
      }
      else if (keepAlive == false)
      {
        // One frame here means the ones behind it are here too.
        await socket.ReceiveAsync(new byte[256], CancellationToken.None);
        socket.Abort();
      }

      var framesWereSent = sent.Task.IsCompleted;
      var frames = 0;
      string? error = null;
      var buffer = new byte[256];

      try
      {
        for (var i = 0; i < Frames; i++)
        {
          await socket.ReceiveAsync(buffer, CancellationToken.None);
          frames++;
        }
      }
      catch (Exception exception)
      {
        error = exception.GetType().Name + ": " + exception.Message;
      }

      outcome.TrySetResult(new Outcome(frames, error, framesWereSent));
    });
    await app.StartAsync();

    var server = new Uri(app.Urls.Single());
    using var peer = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);
    await peer.ConnectAsync(server.Host, server.Port);
    var request =
        "GET /probe HTTP/1.1\r\n" +
        $"Host: {server.Authority}\r\n" +
        "Upgrade: websocket\r\n" +
        "Connection: Upgrade\r\n" +
        "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n" +
        "Sec-WebSocket-Version: 13\r\n\r\n";
    await peer.SendAsync(Encoding.ASCII.GetBytes(request));

    var frame = new List<byte> { 0x82, 0x80 | 100, 1, 2, 3, 4 };
    frame.AddRange(Enumerable.Repeat((byte)0, 100).Select((value, index) => (byte)(value ^ (index % 4 + 1))));
    var all = Enumerable.Repeat(frame, Frames).SelectMany(bytes => bytes).ToArray();

    if (slowPeer)
    {
      await Task.Delay(TimeSpan.FromSeconds(1));
    }

    await peer.SendAsync(all);
    sent.SetResult();

    // The peer never reads, so it never answers a ping. Reading the 101 would
    // race with the abort: a reset may throw away what was not read yet.
    return await outcome.Task.WaitAsync(TimeSpan.FromSeconds(10));
  }
}
