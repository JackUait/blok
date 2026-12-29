using System.Text.Json.Nodes;
using Blok.Server.Mcp.Sources;

namespace Blok.Server.Mcp.Core;

/// <summary>Who is calling: the principal, the cleaned client name, OAuth scopes and the agent actor.</summary>
internal sealed record McpCaller(string Principal, string ClientName, IReadOnlyList<string>? Scopes, JsonObject Actor, string PresenceName);

/// <summary>An approval context for blok_execute: client capabilities, the request's replies and the client name.</summary>
internal sealed record McpApproval(JsonNode? Capabilities, JsonNode? Replies, string ClientName);

/// <summary>What blok_execute answered: a tool answer, or a question for the person.</summary>
internal sealed record McpExecuteOutcome(JsonObject? Answer, JsonObject? Ask);

/// <summary>One open handle's document, as Node's HandleSession.</summary>
internal interface IHandleSession
{
  /// <summary>mode, write, durability, contractRevision, exists?, unavailableCommands? (for mcpOpenAnswer).</summary>
  JsonObject Describe();

  Task<JsonObject> ReadAsync(JsonNode? view, CancellationToken cancellationToken);

  Task<JsonObject> DescribeAsync(JsonNode? query, CancellationToken cancellationToken);

  Task<McpExecuteOutcome> ExecuteAsync(JsonNode? batch, McpCaller caller, McpApproval? approval, CancellationToken cancellationToken);

  /// <returns><c>{ unsavedBatches, hostRecordLags }</c>.</returns>
  Task<JsonObject> CloseAsync(string reason);

  /// <summary>Lets an engine read the document ahead of the first call. Returns at once.</summary>
  void Prepare(ReadAhead read)
  {
    read.Place.Dispose();
  }
}

