using System.Text.Json.Nodes;
using Blok.Server.Mcp.Core;
using Blok.Server.Mcp.Live;
using Blok.Server.Mcp.Outbound;
using Blok.Server.Runtime;
using Xunit;

namespace Blok.Server.Mcp.Tests;

/// <summary>An open starts a read of the document for the first call. Opens and closes must not pile them up.</summary>
public sealed class ReadsAheadTests : IClassFixture<BundleFixture>, IDisposable
{
  private readonly string dir = Directory.CreateTempSubdirectory("blok-mcp-ahead-").FullName;
  private readonly BundleFixture fixture;

  public ReadsAheadTests(BundleFixture fixture)
  {
    this.fixture = fixture;
    File.WriteAllText(Path.Combine(dir, "doc.json"), """{"blocks":[]}""");
  }

  public void Dispose()
  {
    Directory.Delete(dir, recursive: true);
  }

  /// <summary>Has no free engine for a read ahead until Free is set.</summary>
  private sealed class BusyRuntime(IBlokRuntime real) : IBlokRuntime
  {
    private readonly Lock gate = new();
    private int asked;
    private int waiting;

    internal TaskCompletionSource Free { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

    internal int Most { get; private set; }

    internal (int Asked, int Waiting) Counts
    {
      get
      {
        lock (gate)
        {
          return (asked, waiting);
        }
      }
    }

    public ValueTask<string> InvokeAsync(string operation, string inputJson, TimeSpan? timeout = null, CancellationToken cancellationToken = default)
    {
      return real.InvokeAsync(operation, inputJson, timeout, cancellationToken);
    }

    public async ValueTask<string> InvokeUntilAsync(
        string operation, string inputJson, TimeSpan? timeout, long? allocationBudgetBytes, IReadOnlyList<string> documents, bool brings, CancellationToken gone, CancellationToken cancellationToken = default)
    {
      lock (gate)
      {
        asked++;
        waiting++;
        Most = Math.Max(Most, waiting);
      }
      try
      {
        await Free.Task.WaitAsync(gone);
      }
      finally
      {
        lock (gate)
        {
          waiting--;
        }
      }

      return await real.InvokeAsync(operation, inputJson, timeout, cancellationToken);
    }

    internal async Task SettlesAsync(int wantAsked, int wantWaiting)
    {
      for (var tries = 0; tries < 500 && Counts != (wantAsked, wantWaiting); tries++)
      {
        await Task.Delay(10);
      }
      Assert.Equal((wantAsked, wantWaiting), Counts);
    }
  }

  [Fact]
  public async Task APersonHasAtMostTwoReadsAheadAndClosingEndsThem()
  {
    var runtime = new BusyRuntime(fixture.Host.Bundle.Runtime);
    await using var core = new McpServerCore(
        new McpBundle(runtime), new McpConfig { Source = new McpSourceConfig.Files(dir), MaxHandlesPerPrincipal = 8 }, new McpHttpCaller());
    var alice = await core.CallerAsync("alice", "desk", null, CancellationToken.None);
    var bob = await core.CallerAsync("bob", "desk", null, CancellationToken.None);

    async Task<string> OpenAsync(McpCaller who)
    {
      var opened = await core.CallToolAsync("blok_open", new JsonObject { ["documentId"] = "doc" }, who, null, CancellationToken.None);

      return McpJson.String(opened.Answer?["structuredContent"]?["handle"])!;
    }
    Task CloseAsync(string handle) => core.CallToolAsync("blok_close", new JsonObject { ["handle"] = handle }, alice, null, CancellationToken.None);

    var handles = new List<string>();

    for (var open = 0; open < 5; open++)
    {
      handles.Add(await OpenAsync(alice));
    }
    await runtime.SettlesAsync(2, 2);
    await OpenAsync(bob);
    await runtime.SettlesAsync(3, 3);
    foreach (var handle in handles)
    {
      await CloseAsync(handle);
    }
    await runtime.SettlesAsync(3, 1);
    for (var pair = 0; pair < 100; pair++)
    {
      await CloseAsync(await OpenAsync(alice));
    }
    var asked = runtime.Counts.Asked;

    await runtime.SettlesAsync(asked, 1);
    Assert.True(asked > 3);
    Assert.Equal(3, runtime.Most);
    // An engine is free: the places are too, and an open still reads ahead.
    runtime.Free.SetResult();
    await runtime.SettlesAsync(asked, 0);
    await OpenAsync(alice);
    await runtime.SettlesAsync(asked + 1, 0);
  }

  [Theory]
  [InlineData(true)]
  [InlineData(false)]
  public async Task ARoomThatEndsOrClosesNeedsNoReadAhead(bool closes)
  {
    var (room, _) = await LiveRoomTests.OpenAsync();
    var runtime = new BusyRuntime(fixture.Host.Bundle.Runtime);
    var session = new LiveSession(
        room, new McpBundle(runtime), new McpConfig { Sync = new McpSync("ws://127.0.0.1:1/sync", null) }.SurfaceFlags(), StoredFaults.Caller, true, "", null,
        new LiveVersionHistory(new McpHttpCaller(), "ws://127.0.0.1:1/sync/doc", null, null), TimeSpan.FromMilliseconds(50));

    await room.Loop.RunAsync(session.Start);
    var reads = new ReadsAhead();

    session.Prepare(new ReadAhead(reads.Start("alice")!, CancellationToken.None));
    await runtime.SettlesAsync(1, 1);
    Assert.NotNull(reads.Start("alice"));
    Assert.Null(reads.Start("alice"));
    if (closes)
    {
      await session.CloseAsync("closed");
    }
    else
    {
      await room.Loop.RunAsync(() => room.EndWith(new RoomEnd(false, "forbidden")));
    }
    await runtime.SettlesAsync(1, 0);
    await Task.Delay(50);
    Assert.NotNull(reads.Start("alice"));
    await room.CloseAsync();
  }

  [Fact]
  public async Task ACallNobodyNeedsEndsOnlyWhileItWaits()
  {
    const string Script = """
        let calls = 0;
        globalThis.blokServerInvoke = (operation, input) => {
          calls += 1;
          if (operation === 'spin') { const until = Date.now() + Number(input); while (Date.now() < until) {} }
          return String(calls);
        };
        """;
    var runtime = new JintBlokRuntime(Script, 1);
    using var gone = new CancellationTokenSource();
    var running = Task.Run(async () => await runtime.InvokeUntilAsync("spin", "600", null, null, [], false, gone.Token));

    await Task.Delay(200);
    var waiting = runtime.InvokeUntilAsync("count", "0", null, null, [], false, gone.Token).AsTask();

    await gone.CancelAsync();
    await Assert.ThrowsAnyAsync<OperationCanceledException>(() => waiting);
    Assert.False(running.IsCompleted);
    Assert.Equal("1", await running);
    // The same engine serves the next call.
    Assert.Equal("2", await runtime.InvokeAsync("count", "0"));
  }
}
