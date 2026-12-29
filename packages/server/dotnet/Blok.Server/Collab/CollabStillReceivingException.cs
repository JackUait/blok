namespace Blok.Server.Collab;

/// <summary>
/// <see cref="ICollabRoomManager.AfterReceivedAsync"/> gave up before all that
/// was received was worked through. The change did not run.
/// </summary>
public sealed class CollabStillReceivingException : Exception
{
  internal CollabStillReceivingException(Exception? inner = null)
    : base("collab: what was received before is not worked through yet.", inner)
  {
  }
}
