using System.Text.Json.Nodes;
using Blok.Server.Documents;
using Blok.Server.Yjs;

namespace Blok.Server.Collab;

/// <summary>
/// Binds <see cref="YDocConverter"/> (the lockstep block ⇄ Doc laws) to the
/// room's <see cref="ICollabDocConverter"/>: unwraps the OutputData object
/// on the way in and rebuilds one (time + blocks) on the way out, and reads
/// the HTML in rich text fields through <paramref name="html"/> — the one
/// thing the synchronous converter cannot do itself.
/// </summary>
internal sealed class CollabDocConverter(
    TimeProvider timeProvider,
    IRichTextHtmlReader html,
    RichTextFields? fields = null,
    Action<string>? log = null) : ICollabDocConverter
{
  /// <summary>
  /// Each seed and migration read call's budget. Both run once per lineage,
  /// and one rich field of about 700 KB ran past the runtime's 10 s default on
  /// a loaded host, which would keep that document from ever opening.
  /// </summary>
  internal static readonly TimeSpan MigrationReadTimeout = TimeSpan.FromSeconds(60);

  /// <summary>
  /// The longest HTML one rich field of an edit may hold. The runtime reads a
  /// field in one call on a pooled engine every room shares. With
  /// <see cref="RuntimeRichTextHtmlReader.MaxCallChars"/> equal to this, a
  /// call carries at most this much, and the pool hands the engine to the
  /// next waiter between calls, so another room waits about one call. Seeds
  /// and migrations are not capped: they read stored documents a cap would
  /// lock out.
  /// </summary>
  internal const int MaxEditHtmlChars = 32 * 1024;

  private readonly RichTextFields fields = fields ?? RichTextFields.BuiltIn;

  public async ValueTask SeedAsync(
      YDoc doc, JsonNode outputData, CancellationToken cancellationToken = default)
  {
    ArgumentNullException.ThrowIfNull(outputData);

    if (outputData is not JsonObject document)
    {
      throw new InvalidDataException("collab: the document is not a JSON object.");
    }

    if (document["blocks"] is not JsonArray blocks)
    {
      throw new InvalidDataException("collab: the document has no blocks array.");
    }

    var input = RichTextInput.Collecting(fields);
    var composed = YDocConverter.Compose(blocks, input);

    if (input.NeedsRuntime)
    {
      composed = YDocConverter.Compose(blocks, RichTextInput.Converting(
          fields, await Read(input.Found, cancellationToken, MigrationReadTimeout)));
    }

    YDocConverter.Write(doc, composed, new JsonObject
    {
      ["title"] = document["title"]?.DeepClone(),
      ["icon"] = document["icon"]?.DeepClone(),
      ["cover"] = document["cover"]?.DeepClone(),
    });
  }

  public async ValueTask ApplyOpsAsync(
      YDoc doc, IReadOnlyList<CollabEditOp> ops, CancellationToken cancellationToken = default)
  {
    if (YDocConverter.ApplyOpsUnlessHtml(doc, ops, fields) is { } found)
    {
      YDocConverter.ApplyOps(doc, ops, await ReadFoundHtmlAsync(found, cancellationToken));
    }
  }

  /// <summary>
  /// The first half of <see cref="ApplyOpsAsync"/>: plans the ops and reads
  /// their rich-text HTML, writing nothing. A caller that must wrap the apply
  /// in its own transaction applies the result with YDocConverter.ApplyOps.
  /// </summary>
  internal ValueTask<RichTextInput> ReadOpsHtmlAsync(
      YDoc doc, IReadOnlyList<CollabEditOp> ops, CancellationToken cancellationToken = default)
  {
    // Collecting plans the whole request, so a refusal is thrown before any
    // HTML is read. ApplyOps plans again after the await, against the doc as
    // it is then: a doc that moved in between can only cause a refusal.
    return ReadFoundHtmlAsync(YDocConverter.CollectOpsHtml(doc, ops, fields), cancellationToken);
  }

  private async ValueTask<RichTextInput> ReadFoundHtmlAsync(
      IReadOnlyList<RichTextHtml> found, CancellationToken cancellationToken)
  {
    RichTextInput input;

    if (found.FirstOrDefault(html => html.Html.Length > MaxEditHtmlChars) is { } huge)
    {
      // The room answers 413 only for this inner exception.
      throw new CollabEditException(
          $"collab: rich text field \"{huge.Type}.{huge.Field}\" holds {huge.Html.Length} HTML characters; an edit may send at most {MaxEditHtmlChars}.",
          new BlokDocumentConversionException(BlokConversionFailure.DocumentTooLarge, new InvalidDataException("the HTML is past the edit cap")));
    }

    try
    {
      input = await Converting(found, cancellationToken);
    }
    catch (Exception error) when (IsTransient(error, cancellationToken) && !IsTooLarge(error))
    {
      // Nothing is written yet. The room answers this one request with a
      // retry, and keeps every member. Out of allocation budget is not
      // retryable here: the budget is per call, so the same body fails again.
      throw new CollabTransientException(
          $"collab: reading the rich text HTML in this edit ran past the runtime's limits: {error.Message}", error);
    }
    catch (Exception error) when (
        error is not OperationCanceledException || !cancellationToken.IsCancellationRequested)
    {
      // Nothing is written yet, so this is a refusal of this one request. Any
      // other exception from here is read by the room as a half-written
      // commit, and that closes the room for every member.
      throw new CollabEditException(
          $"collab: the rich text HTML in this edit could not be read: {error.Message}", error);
    }

    return input;
  }

  public async ValueTask<int> MigrateRichTextAsync(YDoc doc, CancellationToken cancellationToken = default)
  {
    var found = YDocConverter.CollectLegacyRichText(doc, fields);
    var input = RichTextInput.Converting(fields, await Read(found, cancellationToken, MigrationReadTimeout));

    return YDocConverter.MigrateRichText(doc, input);
  }

  public async ValueTask<JsonNode> ExportAsync(YDoc doc, CancellationToken cancellationToken = default)
  {
    var time = UnixMilliseconds();
    var blocks = YDocConverter.Export(doc, fields, log, out var slots);
    // Read with the blocks, before the await, so both come from one state.
    var page = YDocConverter.ExportPage(doc);

    if (slots.Count > 0)
    {
      Dictionary<string, JsonArray> read;

      try
      {
        read = await Read(slots.Select(slot => slot.Html).ToList(), cancellationToken);
      }
      catch (Exception error) when (IsTransient(error, cancellationToken))
      {
        // The room gives up on a projection it can never build; this one a
        // retry may build, so it must not look like that. Anything else (a
        // JavaScript error, a malformed answer) repeats on every attempt and
        // keeps the refusal path, or a journal room would retry forever.
        throw new CollabTransientException(
            $"collab: the rich text HTML in this document could not be read: {error.Message}", error);
      }

      foreach (var slot in slots)
      {
        slot.Target[slot.Key] = read[slot.Html.Html].DeepClone();
      }
    }

    var output = new JsonObject
    {
      ["time"] = time,
      ["blocks"] = blocks,
    };

    foreach (var (key, value) in page)
    {
      output[key] = value?.DeepClone();
    }

    return output;
  }

  /// <summary>The clock, as an export stamps it.</summary>
  internal long UnixMilliseconds() => timeProvider.GetUtcNow().ToUnixTimeMilliseconds();

  public IReadOnlyList<JsonObject> ExportBlocks(
      YDoc doc, ISet<string> warned, YDocConverter.ExportCache cache, out IReadOnlyList<RichTextHtmlSlot> slots)
  {
    Action<string>? warn = log is { } sink
      ? message =>
      {
        if (warned.Add(message))
        {
          sink(message);
        }
      }
    : null;

    return cache.Export(doc, fields, warn, out slots);
  }

  public async ValueTask ResolveAsync(
      IReadOnlyList<RichTextHtmlSlot> slots, CancellationToken cancellationToken = default)
  {
    if (slots.Count == 0)
    {
      return;
    }

    Dictionary<string, JsonArray> read;

    try
    {
      read = await Read(slots.Select(slot => slot.Html).ToList(), cancellationToken);
    }
    catch (Exception error) when (IsTransient(error, cancellationToken))
    {
      throw new CollabTransientException(
          $"collab: the rich text HTML in this document could not be read: {error.Message}", error);
    }

    foreach (var slot in slots)
    {
      slot.Target[slot.Key] = read[slot.Html.Html].DeepClone();
    }
  }

  /// <summary>
  /// The runtime's own limits (JintBlokRuntime classifies them) and a wait
  /// for a pooled engine that someone other than the caller cancelled.
  /// </summary>
  private static bool IsTransient(Exception error, CancellationToken cancellationToken)
  {
    return error switch
    {
      BlokDocumentConversionException conversion =>
          conversion.Reason is BlokConversionFailure.TimedOut or BlokConversionFailure.DocumentTooLarge,
      OperationCanceledException => !cancellationToken.IsCancellationRequested,
      _ => false,
    };
  }

  internal static bool IsTooLarge(Exception? error)
  {
    return error is BlokDocumentConversionException { Reason: BlokConversionFailure.DocumentTooLarge };
  }

  private async ValueTask<RichTextInput> Converting(
      IReadOnlyList<RichTextHtml> found, CancellationToken cancellationToken)
  {
    return RichTextInput.Converting(fields, await Read(found, cancellationToken));
  }

  /// <summary>Segments by HTML string; each distinct string is read once.</summary>
  private async ValueTask<Dictionary<string, JsonArray>> Read(
      IReadOnlyList<RichTextHtml> found, CancellationToken cancellationToken, TimeSpan? timeout = null)
  {
    // An empty string is an empty text; it needs no runtime.
    var read = new Dictionary<string, JsonArray>(StringComparer.Ordinal) { [""] = [] };
    var seen = new HashSet<string>(StringComparer.Ordinal) { "" };
    var distinct = new List<RichTextHtml>();

    foreach (var field in found.Where(field => seen.Add(field.Html)))
    {
      if (RichTextInput.PlainSegments(field.Html) is { } plain)
      {
        read[field.Html] = plain;
      }
      else
      {
        distinct.Add(field);
      }
    }

    var segments = distinct.Count == 0 ? [] : await html.ReadAsync(distinct, timeout, cancellationToken);

    for (var index = 0; index < distinct.Count; index++)
    {
      read[distinct[index].Html] = segments[index];
    }

    return read;
  }
}
