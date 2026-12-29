using System.Security.Claims;
using Blok.Server.Collab;
using Blok.Server.Yjs;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Blok.Server.AspNetCore.Tests.Collab;

/// <summary>What becomes of words that wait behind a busy document when the socket has more to say.</summary>
public sealed class SyncWaitingWordsTests
{
  private static readonly string Filler = new('w', 9000);

  private readonly GatedAuthorization gate = new();

  [Fact]
  public async Task WordsBeforeACloseAreKept()
  {
    var (kept, _) = await WaitAsync(words: 5, close: true);

    Assert.Equal(5, kept);
  }

  /// <summary>The client answers every ping, so a busy document must not look like a dead client.</summary>
  [Theory]
  [InlineData(1)]
  [InlineData(5)]
  public async Task AClientThatAnswersPingsStaysWhileItsWordsWait(int words)
  {
    var (kept, aborted) = await WaitAsync(words);

    Assert.Equal((words, false), (kept, aborted));
  }

  /// <summary>A peer that never answers is cut while the document is busy, not only after it.</summary>
  [Theory]
  [InlineData(1)]
  [InlineData(5)]
  public async Task ASilentPeerIsCutWhileItsWordsWait(int words)
  {
    var (kept, aborted) = await WaitAsync(words, silent: true);

    Assert.Equal((0, true), (kept, aborted));
  }

  /// <summary>Sends words while the document is busy, and tells how many were kept.</summary>
  private async Task<(int Kept, bool Aborted)> WaitAsync(int words, bool close = false, bool silent = false)
  {
    var operations = new FakeCollabOperationStore();
    await using var app = await SyncApp.StartAsync(
        configure: options => options.CollabKeepAliveInterval = TimeSpan.FromMilliseconds(close ? 0 : 200),
        services: services => services
            .AddSingleton<ICollabOperationStore>(operations)
            .AddSingleton<IBlokAuthorization>(gate),
        fakes: new SyncFakes(null, operations),
        kestrel: true);
    await using var client = await app.ConnectAsync(protocols: [SyncApp.ProtocolV2, SyncApp.AccessToken]);
    var doc = YDocs.NewClient();
    var lineage = (await client.ReceiveAsync<BlokControlFrame>()).Tag.Lineage;
    await client.SendAsync(new SyncStep1Frame(YDocs.StateVector(doc)));
    YDocs.Apply(doc, (await client.ReceiveAsync<SyncStep2Frame>()).Update);

    // The recheck runs inside the room lane, so a held hook holds the lane.
    gate.Hold();
    var recheck = app.Fakes.Manager.RecheckAccessAsync(SyncApp.Doc).AsTask();
    await gate.Entered.WaitAsync(Deadline.Token());
    // Receiving is also what answers the pings.
    var answers = silent ? null : CountKeptAsync(client, words);

    for (var i = 1; i <= words; i++)
    {
      await client.SendAsync(new OperationFrame(lineage, $"{i:x32}", YDocs.UpdateAppending(doc, $"{i}{Filler}")));
    }

    if (close)
    {
      await client.CloseAsync();
    }

    // Many times the keep-alive timeout.
    await Task.Delay(2000);
    answers ??= CountKeptAsync(client, words);

    if (silent)
    {
      // Receiving would answer the pings of a socket that was not cut.
      return await answers.WaitAsync(TimeSpan.FromSeconds(1));
    }

    gate.Release();
    await recheck.WaitAsync(Deadline.Token());

    return await answers;
  }

  private static async Task<(int Kept, bool Aborted)> CountKeptAsync(SyncClient client, int words)
  {
    var kept = 0;

    try
    {
      while (kept < words && await client.ReceiveOrCloseAsync() is { } message)
      {
        kept += message is AcknowledgementFrame ? 1 : 0;
      }

      return (kept, false);
    }
    catch (System.Net.WebSockets.WebSocketException)
    {
      return (kept, true);
    }
  }

  private sealed class GatedAuthorization : IBlokAuthorization
  {
    private readonly TaskCompletionSource entered = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private volatile TaskCompletionSource? held;

    internal Task Entered => entered.Task;

    internal void Hold() => held = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

    internal void Release() => held?.TrySetResult();

    public async ValueTask<bool> CanReadDocumentAsync(
        ClaimsPrincipal user, string documentId, CancellationToken cancellationToken = default)
    {
      if (held is { } wait)
      {
        entered.TrySetResult();
        await wait.Task;
      }

      return true;
    }

    public ValueTask<bool> CanWriteDocumentAsync(
        ClaimsPrincipal user, string documentId, CancellationToken cancellationToken = default)
    {
      return ValueTask.FromResult(true);
    }
  }
}
