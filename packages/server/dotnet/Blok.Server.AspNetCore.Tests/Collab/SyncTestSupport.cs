using System.Globalization;
using System.Net;
using System.Net.WebSockets;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Blok.Server.Collab;
using Blok.Server.Yjs;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Xunit;

namespace Blok.Server.AspNetCore.Tests.Collab;

internal sealed record TicketFixture(
    [property: JsonPropertyName("secret")] string Secret,
    [property: JsonPropertyName("compatible")] string Compatible,
    [property: JsonPropertyName("docMismatch")] string DocMismatch,
    [property: JsonPropertyName("expired")] string Expired,
    [property: JsonPropertyName("malformed")] string Malformed,
    [property: JsonPropertyName("noncanonicalHeaderTicket")] string NoncanonicalHeaderTicket,
    [property: JsonPropertyName("readOnly")] string ReadOnly,
    [property: JsonPropertyName("tampered")] string Tampered,
    [property: JsonPropertyName("userTwo")] string UserTwo)
{
  internal static TicketFixture Load()
  {
    var path = Path.Combine(AppContext.BaseDirectory, "Fixtures", "tickets.json");
    var fixture = JsonSerializer.Deserialize<TicketFixture>(File.ReadAllText(path));

    return Assert.IsType<TicketFixture>(fixture);
  }

  /// <summary>A ticket the fixtures do not carry, signed with the fixture secret.</summary>
  internal string Sign(string payload)
  {
    const string header = "{\"alg\":\"HS256\",\"typ\":\"JWT\"}";
    var signingInput = $"{Base64Url(Encoding.UTF8.GetBytes(header))}." +
        $"{Base64Url(Encoding.UTF8.GetBytes(payload))}";
    var signature = HMACSHA256.HashData(
        Encoding.UTF8.GetBytes(Secret),
        Encoding.UTF8.GetBytes(signingInput));

    return $"{signingInput}.{Base64Url(signature)}";
  }

  private static string Base64Url(byte[] value)
  {
    return Convert.ToBase64String(value)
        .TrimEnd('=')
        .Replace('+', '-')
        .Replace('/', '_');
  }
}

/// <summary>Every wait in these tests carries this deadline (the .NET timing law).</summary>
internal static class Deadline
{
  internal static readonly TimeSpan Length = TimeSpan.FromSeconds(10);

  internal static CancellationToken Token()
  {
    return new CancellationTokenSource(Length).Token;
  }
}

/// <summary>
/// A clock the test drives. The inbound token buckets measure with
/// <see cref="TimeProvider.GetTimestamp"/>, so a frozen clock makes a burst
/// exact and <see cref="Advance"/> is the only thing that refills it.
/// </summary>
internal sealed class FakeClock : TimeProvider
{
  private static readonly DateTimeOffset Origin = new(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);

  private long ticks;

  public override long TimestampFrequency => TimeSpan.TicksPerSecond;

  public override long GetTimestamp()
  {
    return Interlocked.Read(ref ticks);
  }

  public override DateTimeOffset GetUtcNow()
  {
    return Origin.AddTicks(GetTimestamp());
  }

  internal void Advance(TimeSpan delta)
  {
    Interlocked.Add(ref ticks, delta.Ticks);
  }
}

internal sealed record StoredWorkingSet(byte[] Frames, CollabWorkingSetTag Tag);

/// <summary>In-memory operation store for endpoint guarantees.</summary>
internal sealed class FakeCollabOperationStore : ICollabOperationStore
{
  private readonly Dictionary<string, FakeOperationDocument> documents = new(StringComparer.Ordinal);
  private readonly Lock guard = new();

  internal Func<Task>? BeforeAppend { get; set; }

  internal CollabOperationAppendOutcome? NextAppendOutcome { get; set; }

  internal Func<Task>? BeforeReset { get; set; }

  internal bool DocumentOpenElsewhere { get; set; }

  internal bool DocumentPurged { get; set; }

  /// <summary>When it answers non-null for a doc, that doc's AppendAsync throws it and records nothing.</summary>
  internal Func<string, Exception?>? FailAppends { get; set; }

  /// <summary>When it answers non-null for a doc, that doc's WriteCheckpointAsync throws it and publishes nothing.</summary>
  internal Func<string, Exception?>? FailCheckpoints { get; set; }

