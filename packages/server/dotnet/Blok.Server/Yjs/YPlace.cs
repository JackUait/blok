namespace Blok.Server.Yjs;

/// <summary>
/// Where an item sits: its root, then the map keys of the first two levels
/// below it. A list position has no key and is null. Depth counts every level.
/// </summary>
internal readonly record struct YPlace(string Root, string? First, string? Second, int Depth)
{
  internal YPlace Below(string? key)
  {
    return Depth switch
    {
      0 => this with { First = key, Depth = 1 },
      1 => this with { Second = key, Depth = 2 },
      _ => this with { Depth = Depth + 1 },
    };
  }
}
