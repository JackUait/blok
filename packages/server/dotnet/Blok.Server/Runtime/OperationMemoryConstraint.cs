using Jint;
using Jint.Runtime;

namespace Blok.Server.Runtime;

/// <summary>
/// Per-call allocation budget for a pooled Jint engine, matching
/// <see cref="Jint.Constraints.OperationDeadlineConstraint"/>: the host arms it
/// with <see cref="Begin"/> around one invocation on the engine's thread and
/// disarms it with <see cref="End"/>, so one pool can serve callers with
/// different allocation budgets (for example document conversions and MCP
/// batches) without running a second engine pool.
/// </summary>
internal sealed class OperationMemoryConstraint : Constraint
{
  private bool armed;
  private long startBytes;
  private long limitBytes;

  public override bool IsAmortizable => false;

  internal void Begin(long budgetBytes)
  {
    limitBytes = budgetBytes;
    startBytes = GC.GetAllocatedBytesForCurrentThread();
    armed = true;
  }

  internal void End()
  {
    armed = false;
  }

  public override void Check()
  {
    if (!armed)
    {
      return;
    }

    var allocated = GC.GetAllocatedBytesForCurrentThread() - startBytes;

    if (allocated > limitBytes)
    {
      throw new MemoryLimitExceededException(
          $"Script has allocated {allocated} bytes but is limited to {limitBytes} bytes.");
    }
  }

  // The host defines each operation's bracket with Begin/End, as OperationDeadlineConstraint does.
  public override void Reset()
  {
  }
}