  /// <summary>The published checkpoint for a doc, or null when none was ever written.</summary>
  internal CollabOperationCheckpoint? Checkpoint(string documentId)
  {
    lock (guard)
    {
      return documents.TryGetValue(documentId, out var document) ? document.Checkpoint : null;
    }
  }

  internal IReadOnlyList<CollabOperationRecord> Committed(string documentId)
  {
    lock (guard)
    {
      return documents.TryGetValue(documentId, out var document)
        ? [.. document.Records]
        : [];
    }
  }

  internal CollabDocumentHead? Head(string documentId)
  {
    lock (guard)
    {
      return documents.TryGetValue(documentId, out var document) ? document.Head : null;
    }
  }

  internal void SetHead(string documentId, long epoch)
  {
    lock (guard)
    {
      var document = Document(documentId);
      document.Baseline = [];
      document.Records.Clear();
      document.Head = new CollabDocumentHead(
          CollabWorkingSetTag.CurrentFormat,
          epoch,
          CollabWorkingSetTag.NewLineage(),
          DurableThrough: 0);
    }
  }

  public ValueTask<CollabDocumentOpen> OpenAsync(
      string documentId,
      CancellationToken cancellationToken = default)
  {
    cancellationToken.ThrowIfCancellationRequested();

    lock (guard)
    {
      if (DocumentPurged)
      {
        return ValueTask.FromResult(CollabDocumentOpen.Purged);
      }

      if (DocumentOpenElsewhere)
      {
        return ValueTask.FromResult(CollabDocumentOpen.DocumentOpenElsewhere);
      }

      var document = Document(documentId);

      if (document.IsOpen)
      {
        return ValueTask.FromResult(CollabDocumentOpen.DocumentOpenElsewhere);
      }

      document.IsOpen = true;
      document.Fence++;

      var open = new CollabOperationOpenResult(
          document.Head,
          [.. document.Baseline],
          document.Checkpoint,
          [.. document.Records.Where(record =>
              record.ServerSequence > (document.Checkpoint?.Through ?? 0))]);

      return ValueTask.FromResult(
          CollabDocumentOpen.Opened(new FakeOperationSession(this, documentId, document.Fence, open)));
    }
  }

