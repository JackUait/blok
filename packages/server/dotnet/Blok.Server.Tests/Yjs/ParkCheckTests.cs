using Blok.Server.Yjs;
using Xunit;

namespace Blok.Server.Tests.Yjs;

public sealed class ParkCheckTests
{
  /// <summary>
  /// The parts of two people need each other in turn, so no one client's part
  /// can go in whole.
  /// </summary>
  [Fact]
  public void PartsThatNeedEachOtherInTurnAreNotParked()
  {
    YDoc[] authors = [new YDoc(1), new YDoc(2)];

    for (var index = 0; index < 20; index++)
    {
      authors[1 - (index % 2)].ApplyUpdate(Write(authors[index % 2], index));
    }

    var whole = UpdateV1Decoder.Decode(authors[0].EncodeStateAsUpdate());
    var doc = new YDoc(3);

    Assert.False(doc.ParksNew(whole));
    Assert.False(doc.ApplyUpdate(whole).PendingRemains);
  }

  /// <summary>An update may need a part that waits here, and bring what that part needs.</summary>
  [Fact]
  public void AnUpdateThatFreesWhatWaitsAndNeedsItIsNotParked()
  {
    var author = new YDoc(1);
    var updates = Enumerable.Range(0, 3)
        .Select(index => UpdateV1Decoder.Decode(Write(author, index)))
        .ToArray();
    var doc = new YDoc(3);

    Assert.True(doc.ApplyUpdate(updates[1]).PendingRemains);
    Assert.True(doc.ParksNew(updates[2]));

    var both = new DecodedUpdate(
        new Dictionary<ulong, IReadOnlyList<DecodedStruct>>
        {
          [1] = [updates[0].Structs[1][0], updates[2].Structs[1][0]],
        },
        new DeleteSet());

    Assert.False(doc.ParksNew(both));
    Assert.False(doc.ApplyUpdate(both).PendingRemains);
  }

  [Fact]
  public void LookingForWhatWouldWaitCostsWhatTheUpdateHolds()
  {
    var small = LookedForALetter(10);

    Assert.Equal(small, LookedForALetter(10_000));
    Assert.InRange(small, 1, 10);
  }

  private static int LookedForALetter(int blocks)
  {
    var doc = new YDoc(1);

    doc.Transact(transaction =>
    {
      for (var block = 0; block < blocks; block++)
      {
        doc.GetMap("blocks").Set(transaction, $"b{block}", true);
      }

      doc.GetText("t").Insert(transaction, 0, "word");
    });

    var writer = new YDoc(2);

    writer.ApplyUpdate(doc.EncodeStateAsUpdate());

    var check = new ParkCheck(doc.Store, UpdateV1Decoder.Decode(Write(writer, 4)));

    Assert.False(check.ParksNew());

    return check.Looked;
  }

  private static byte[] Write(YDoc doc, int index)
  {
    return doc.Transact(transaction => doc.GetText("t").Insert(transaction, index, "x"))!;
  }
}
