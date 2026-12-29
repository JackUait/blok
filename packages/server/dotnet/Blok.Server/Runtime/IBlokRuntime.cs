namespace Blok.Server.Runtime;

internal interface IBlokRuntime
{
  /// <param name="operation">The runtime operation to run.</param>
  /// <param name="inputJson">Its input.</param>
  /// <param name="timeout">
  /// This call's wall-clock budget, in place of the runtime's default. For a
  /// one-off job that may need more; ordinary calls leave it null.
  /// </param>
  /// <param name="cancellationToken">Ends the wait for an engine and the call.</param>
  ValueTask<string> InvokeAsync(
      string operation,
      string inputJson,
      TimeSpan? timeout = null,
      CancellationToken cancellationToken = default);

  /// <summary>
  /// Runs one operation with optional per-call <paramref name="timeout"/> and
  /// <paramref name="allocationBudgetBytes"/> overrides in place of the runtime's defaults.
  /// </summary>
  ValueTask<string> InvokeAsync(
      string operation,
      string inputJson,
      TimeSpan? timeout,
      long? allocationBudgetBytes,
      CancellationToken cancellationToken = default) =>
      InvokeAsync(operation, inputJson, timeout, cancellationToken);

  /// <summary>
  /// Runs one operation that may lose its reader. <paramref name="gone"/> ends only the wait for an
  /// engine: stopping a call that runs would replace the engine, with everything it keeps between calls.
  /// <paramref name="documents"/> names the kept documents the call works from and the one it leaves: it
  /// runs on an engine that holds one of them, and waits a little for it. <paramref name="brings"/>: the
  /// call carries the first of them whole, so it runs on an engine without that one.
  /// </summary>
  ValueTask<string> InvokeUntilAsync(
      string operation,
      string inputJson,
      TimeSpan? timeout,
      long? allocationBudgetBytes,
      IReadOnlyList<string> documents,
      bool brings,
      CancellationToken gone,
      CancellationToken cancellationToken = default) =>
      InvokeAsync(operation, inputJson, timeout, allocationBudgetBytes, cancellationToken);

  /// <summary>
  /// Runs one operation that brings the first of <paramref name="documents"/> whole.
  /// <paramref name="write"/> gives the input, of about <paramref name="length"/> characters, once an
  /// engine that lacks the document is chosen: the text is large, and work for nothing otherwise.
  /// </summary>
  ValueTask<string> BringUntilAsync(
      string operation,
      int length,
      Func<string> write,
      TimeSpan? timeout,
      long? allocationBudgetBytes,
      IReadOnlyList<string> documents,
      CancellationToken gone,
      CancellationToken cancellationToken = default) =>
      InvokeUntilAsync(operation, write(), timeout, allocationBudgetBytes, documents, brings: true, gone, cancellationToken);
}
