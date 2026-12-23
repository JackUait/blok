namespace Blok.Server.Yjs;

/// <summary>
/// One unit of change. Everything integrated or deleted inside it lands in
/// the same emitted update, and the before/after state vectors are what make
/// that update a diff rather than a snapshot.
/// </summary>
internal sealed class YTransaction
{
  internal YTransaction(YDoc doc, bool local)
  {
    Doc = doc;
    Local = local;
    BeforeState = doc.Store.StartTracking();
  }

  public YDoc Doc { get; }

  /// <summary>Where the document stood before the body ran; the diff starts here.</summary>
  public StartState BeforeState { get; }

  /// <summary>
  /// The clocks reached by the clients this transaction added to, and no
  /// others. Filled at cleanup, once nothing more can be integrated.
  /// </summary>
  public StateVector? AfterState { get; internal set; }

  /// <summary>Deletions made in this transaction, not the store's whole history.</summary>
  public DeleteSet DeleteSet { get; } = new();

  /// <summary>
  /// False for an applied remote update. yjs flips it on a reused
  /// transaction, so applying an update inside a local one is not local.
  /// </summary>
  public bool Local { get; internal set; }

  /// <summary>
  /// Visits the place of every item this transaction added or deleted. A run
  /// the document already collected has no place and is left out.
  /// </summary>
  internal void VisitTouched(Action<YPlace> visit)
  {
    var places = new Dictionary<YAbstractType, YPlace>(ReferenceEqualityComparer.Instance);

    foreach (var (client, clock) in BeforeState.Moved())
    {
      Visit(client, Math.Max(clock, Doc.Store.Clients[client][0].Id.Clock), Doc.Store.GetState(client), places, visit);
    }

    foreach (var (client, ranges) in DeleteSet.Clients)
    {
      foreach (var range in ranges)
      {
        Visit(client, range.Clock, range.Clock + range.Length, places, visit);
      }
    }
  }

  private void Visit(
      ulong client, ulong from, ulong to, Dictionary<YAbstractType, YPlace> places, Action<YPlace> visit)
  {
    if (from >= to)
    {
      return;
    }

    var structs = Doc.Store.Clients[client];

    for (var index = Doc.Store.FindIndex(client, from); index < structs.Count && structs[index].Id.Clock < to; index++)
    {
      if (structs[index] is YItem { Parent: YAbstractType parent } item)
      {
        visit(PlaceOf(parent, places).Below(item.ParentSub));
      }
    }
  }

  /// <summary>Remembers each type's place, so a deep change is climbed once and not once per item.</summary>
  private static YPlace PlaceOf(YAbstractType type, Dictionary<YAbstractType, YPlace> places)
  {
    var climb = new Stack<YAbstractType>();
    YPlace place;

    while (!places.TryGetValue(type, out place))
    {
      if (type.Item is not { Parent: YAbstractType above })
      {
        place = new YPlace(type.RootName ?? "", null, null, 0);
        places[type] = place;

        break;
      }

      climb.Push(type);
      type = above;
    }

    while (climb.TryPop(out var below))
    {
      place = place.Below(below.Item!.ParentSub);
      places[below] = place;
    }

    return place;
  }

  /// <summary>
  /// Right halves of every split, yjs's merge queue. This release does not
  /// merge items (Global Constraints), so nothing reads it; it is kept
  /// because the split sites are the only place that could fill it later.
  /// </summary>
  internal List<YStruct> MergeStructs { get; } = [];
}