  private FakeOperationDocument Document(string documentId)
  {
    if (!documents.TryGetValue(documentId, out var document))
    {
      document = new FakeOperationDocument();
      documents[documentId] = document;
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
  }

  private sealed class FakeOperationSession(
      FakeCollabOperationStore store,
      string documentId,
      long fence,
      CollabOperationOpenResult openResult) : ICollabOperationSession
  {
    private bool disposed;

    public CollabOperationOpenResult OpenResult => openResult;

    public ValueTask<CollabOperationLookup> FindCommittedAsync(
        string operationId,
        ReadOnlyMemory<byte> digest,
        CancellationToken cancellationToken = default)
    {
      cancellationToken.ThrowIfCancellationRequested();

      lock (store.guard)
      {
        var existing = Committed(Fenced(), operationId);

        return ValueTask.FromResult(existing is null
          ? new CollabOperationLookup(CollabOperationLookupOutcome.NotCommitted, 0)
          : new CollabOperationLookup(
              digest.Span.SequenceEqual(existing.Digest.Span)
                ? CollabOperationLookupOutcome.Duplicate
                : CollabOperationLookupOutcome.Conflict,
              existing.ServerSequence));
      }
    }

    public async ValueTask<CollabOperationAppendResult> AppendAsync(
        CollabOperationCandidate candidate,
        CancellationToken cancellationToken = default)
    {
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

        if (failure is not null)
        {
          throw failure;
        }

        var forced = store.NextAppendOutcome;
        store.NextAppendOutcome = null;

        if (forced is not null)
        {
          return new CollabOperationAppendResult(forced.Value, 1);
        }

        var existing = Committed(document, candidate.OperationId);

        if (existing is not null)
        {
          return new CollabOperationAppendResult(
              candidate.Digest.Span.SequenceEqual(existing.Digest.Span)
                ? CollabOperationAppendOutcome.Duplicate
                : CollabOperationAppendOutcome.Conflict,
              existing.ServerSequence);
        }

        var head = document.Head ?? throw new InvalidOperationException(
            $"collab: \"{documentId}\" was never seeded; reset it first");
        var sequence = head.DurableThrough + 1;
        document.Records.Add(new CollabOperationRecord(
            candidate.OperationId,
            sequence,
            DateTimeOffset.UnixEpoch.AddSeconds(sequence),
            candidate.ActorId,
            candidate.Source,
            candidate.Update,
            candidate.Digest));
        document.Head = head with { DurableThrough = sequence };

        return new CollabOperationAppendResult(CollabOperationAppendOutcome.Committed, sequence);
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

        document.Checkpoint = checkpoint;
      }

      return ValueTask.CompletedTask;
    }

    public async ValueTask<CollabDocumentHead> ResetAsync(
        CollabOperationReset reset,
        CancellationToken cancellationToken = default)
    {
      ArgumentNullException.ThrowIfNull(reset);
      cancellationToken.ThrowIfCancellationRequested();

      var pause = store.BeforeReset;

      if (pause is not null)
      {
        await pause().WaitAsync(cancellationToken);
      }

      lock (store.guard)
      {
        var document = Fenced();

        if (document.Head is { } current && reset.Epoch <= current.Epoch)
        {
          throw new ArgumentOutOfRangeException(nameof(reset));
        }

        document.Baseline = [.. reset.Baseline];
        document.Records.Clear();
        document.Head = new CollabDocumentHead(
            reset.Format,
            reset.Epoch,
            reset.Lineage,
            DurableThrough: 0);

        return document.Head;
      }
    }

    public ValueTask DisposeAsync()
    {
      if (!disposed)
      {
        disposed = true;

        lock (store.guard)
        {
          var document = store.Document(documentId);

          if (document.Fence == fence)
          {
            document.IsOpen = false;
          }
        }
      }

      return ValueTask.CompletedTask;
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

internal sealed class FakeWorkingSetStore : ICollabWorkingSetStore
{
  private readonly Dictionary<string, StoredWorkingSet> documents = new(StringComparer.Ordinal);
  private readonly Dictionary<string, int> writes = new(StringComparer.Ordinal);

  internal StoredWorkingSet Stored(string docId)
  {
    lock (documents)
    {
      return documents[docId];
    }
  }

  /// <summary>Blob writes for a doc, whether or not one is still stored.</summary>
  internal int Writes(string docId)
  {
    lock (documents)
    {
      return writes.TryGetValue(docId, out var count) ? count : 0;
    }
  }

  internal bool Holds(string docId)
  {
    lock (documents)
    {
      return documents.ContainsKey(docId);
    }
  }

  public Task<CollabWorkingSet?> ReadAsync(string docId, CancellationToken cancellationToken = default)
  {
    lock (documents)
    {
      return Task.FromResult(documents.TryGetValue(docId, out var stored)
        ? new CollabWorkingSet(stored.Frames, stored.Tag)
        : null);
    }
  }

  public Task WriteAsync(
      string docId,
      byte[] updates,
      CollabWorkingSetTag tag,
      CancellationToken cancellationToken = default)
  {
    lock (documents)
    {
      documents[docId] = new StoredWorkingSet(updates, tag);
      writes[docId] = (writes.TryGetValue(docId, out var count) ? count : 0) + 1;
    }

    return Task.CompletedTask;
  }

  public Task ResetAsync(
      string docId,
      CollabWorkingSetTag newTag,
      CancellationToken cancellationToken = default)
  {
    lock (documents)
    {
      documents[docId] = new StoredWorkingSet([], newTag);
    }

    return Task.CompletedTask;
  }

  public Task RetireAsync(string docId, CancellationToken cancellationToken = default)
  {
    return DeleteAsync(docId, cancellationToken);
  }

  public Task DeleteAsync(string docId, CancellationToken cancellationToken = default)
  {
    lock (documents)
    {
      documents.Remove(docId);
    }

    return Task.CompletedTask;
  }
}

internal sealed class FakeDocEndpoint : IDocEndpointClient
{
  private readonly Dictionary<string, LoadedDocument> documents = new(StringComparer.Ordinal);
  private readonly Dictionary<string, int> savesByDoc = new(StringComparer.Ordinal);

  private int gets;
  private int saves;

  internal Exception? LoadFailure { get; set; }

  /// <summary>Seed GETs so far; every one costs the consumer a request.</summary>
  internal int Gets => Volatile.Read(ref gets);

  internal int Saves => Volatile.Read(ref saves);

  /// <summary>Whole-JSON PUTs for one doc; a test using several docs cannot read the total.</summary>
  internal int SavesFor(string docId)
  {
    lock (savesByDoc)
    {
      return savesByDoc.TryGetValue(docId, out var count) ? count : 0;
    }
  }

  internal void Holds(string docId, string text)
  {
    documents[docId] = new LoadedDocument(new JsonObject { ["text"] = text }, null);
  }

  /// <summary>Seeds real OutputData, for tests on the real converter.</summary>
  internal void HoldsDocument(string docId, JsonNode data)
  {
    documents[docId] = new LoadedDocument(data, null);
  }

  public Task<LoadedDocument> LoadAsync(string docId, CancellationToken cancellationToken)
  {
    Interlocked.Increment(ref gets);

    if (LoadFailure is not null)
    {
      throw LoadFailure;
    }

    return Task.FromResult(documents.TryGetValue(docId, out var loaded)
      ? loaded
      : new LoadedDocument(null, null));
  }

  public Task<string?> SaveAsync(
      string docId,
      JsonNode outputData,
      string? version,
      DocProjection? projection,
      CancellationToken cancellationToken)
  {
    Interlocked.Increment(ref saves);

    lock (savesByDoc)
    {
      savesByDoc[docId] = (savesByDoc.TryGetValue(docId, out var count) ? count : 0) + 1;
    }

    return Task.FromResult<string?>(null);
  }
}

/// <summary>Stand-in for YDocConverter over one "content" text root and a {"text": ...} shape.</summary>
internal sealed class FakeDocConverter : ICollabDocConverter
{
  public ValueTask SeedAsync(YDoc doc, JsonNode outputData, CancellationToken cancellationToken = default)
  {
    Seed(doc, outputData);

    return ValueTask.CompletedTask;
  }

  /// <summary>Thrown by every export while set.</summary>
  internal Exception? ExportFailure { get; set; }

  /// <summary>Thrown by the next edit before it writes anything, then cleared.</summary>
  internal Exception? NextEditFailure { get; set; }

  public ValueTask<JsonNode> ExportAsync(YDoc doc, CancellationToken cancellationToken = default)
  {
    if (ExportFailure is { } failure)
    {
      throw failure;
    }

    return ValueTask.FromResult<JsonNode>(Export(doc));
  }

  public ValueTask ApplyOpsAsync(
      YDoc doc, IReadOnlyList<CollabEditOp> ops, CancellationToken cancellationToken = default)
  {
    if (NextEditFailure is { } failure)
    {
      NextEditFailure = null;

      throw failure;
    }

    ApplyOps(doc, ops);

    return ValueTask.CompletedTask;
  }

  /// <summary>Its "content" root holds no rich fields, so there is nothing to migrate.</summary>
  public ValueTask<int> MigrateRichTextAsync(YDoc doc, CancellationToken cancellationToken = default)
  {
    return ValueTask.FromResult(0);
  }

  internal int ApplyOpsCalls { get; private set; }

  private static void Seed(YDoc doc, JsonNode outputData)
  {
    var text = doc.GetText("content");

    doc.Transact(transaction =>
        text.Insert(transaction, 0, outputData["text"]?.GetValue<string>() ?? ""));
  }

  /// <summary>
  /// Enough of the real op semantics for the endpoint's sake: an insert
  /// appends its text, an update replaces the whole root, a remove empties it.
  /// The real block laws are the converter's own tests; here the point is that
  /// a write reaches the doc, the log and the members.
  /// </summary>
  public void ApplyOps(YDoc doc, IReadOnlyList<CollabEditOp> ops)
  {
    ApplyOpsCalls++;
    var text = doc.GetText("content");

    doc.Transact(transaction =>
    {
      foreach (var op in ops)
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
      }
    });
  }

  private static JsonObject Export(YDoc doc)
  {
    return new JsonObject { ["text"] = YDocs.Text(doc) };
  }
}

/// <summary>Client-side Yjs helpers over the same "content" text root.</summary>
internal static class YDocs
{
  private static long nextClientId = 2_000_000;

  /// <summary>Unique client ids: yjs drops a repeated (client, clock) pair.</summary>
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

  internal static byte[] StateVector(YDoc doc)
  {
    return doc.EncodeStateVector();
  }

  internal static void Apply(YDoc doc, byte[] update)
  {
    Assert.Equal(ApplyOutcome.Applied, doc.ApplyUpdate(update).Outcome);
  }

  internal static string Text(YDoc doc)
  {
    return doc.GetText("content").ToString();
  }
}

/// <summary>One test client on the sync socket: encodes/decodes SyncWire frames with deadlines.</summary>
internal sealed class SyncClient(WebSocket socket) : IAsyncDisposable
{
  private readonly byte[] buffer = new byte[64 * 1024];

  internal WebSocket Socket => socket;

  internal string? SubProtocol => socket.SubProtocol;

  internal Task SendAsync(SyncWireMessage message)
  {
    return SendRawAsync(SyncWire.Encode(message));
  }

  internal Task SendRawAsync(byte[] frame)
  {
    return SendFragmentAsync(frame, endOfMessage: true);
  }

  internal Task SendFragmentAsync(byte[] fragment, bool endOfMessage)
  {
    return socket.SendAsync(
        new ArraySegment<byte>(fragment),
        WebSocketMessageType.Binary,
        endOfMessage,
        Deadline.Token());
  }

  internal Task SendTextAsync(string text)
  {
    return socket.SendAsync(
        new ArraySegment<byte>(Encoding.UTF8.GetBytes(text)),
        WebSocketMessageType.Text,
        endOfMessage: true,
        Deadline.Token());
  }

  internal async Task<SyncWireMessage> ReceiveAsync()
  {
    var (type, payload) = await ReceiveRawAsync();

    if (type == WebSocketMessageType.Close)
    {
      Assert.Fail(
          $"expected a frame but the socket closed with {(int?)socket.CloseStatus} " +
          $"\"{socket.CloseStatusDescription}\"");
    }

    Assert.True(SyncWire.TryDecode(payload, out var message, out var error), error);

    return message;
  }

  /// <summary>
  /// The next frame of type <typeparamref name="T"/>. Join-time queryAwareness
  /// broadcasts from other members, and every join's own identities frame,
  /// are skipped unless that is what is asked for — they may land between
  /// any two frames.
  /// </summary>
  internal async Task<T> ReceiveAsync<T>() where T : SyncWireMessage
  {
    while (true)
    {
      var message = await ReceiveAsync();

      if (message is QueryAwarenessFrame && typeof(T) != typeof(QueryAwarenessFrame))
      {
        continue;
      }

      if (message is IdentitiesFrame && typeof(T) != typeof(IdentitiesFrame))
      {
        continue;
      }

      return Assert.IsType<T>(message);
    }
  }

  /// <summary>
  /// The next frame, or null when the socket closed instead — how a test says
  /// "nothing was relayed before the close" rather than "a close arrived
  /// eventually", which <see cref="ReceiveCloseAsync"/> would also accept.
  /// </summary>
  internal async Task<SyncWireMessage?> ReceiveOrCloseAsync()
  {
    var (type, payload) = await ReceiveRawAsync();

    if (type == WebSocketMessageType.Close)
    {
      return null;
    }

    Assert.True(SyncWire.TryDecode(payload, out var message, out var error), error);

    return message;
  }

  /// <summary>
  /// Skips data frames still in flight and returns the close the server sent.
  /// <paramref name="answer"/> false leaves the server's close unanswered —
  /// how a client that has stopped talking behaves.
  /// </summary>
  internal async Task<(int Status, string Description)> ReceiveCloseAsync(bool answer = true)
  {
    while (true)
    {
      var (type, _) = await ReceiveRawAsync();

      if (type != WebSocketMessageType.Close)
      {
        continue;
      }

      if (answer && socket.State == WebSocketState.CloseReceived)
      {
        // The answer is best effort, as in the Go and Rust twins: a rejected
        // handshake waits only 250 ms for it, and a slow runner answers late.
        try
        {
          await socket.CloseOutputAsync(
              WebSocketCloseStatus.NormalClosure,
              "",
              Deadline.Token());
        }
        catch (Exception error) when (error is IOException or ObjectDisposedException or WebSocketException)
        {
        }
      }

      return ((int)(socket.CloseStatus ?? WebSocketCloseStatus.Empty), socket.CloseStatusDescription ?? "");
    }
  }

  internal Task CloseAsync()
  {
    return socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "", Deadline.Token());
  }

  public ValueTask DisposeAsync()
  {
    socket.Dispose();

    return ValueTask.CompletedTask;
  }

  private async Task<(WebSocketMessageType Type, byte[] Payload)> ReceiveRawAsync()
  {
    using var payload = new MemoryStream();
    var token = Deadline.Token();

    while (true)
    {
      var result = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), token);

      if (result.MessageType == WebSocketMessageType.Close)
      {
        return (result.MessageType, []);
      }

      payload.Write(buffer, 0, result.Count);

      if (result.EndOfMessage)
      {
        return (result.MessageType, payload.ToArray());
      }
    }
  }
}

