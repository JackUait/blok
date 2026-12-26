using Xunit;

namespace Blok.Server.Host.Tests;

public sealed class HostProcessPortTests
{
  [Fact]
  public void AllocatesPortsThatOutgoingConnectionsNeverTake()
  {
    var ports = Enumerable.Range(0, 50).Select(_ => HostProcess.AllocatePort()).ToArray();

    // Linux gives outgoing connections ports from 32768 up, macOS from 49152 up.
    Assert.All(ports, port => Assert.InRange(port, 1024, 32767));
    Assert.Equal(ports.Length, ports.Distinct().Count());
  }
}
