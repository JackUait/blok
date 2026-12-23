using System.Text.Json.Nodes;
using Blok.Server.Yjs;

namespace Blok.Server.Collab;

internal static partial class YDocConverter
{
  /// <summary>
  /// Lets a caller export one doc again and again, reading only the blocks
  /// its transactions touched since. An untouched block comes back as the
  /// very same object, so a caller must not change what an export returned
  /// or give it a parent.
  /// </summary>
  internal sealed class ExportCache
  {
    private readonly Dictionary<string, CachedBlock> blocks = new(StringComparer.Ordinal);

    /// <summary>
    /// Blocks whose parent or children changed, until the next export: one
    /// update may change one block's links many times.
    /// </summary>
    private readonly HashSet<string> stale = new(StringComparer.Ordinal);
    private List<CachedBlock> order = [];
    private Dictionary<string, string?> hierarchy = [];
    private IReadOnlyList<RichTextHtmlSlot> slots = [];
    private YDoc? doc;
    private DocReader? reader;
    private bool pageTouched;

    /// <summary>An order, a parent or the set of blocks changed.</summary>
    private bool linksTouched;

    /// <summary>Blocks read from the doc so far.</summary>
    internal int Reads { get; private set; }

    /// <summary>Blocks whose parent and children were read again.</summary>
    internal int LinkReads { get; private set; }

    /// <summary>Whether a page or values field may have changed since this was last asked.</summary>
    internal bool TakePageTouched()
    {
      var touched = pageTouched;

      pageTouched = false;

      return touched;
    }

    internal IReadOnlyList<JsonObject> Export(
        YDoc source, RichTextFields fields, Action<string>? warn, out IReadOnlyList<RichTextHtmlSlot> found)
    {
      if (!ReferenceEquals(doc, source))
      {
        Attach(source, fields);
      }

      reader!.Warn = warn;

      foreach (var id in stale)
      {
        LinkReads++;
        reader.Reread(id);
      }

      stale.Clear();

      if (linksTouched)
      {
        hierarchy = reader.HierarchyView();
        order = reader.DeriveOrderedIds(hierarchy).ConvertAll(Cached);
      }

      var exported = new List<JsonObject>(order.Count);
      var slotsMoved = linksTouched;

      foreach (var block in order)
      {
        if (linksTouched && block.Fresh && !block.HasLinks(hierarchy, reader))
        {
          block.Fresh = false;
        }

        if (!block.Fresh)
        {
          var had = block.Slots.Count > 0;

          Reads++;
          block.Read(hierarchy, reader);
          slotsMoved |= had || block.Slots.Count > 0;
        }

        if (block.Json is { } json)
        {
          exported.Add(json);
        }
      }

      if (slotsMoved)
      {
        slots = [.. order.SelectMany(block => block.Slots)];
      }

      linksTouched = false;
      found = slots;

      return exported;
    }

    private CachedBlock Cached(string id)
    {
      if (!blocks.TryGetValue(id, out var block))
      {
        block = new CachedBlock(id);
        blocks[id] = block;
      }

      return block;
    }

    private void Attach(YDoc source, RichTextFields fields)
    {
      doc = source;
      reader = new DocReader(source.GetMap(BlocksRoot), source.GetArray(OrderRoot), fields, null);
      blocks.Clear();
      stale.Clear();
      linksTouched = pageTouched = true;
      source.TransactionFinished += transaction => transaction.VisitTouched(Touch);
    }

    private void Touch(YPlace at)
    {
      if (at.Root == OrderRoot)
      {
        linksTouched = true;
      }
      else if (PageMaps.Contains(at.Root))
      {
        pageTouched = true;
      }
      else if (at.Root == BlocksRoot && at.First is { } id)
      {
        if (at.Depth == 1)
        {
          linksTouched = true;
          blocks.Remove(id);
          stale.Add(id);

          return;
        }

        if (blocks.TryGetValue(id, out var block))
        {
          block.Fresh = false;
        }

        if (at.Second is "parentId" or "contentIds")
        {
          linksTouched = true;
          stale.Add(id);
        }
      }
    }

    private sealed class CachedBlock(string id)
    {
      private string? parent;
      private List<object?> children = [];

      internal bool Fresh { get; set; }

      /// <summary>Null when the export skips the block.</summary>
      internal JsonObject? Json { get; private set; }

      internal IReadOnlyList<RichTextHtmlSlot> Slots { get; private set; } = [];

      internal void Read(Dictionary<string, string?> hierarchy, DocReader reader)
      {
        reader.ResetSlots();
        Json = reader.ReadProjected(id, hierarchy);
        Slots = [.. reader.Slots];
        parent = hierarchy[id];
        children = reader.OwnedChildren(id, hierarchy);
        Fresh = true;
      }

      /// <summary>Whether the block still has the parent and children it was read with.</summary>
      internal bool HasLinks(Dictionary<string, string?> hierarchy, DocReader reader)
      {
        return string.Equals(parent, hierarchy[id], StringComparison.Ordinal) &&
            children.SequenceEqual(reader.OwnedChildren(id, hierarchy));
      }
    }
  }
}