/// <summary>Thrown by <see cref="SyncApp.ConnectAsync"/> when the server refused the upgrade.</summary>
internal sealed class UpgradeRefusedException(int statusCode) : Exception($"upgrade refused with {statusCode}")
{
  internal int StatusCode { get; } = statusCode;
}

/// <summary>
/// A Blok server with collaboration on and the room manager built from
/// in-memory fakes (the DI factory would need a real doc endpoint). The
/// FakeDocEndpoint holds <see cref="Doc"/> as "seeded". TestServer by
/// default; <c>kestrel: true</c> listens on a real loopback port, which is
/// the only way to get real WebSocket framing and TCP backpressure — the
/// TestServer socket delivers every send as one receive and never blocks.
/// </summary>
internal sealed class SyncApp : IAsyncDisposable
{
  internal const string AllowedOrigin = "https://app.example.com";
  internal const string Doc = "doc-42";
  internal const string Protocol = "blok-sync.v1";

  /// <summary>Selected only when an ICollabOperationStore is registered too.</summary>
  internal const string ProtocolV2 = "blok-sync.v2";
  internal const string AccessToken = "blok-sync.access";

  private readonly WebApplication app;
  private readonly string pattern;
  private readonly bool kestrel;

  private SyncApp(WebApplication app, string pattern, bool kestrel, SyncFakes fakes)
  {
    this.app = app;
    this.pattern = pattern;
    this.kestrel = kestrel;
    Fakes = fakes;
  }

