using Xunit;
using Blok.Server.Yjs;

namespace Blok.Server.Tests.Yjs;

/// <summary>What one transaction may cost, counted rather than timed.</summary>
public class TransactionCostTests
{
  [Fact]
  public void AKeypressCostsTheSameWithManyClients()
  {
    // One allocation per past client would show as tens of KB.
    Assert.InRange(BytesPerKeypress(clients: 2000), 0, BytesPerKeypress(clients: 1) + 512);
  }

  [Fact]
  public void ARemoteChangeIsNotEncodedForListenersOfLocalOnes()
  {
    var doc = new YDoc(1);
    var encode = doc.UpdateEncoder!;
    var encoded = 0;
    var local = new List<byte[]>();

    doc.UpdateEncoder = transaction =>
    {
      encoded++;

      return encode(transaction);
    };
    doc.LocalUpdateEmitted += local.Add;

    Assert.True(doc.ApplyUpdate(Write(new YDoc(7), "k", 1.0)).Changed);
    Assert.Equal(0, encoded);
    Assert.Empty(local);

    var written = Write(doc, "k", 2.0);

    Assert.Equal(1, encoded);
    Assert.Equal([written], local);
  }

  private static byte[] Write(YDoc doc, string key, object value)
  {
    var map = doc.GetMap("m");

    return doc.Transact(transaction => map.Set(transaction, key, value))!;
  }

  private static long BytesPerKeypress(int clients)
  {
    const int Keypresses = 200;
    var doc = new YDoc(1);

    for (var client = 0; client < clients; client++)
    {
      doc.ApplyUpdate(Write(new YDoc((uint)(100 + client)), "k", 1.0));
    }

    var peer = new YDoc(7);

    peer.ApplyUpdate(doc.EncodeStateAsUpdate());

    var updates = Enumerable.Range(0, 2 * Keypresses)
        .Select(_ => UpdateV1Decoder.Decode(Write(peer, "k", 1.0)))
        .ToArray();

    foreach (var update in updates.Take(Keypresses))
    {
      doc.ApplyUpdate(update);
    }

    var before = GC.GetAllocatedBytesForCurrentThread();

    foreach (var update in updates.Skip(Keypresses))
    {
      doc.ApplyUpdate(update);
    }

    return (GC.GetAllocatedBytesForCurrentThread() - before) / Keypresses;
  }
}
