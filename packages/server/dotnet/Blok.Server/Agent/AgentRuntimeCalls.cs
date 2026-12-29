using Blok.Server.Documents;
using Blok.Server.Runtime;

namespace Blok.Server.Agent;

internal static class AgentRuntimeCalls
{
  /// <summary>
  /// Runs one agent operation. Every one runs before the host writes, so a call that hits a
  /// limit can say that nothing was written.
  /// </summary>
  internal static async ValueTask<string> InvokeAgentAsync(
      this IBlokRuntime runtime, string operation, string inputJson, CancellationToken cancellationToken)
  {
    try
    {
      return await runtime.InvokeAsync(operation, inputJson, cancellationToken: cancellationToken);
    }
    catch (BlokDocumentConversionException error) when (Describe(error.Reason) is not null)
    {
      throw new BlokDocumentConversionException(error.Reason, Describe(error.Reason)!, error.InnerException ?? error);
    }
  }

  // LOCKSTEP: Go ConversionError.Error, Rust blokagent errors.rs.
  private static string? Describe(BlokConversionFailure reason) => reason switch
  {
    BlokConversionFailure.TimedOut => "The agent call ran past the runtime's timeout. Nothing was written.",
    BlokConversionFailure.DocumentTooLarge =>
        "The agent call ran past the runtime's per-call allocation budget. Nothing was written.",
    _ => null,
  };
}