  internal SyncFakes Fakes { get; }

  internal WebApplication App => app;

  internal static async Task<SyncApp> StartAsync(
      string auth = "none",
      Action<BlokServerOptions>? configure = null,
      Action<IServiceCollection>? services = null,
      Action<WebApplication>? configureApp = null,
      string pattern = "",
      bool requireAuthorization = false,
      SyncFakes? fakes = null,
      bool kestrel = false)
  {
    fakes ??= new SyncFakes();
    var fixture = TicketFixture.Load();
    var builder = WebApplication.CreateBuilder();

    if (kestrel)
    {
      builder.WebHost.UseUrls("http://127.0.0.1:0");
    }
    else
    {
      builder.WebHost.UseTestServer();
    }

    builder.Services.AddSingleton(fakes.Manager);
    builder.Services.AddBlokServer(options =>
    {
      options.Auth = auth;
      options.Secret = auth == "ticket" ? fixture.Secret : "";
      options.AllowedOrigins = [AllowedOrigin];
      options.CollabEnabled = true;
      options.DocEndpoint = "https://app.example.com/api/blok-docs";
      options.CollabDirectory = Path.Combine(
          Path.GetTempPath(),
          $"blok-sync-tests-{Guid.NewGuid():N}");
      configure?.Invoke(options);
    });
    services?.Invoke(builder.Services);

    var app = builder.Build();

    // TestServer supplies the WebSocket feature itself; Kestrel needs the middleware.
    if (kestrel)
    {
      app.UseWebSockets();
    }

    configureApp?.Invoke(app);
    var routes = app.MapBlokServer(pattern);

    if (requireAuthorization)
    {
      routes.RequireAuthorization();
    }

    await app.StartAsync();

    return new SyncApp(app, pattern, kestrel, fakes);
  }