/// <summary>A stored document: loaded from a source, saved after every changing batch.</summary>
#pragma warning disable CA1001 // `gone` stays undisposed: a read ahead may still look at it, and it holds no timer.
internal sealed class StoredSession : IHandleSession
#pragma warning restore CA1001
{
  private readonly McpBundle bundle;
  private readonly IDocumentSource source;
  private readonly string documentId;
  private readonly bool write;
  private readonly JsonObject mcp;
  private readonly JsonObject actor;
  private readonly string contractRevision;
  private readonly bool exists;
  // Cancelled once nobody will call on this session.
  private readonly CancellationTokenSource gone = new();
  private HeldDocument held;
  private string? version;
  private bool stale;

  /// <summary>Whether document, history, version or stale changed since Restore.</summary>
  internal bool Dirty { get; private set; }

  private StoredSession(McpBundle bundle, IDocumentSource source, string documentId, bool write, JsonObject flags, JsonObject actor, string contractRevision, LoadedDocument first)
      : this(bundle, source, documentId, write, flags, actor, contractRevision, HeldDocument.Of(first.Text), first.Version, !first.Missing)
  {
  }

  private StoredSession(
      McpBundle bundle, IDocumentSource source, string documentId, bool write, JsonObject flags, JsonObject actor, string contractRevision,
      HeldDocument held, string? version, bool exists)
  {
    // Node creates a page's document mid-batch; Jint cannot wait on the host, so pages are made first.
    this.bundle = bundle;
    this.source = source;
    this.documentId = documentId;
    this.write = write;
    this.actor = actor;
    this.contractRevision = contractRevision;
    mcp = (JsonObject)flags.DeepClone();
    mcp["mode"] = "stored";
    mcp["write"] = write;
    this.held = held;
    this.version = version;
    this.exists = exists;
  }

  /// <summary>Set under page-map: page documents this batch makes or writes.</summary>
  private PagePorts? Pages { get; init; }

  /// <summary>Set with a host uploader: runs the batch's upload calls.</summary>
  private UploadPorts? Uploads { get; init; }

  /// <summary>Who opened the handle: page documents its batches make or open act for them, as Node's portsFor(caller).</summary>
  private McpCaller? Opener { get; init; }

  internal static async Task<StoredSession> OpenAsync(
      McpBundle bundle, IDocumentSource source, string documentId, bool write, JsonObject flags, JsonObject actor, string contractRevision,
      PagePorts? pages, UploadPorts? uploads, CancellationToken cancellationToken, McpCaller? opener = null)
  {
    var first = await source.LoadAsync(documentId, cancellationToken);

    return new StoredSession(bundle, source, documentId, write, flags, actor, contractRevision, first) { Pages = pages, Uploads = uploads, Opener = opener };
  }

  /// <summary>
  /// A handle a shared store kept, rebuilt without a load: the record carries the document. Its
  /// steps hold only while their revision is the document's; the bundle checks that on each batch.
  /// </summary>
  internal static StoredSession Restore(
      McpBundle bundle, IDocumentSource source, BlokMcpHandleRecord record, JsonObject flags, string contractRevision,
      PagePorts? pages, UploadPorts? uploads, McpCaller opener)
  {
    return new StoredSession(bundle, source, record.DocumentId, record.Write, flags, (JsonObject)opener.Actor.DeepClone(), contractRevision, bundle.HeldKeys.Restore(record.Document, record.History), record.Version, true)
    {
      Pages = pages,
      Uploads = uploads,
      Opener = opener,
      stale = record.Stale,
    };
  }

  /// <summary>The handle as a shared store keeps it, for the caller that opened it.</summary>
  internal BlokMcpHandleRecord Snapshot()
  {
    var opener = Opener ?? throw new InvalidOperationException("A stored session without its opener cannot go into a handle store.");

    bundle.HeldKeys.Remember(held);

    return new BlokMcpHandleRecord
    {
      ContractRevision = contractRevision,
      Principal = opener.Principal,
      ClientName = opener.ClientName,
      Scopes = opener.Scopes,
      Actor = (JsonObject)opener.Actor.DeepClone(),
      DocumentId = documentId,
      Write = write,
      Version = version,
      Stale = stale,
      Document = held.Node.DeepClone() as JsonObject ?? new JsonObject { ["blocks"] = new JsonArray() },
      History = McpJson.Parse(held.History.Text) as JsonObject ?? [],
    };
  }

  public JsonObject Describe()
  {
    return new JsonObject
    {
      ["mode"] = "stored",
      ["write"] = write,
      ["durability"] = "saved-on-execute",
      ["contractRevision"] = contractRevision,
      ["exists"] = exists,
    };
  }

  public void Prepare(ReadAhead read) => bundle.Prepare(held, mcp, read, gone.Token);

  public async Task<JsonObject> ReadAsync(JsonNode? view, CancellationToken cancellationToken)
  {
    await ReloadIfStaleAsync(cancellationToken);
    var input = SessionInput();

    input["view"] = view?.DeepClone() ?? new JsonObject();

    return (JsonObject)(await bundle.Holding(held).CallAsync("mcpRead", input, cancellationToken))["answer"]!;
  }

  public async Task<JsonObject> DescribeAsync(JsonNode? query, CancellationToken cancellationToken)
  {
    var input = SessionInput();

    input["query"] = query?.DeepClone() ?? new JsonObject();

    return (JsonObject)(await bundle.Holding(held).CallAsync("mcpDescribe", input, cancellationToken))["answer"]!;
  }

  public async Task<McpExecuteOutcome> ExecuteAsync(JsonNode? batch, McpCaller caller, McpApproval? approval, CancellationToken cancellationToken)
  {
    await ReloadIfStaleAsync(cancellationToken);
    var input = SessionInput();

    input["batch"] = batch?.DeepClone();
    if (approval is not null)
    {
      var approvalInput = new JsonObject
      {
        ["capabilities"] = approval.Capabilities?.DeepClone(),
        ["clientName"] = approval.ClientName,
      };

      if (approval.Replies is not null)
      {
        approvalInput["replies"] = approval.Replies.DeepClone();
      }
      input["approval"] = approvalInput;
    }
    // Pages made for this batch: if it stops before the parent is saved, the answer names them.
    var created = new JsonArray();

    try
    {
      return await RunAsync(batch, caller, input, created, cancellationToken);
    }
    catch (Exception error) when (created.Count > 0)
    {
      // Memory is the parent as saved (or as reloaded after a broken save): a page it links is no orphan.
      var linked = OrphanedPages.Linked(held.Node);
      var unlinked = new JsonArray([.. created.Where(pageId => !linked.Contains(McpJson.String(pageId) ?? string.Empty)).Select(pageId => pageId?.DeepClone())]);

      if (unlinked.Count == 0)
      {
        throw;
      }

      return new McpExecuteOutcome(await Pages!.StrandedAnswerAsync(bundle, error, unlinked), null);
    }
  }

  // Memory takes the batch's document and history only once the call has fully succeeded, so after
  // any failure it still matches the source.
  private async Task<McpExecuteOutcome> RunAsync(JsonNode? batch, McpCaller caller, JsonObject input, JsonArray created, CancellationToken cancellationToken)
  {
    JsonObject ran;
    var holding = bundle.Holding(held);
    var nextKey = HeldDocument.NewKey();

    input["nextDocumentKey"] = nextKey;
    if (write && Pages is not null && IsBatchEnvelope(batch) && PagePorts.HasPageAction(batch))
    {
      ran = await Pages.RunActionAsync(holding, input, Opener ?? caller, IsOpenDocumentAsync, cancellationToken);
    }
    else
    {
      if (write && Pages?.Create is not null && IsBatchEnvelope(batch))
      {
        await Pages.AddCreatedPagesAsync(holding, input, Opener ?? caller, documentId, created, cancellationToken);
        // The batch fails on it and saves nothing; a cancel must not stop its answer.
        if (input.ContainsKey("createPageFailure"))
        {
          cancellationToken = CancellationToken.None;
        }
      }
      ran = Uploads is null ? await holding.CallAsync("agentExecute", input, cancellationToken) : await Uploads.ExecuteAsync(holding, input, cancellationToken);
    }

    if (ran["ask"] is JsonObject ask)
    {
      return new McpExecuteOutcome(null, ask);
    }
    var result = ran["result"]!;

    // A failed batch wrote nothing, so memory is the parent as saved.
    if (result is JsonObject outcome)
    {
      if (OrphanedPages.CancelledAfterPages(input))
      {
        OrphanedPages.WrapCancelled(outcome, created);
      }
      OrphanedPages.Filter(outcome, () => held.Node);
    }
    var next = PagePorts.WroteOther(ran) ? held.WithOtherStep(McpJson.Write(result["revision"])) : held.After(holding.HeldAnswer, nextKey);

    if (McpJson.Bool(ran["save"]) != true)
    {
      var answerInput = new JsonObject { ["result"] = result.DeepClone() };

      PagePorts.MarkUnconfirmed(ran, answerInput);
      var unsaved = await AnswerAsync(answerInput, cancellationToken);

      Dirty |= !ReferenceEquals(held, next);
      held = next;

      return new McpExecuteOutcome(unsaved, null);
    }
    if (ReferenceEquals(held, next))
    {
      throw new InvalidOperationException("agentExecute gave no document to save.");
    }
    // As Node: the answer is built before the save, so nothing that can fail follows it,
    // and a failed answer saved nothing a retry would repeat.
    JsonObject answer;
    string? saved;
    var text = next.TextFor(source.DocumentTextForm);

    // Drop the large agentExecute response envelope before awaiting host I/O.
    ran.Remove("result");
    ran = null!;

    try
    {
      answer = await AnswerAsync(new JsonObject
      {
        ["result"] = result.DeepClone(),
        ["delivery"] = new JsonObject
        {
          ["durable"] = true,
          ["pending"] = false,
          ["serverSequence"] = null,
          ["savedVersion"] = null,
        },
      }, cancellationToken);

      saved = await source.SaveAsync(documentId, text, version, cancellationToken);
    }
    catch (McpHostError error)
    {
      // Drop the refused work. A failed reload retries on the next call.
      stale = true;
      Dirty = true;
      try
      {
        await ReloadAsync(cancellationToken);
      }
      catch (Exception)
      {
        // stale is still set, so the next call reloads.
      }

      return new McpExecuteOutcome(await AnswerAsync(new JsonObject
      {
        ["result"] = result.DeepClone(),
        ["failed"] = error.ToInput("blok_execute"),
      }, cancellationToken), null);
    }
    catch (Exception) when (created.Count > 0)
    {
      // The save may have stored the parent before it failed: only pages the stored parent does not
      // name are orphans. With no parent to read, none are reported, so the host never deletes a used page.
      stale = true;
      Dirty = true;
      var linked = await TryReloadAsync(cancellationToken) ? OrphanedPages.Linked(held.Node) : null;
      var unused = linked is null ? [] : created.Where(pageId => !linked.Contains(McpJson.String(pageId) ?? string.Empty)).Select(pageId => pageId!.DeepClone()).ToList();

      created.Clear();
      unused.ForEach(created.Add);
      throw;
    }
    catch
    {
      // The save may have landed before it failed, so the next call reloads.
      stale = true;
      Dirty = true;
      throw;
    }
    version = saved;
    held = next;
    Dirty = true;
    if (answer["structuredContent"]?["delivery"] is JsonObject delivery)
    {
      delivery["savedVersion"] = saved;
    }

    return new McpExecuteOutcome(answer, null);
  }

  public Task<JsonObject> CloseAsync(string reason)
  {
    gone.Cancel();

    return Task.FromResult(new JsonObject { ["unsavedBatches"] = 0, ["hostRecordLags"] = false });
  }

  // The bundle's own check: commands is an array of objects.
  private static bool IsBatchEnvelope(JsonNode? batch)
  {
    return batch is JsonObject envelope && envelope["commands"] is JsonArray commands && commands.All(command => command is JsonObject);
  }

  // A second save of the open document would make this handle's version stale.
  private async Task<bool> IsOpenDocumentAsync(string pageId)
  {
    return pageId == documentId || await source.SameDocumentAsync(pageId, documentId);
  }

  private async Task<JsonObject> AnswerAsync(JsonObject input, CancellationToken cancellationToken)
  {
    return (JsonObject)(await bundle.CallAsync("mcpExecuteAnswer", input, cancellationToken))["answer"]!;
  }

  private JsonObject SessionInput()
  {
    return new JsonObject
    {
      ["mcp"] = mcp.DeepClone(),
      ["actor"] = actor.DeepClone(),
    };
  }

  // Whether the document could be read again.
  private async Task<bool> TryReloadAsync(CancellationToken cancellationToken)
  {
    try
    {
      await ReloadAsync(cancellationToken);

      return true;
    }
    catch (Exception)
    {
      return false;
    }
  }

  private async Task ReloadIfStaleAsync(CancellationToken cancellationToken)
  {
    if (stale)
    {
      await ReloadAsync(cancellationToken);
    }
  }

  // Node starts a fresh agent on reload, so the undo steps go too.
  private async Task ReloadAsync(CancellationToken cancellationToken)
  {
    var loaded = await source.LoadAsync(documentId, cancellationToken);

    held = HeldDocument.Of(loaded.Text);
    version = loaded.Version;
    stale = false;
    Dirty = true;
  }
}