  internal HttpClient CreateClient()
  {
    return app.GetTestClient();
  }

  /// <summary>Opens a socket; a refused upgrade surfaces as <see cref="UpgradeRefusedException"/>.</summary>
  internal async Task<SyncClient> ConnectAsync(
      string doc = Doc,
      IEnumerable<string>? protocols = null,
      string? origin = AllowedOrigin,
      Action<HttpRequest>? configure = null)
  {
    if (kestrel)
    {
      if (configure is not null)
      {
        throw new NotSupportedException("request configuration is TestServer-only");
      }

      return await ConnectOverTcpAsync(doc, protocols, origin);
    }

    var client = app.GetTestServer().CreateWebSocketClient();

    foreach (var protocol in protocols ?? [])
    {
      client.SubProtocols.Add(protocol);
    }

    client.ConfigureRequest = request =>
    {
      if (origin is not null)
      {
        request.Headers.Origin = origin;
      }

      configure?.Invoke(request);
    };

    try
    {
      var socket = await client.ConnectAsync(
          new Uri($"ws://localhost{pattern}/sync/{Uri.EscapeDataString(doc)}"),
          Deadline.Token());

      return new SyncClient(socket);
    }
    catch (InvalidOperationException error) when (
        Regex.Match(error.Message, @"\d{3}") is { Success: true } status)
    {
      throw new UpgradeRefusedException(
          int.Parse(status.Value, CultureInfo.InvariantCulture));
    }
  }

  private async Task<SyncClient> ConnectOverTcpAsync(
      string doc,
      IEnumerable<string>? protocols,
      string? origin)
  {
    var socket = new ClientWebSocket();

    foreach (var protocol in protocols ?? [])
    {
      socket.Options.AddSubProtocol(protocol);
    }

    if (origin is not null)
    {
      socket.Options.SetRequestHeader("Origin", origin);
    }

    var authority = new Uri(app.Urls.Single()).Authority;

    try
    {
      await socket.ConnectAsync(
          new Uri($"ws://{authority}{pattern}/sync/{Uri.EscapeDataString(doc)}"),
          Deadline.Token());

      return new SyncClient(socket);
    }
    catch (WebSocketException error) when (
        Regex.Match(error.Message, @"\d{3}") is { Success: true } status)
    {
      socket.Dispose();

      throw new UpgradeRefusedException(
          int.Parse(status.Value, CultureInfo.InvariantCulture));
    }
  }

  /// <summary>Connects and asserts the upgrade was refused with <paramref name="status"/>.</summary>
  internal async Task AssertRefusedAsync(
      HttpStatusCode status,
      string doc = Doc,
      IEnumerable<string>? protocols = null,
      string? origin = AllowedOrigin,
      Action<HttpRequest>? configure = null)
  {
    var refused = await Assert.ThrowsAsync<UpgradeRefusedException>(() =>
        ConnectAsync(doc, protocols, origin, configure));

    Assert.Equal((int)status, refused.StatusCode);
  }

  /// <summary>Connects with the ticket-mode offer [blok-sync.v1, ticket] as repeated header values.</summary>
  internal Task<SyncClient> ConnectWithTicketAsync(string ticket, string doc = Doc)
  {
    return ConnectAsync(doc, [Protocol, ticket]);
  }

  public async ValueTask DisposeAsync()
  {
    await app.DisposeAsync();
  }
}

internal sealed class SyncFakes
{
  internal FakeWorkingSetStore Store { get; } = new();

  internal FakeDocEndpoint Endpoint { get; } = new();

  internal FakeDocConverter Converter { get; } = new();

  internal CollabRoomManager Manager { get; }

  /// <param name="converter">Replaces <see cref="Converter"/> in the manager; the property then goes unused.</param>
  internal SyncFakes(
      CollabRoomOptions? roomOptions = null,
      ICollabOperationStore? operationStore = null,
      ICollabDocConverter? converter = null,
      ICollabRecordNotes? recordNotes = null)
  {
    Endpoint.Holds(SyncApp.Doc, "seeded");
    Manager = new CollabRoomManager(
        Store,
        Endpoint,
        converter ?? Converter,
        roomOptions ?? new CollabRoomOptions(),
        TimeProvider.System,
        operationStore: operationStore,
        recordNotes: recordNotes);
  }
}

/// <summary>Authenticates any request carrying X-Test-User; the header value is the user id.</summary>
internal sealed class HeaderAuthenticationHandler(
    IOptionsMonitor<AuthenticationSchemeOptions> options,
    ILoggerFactory logger,
    UrlEncoder encoder) : AuthenticationHandler<AuthenticationSchemeOptions>(
        options,
        logger,
        encoder)
{
  internal const string SchemeName = "test";
  internal const string Header = "X-Test-User";

  protected override Task<AuthenticateResult> HandleAuthenticateAsync()
  {
    var user = Request.Headers[Header].ToString();

    if (user.Length == 0)
    {
      return Task.FromResult(AuthenticateResult.NoResult());
    }

    var identity = new ClaimsIdentity(
        [new Claim(ClaimTypes.NameIdentifier, user)],
        Scheme.Name);
    var principal = new ClaimsPrincipal(identity);

    return Task.FromResult(
        AuthenticateResult.Success(new AuthenticationTicket(principal, Scheme.Name)));
  }
}

/// <summary>Every log entry written through it, in order, across all categories.</summary>
internal sealed class CapturingLoggerProvider : ILoggerProvider
{
  internal List<(string Category, LogLevel Level, string Message)> Entries { get; } = [];

  /// <summary>Each entry's structured fields, keyed by event id; Entries keeps its shape.</summary>
  internal List<(EventId Id, IReadOnlyList<KeyValuePair<string, object?>> Fields)> Structured { get; } = [];

  public ILogger CreateLogger(string categoryName)
  {
    return new Logger(this, categoryName);
  }

  public void Dispose()
  {
  }

  private sealed class Logger(CapturingLoggerProvider owner, string category) : ILogger
  {
    public IDisposable? BeginScope<TState>(TState state) where TState : notnull
    {
      return null;
    }

    public bool IsEnabled(LogLevel logLevel)
    {
      return true;
    }

    public void Log<TState>(
        LogLevel logLevel,
        EventId eventId,
        TState state,
        Exception? exception,
        Func<TState, Exception?, string> formatter)
    {
      lock (owner.Entries)
      {
        owner.Entries.Add((category, logLevel, formatter(state, exception)));
        owner.Structured.Add((eventId, state as IReadOnlyList<KeyValuePair<string, object?>> ?? []));
      }
    }
  }
}

internal sealed class RecordingAuthorization : IBlokAuthorization
{
  internal bool AllowRead { get; set; } = true;

  internal bool AllowWrite { get; set; } = true;

  internal HashSet<string> DeniedReadUsers { get; } = [];

  internal HashSet<string> DeniedWriteUsers { get; } = [];

  internal HashSet<string> FailedReadUsers { get; } = [];

  internal string? RevokeReadAfterWriteForUser { get; set; }

  internal List<(string Method, string User, string Document)> Calls { get; } = [];

  /// <summary>Every principal the hook was handed, in call order.</summary>
  internal List<ClaimsPrincipal> Principals { get; } = [];

  public ValueTask<bool> CanReadDocumentAsync(
      ClaimsPrincipal user,
      string documentId,
      CancellationToken cancellationToken = default)
  {
    Record("read", user, documentId);
    var userId = UserId(user);

    if (FailedReadUsers.Contains(userId))
    {
      throw new InvalidOperationException("authorization unavailable");
    }

    return ValueTask.FromResult(AllowRead && !DeniedReadUsers.Contains(userId));
  }

  public ValueTask<bool> CanWriteDocumentAsync(
      ClaimsPrincipal user,
      string documentId,
      CancellationToken cancellationToken = default)
  {
    Record("write", user, documentId);
    var userId = UserId(user);
    var allowed = AllowWrite && !DeniedWriteUsers.Contains(userId);

    if (userId == RevokeReadAfterWriteForUser)
    {
      DeniedReadUsers.Add(userId);
    }

    return ValueTask.FromResult(allowed);
  }

  private static string UserId(ClaimsPrincipal user)
  {
    return user.Identity?.Name ?? user.FindFirstValue(ClaimTypes.NameIdentifier) ?? "";
  }

  private void Record(string method, ClaimsPrincipal user, string documentId)
  {
    lock (Calls)
    {
      Calls.Add((method, UserId(user), documentId));
      Principals.Add(user);
    }
  }
}
