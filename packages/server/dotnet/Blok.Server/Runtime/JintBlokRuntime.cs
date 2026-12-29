using System.Diagnostics;
using System.Globalization;
using System.Reflection;
using Acornima.Ast;
using Blok.Server.Documents;
using Jint;
using Jint.Constraints;
using Jint.Native;
using Jint.Native.Function;
using Jint.Native.Object;
using Jint.Runtime;
using Jint.Runtime.Descriptors;
using Jint.Runtime.Interop;

namespace Blok.Server.Runtime;

internal sealed class JintBlokRuntime : IBlokRuntime
{
  private const string BundleResourceName = "Blok.Server.Runtime.blok-server-runtime.js";

  private static readonly TimeSpan DefaultTimeout = TimeSpan.FromSeconds(10);

  // Jint's collator calls string.Normalize, which throws on a lone
  // surrogate, so localeCompare made the engine fail. It now reads one as
  // U+FFFD, as .NET's CompareInfo, Go and Rust compare it.
  private const string Prelude = """
      (() => {
        const compare = String.prototype.localeCompare;
        Object.defineProperty(String.prototype, 'localeCompare', {
          value: {
            localeCompare(that, locales, options) {
              if (this === null || this === undefined) {
                throw new TypeError('String.prototype.localeCompare called on null or undefined');
              }
              return compare.call(`${this}`.toWellFormed(), `${that}`.toWellFormed(), locales, options);
            },
          }.localeCompare,
          writable: true,
          enumerable: false,
          configurable: true,
        });

        // Jint formats a rejected value into its exception message, and
        // String(Object.create(null)) throws, so that TypeError would be
        // classified instead of the value. A rejection is wrapped in an
        // object that formats as the value would, or safely when it cannot;
        // the host unwraps it.
        class Rejection {
          constructor(value) {
            this.value = value;
          }

          toString() {
            try {
              return String(this.value);
            } catch {
              return 'a value that cannot be written as a string';
            }
          }
        }
        Object.defineProperty(globalThis, '__blokRejection', { value: Rejection.prototype });
        Object.defineProperty(globalThis, '__blokServerInvokeSettled', {
          value: (operation, input) => {
            const answer = globalThis.blokServerInvoke(operation, input);
            return answer instanceof Promise
              ? answer.then(undefined, (error) => {
                throw new Rejection(error);
              })
              : answer;
          },
        });
      })();
      """;

  /*
   * Jint counts every allocation a call makes, not what it still holds, so this
   * is churn per conversion rather than resident memory — a reader that builds
   * and discards a string a hundred times has spent it a hundred times over.
   * 512 MiB because it is the only value MEASURED to convert everything that
   * failed at 64 MiB: a 700 KB article with a third of its fields carrying
   * inline markup (all three readers), and a document holding one 32 MiB inline
   * base64 image, whose single materialized copy costs 64 MiB in UTF-16 on its
   * own. Nothing between the two was tried, so this is a value known to work
   * rather than a bisected minimum. Nothing is reserved, so a host that never
   * converts a large document pays nothing for the headroom.
   */
  private const long DefaultAllocationBudgetBytes = 512L * 1024 * 1024;

  /*
   * Floors for the two constraints a host may lower, enforced where a host
   * names them (`FromEmbeddedResource`, and `BlokDocuments.Create` through it)
   * rather than in this constructor, which the package's own tests drive with
   * deliberately starved engines.
   *
   * Both are set BELOW the smallest value measured to work, so the check can
   * never refuse a configuration that would have run:
   *
   * - 8 MiB: loading the 1.14.0 bundle allocates 8,406,648 bytes, so 8 MiB is
   *   measured to fail outright and 9 MiB is the smallest measured to load and
   *   convert. The count is the engine's own tally of a deterministic parse, so
   *   it does not vary by machine — only by bundle, and only upwards.
   * - 100 ms: loading was measured to fail at 300 ms and succeed at 350 ms on
   *   the development machine. This one IS machine-dependent, which is why the
   *   floor sits three and a half times under the measurement instead of at it:
   *   it is here to catch a host that passed milliseconds meaning seconds, not
   *   to publish a supported minimum.
   */
  internal const long MinimumAllocationBudgetBytes = 8L * 1024 * 1024;

  internal static readonly TimeSpan MinimumTimeout = TimeSpan.FromMilliseconds(100);

  /*
   * Ceiling for Jint's built-in MemoryLimitConstraint, which catches deferred
   * string concatenations (like `s += s`) that build a rope without allocating
   * on the managed heap until flattened. Actual per-call allocation budgets are
   * enforced by OperationMemoryConstraint, so one pool can serve both ordinary
   * conversions and larger MCP batches.
   */
  private const long DeferredConcatCeilingBytes = 16L * 1024 * 1024 * 1024;

  private readonly string script;

  // For every engine but the first: parsing is most of a load. The first runs the text itself, so
  // a budget or timeout too small for a load is refused as it always was.
  private readonly Lazy<Prepared<Script>> parsed;
  private readonly TimeSpan timeout;
  private readonly long allocationBudgetBytes;
  private readonly EngineQueue<Engine> engines = new();

  internal JintBlokRuntime(
      string script,
      int poolSize,
      TimeSpan? timeout = null,
      long? allocationBudgetBytes = null)
  {
    ArgumentException.ThrowIfNullOrWhiteSpace(script);
    ArgumentOutOfRangeException.ThrowIfLessThan(poolSize, 1);

    if (allocationBudgetBytes is long budget)
    {
      ArgumentOutOfRangeException.ThrowIfLessThan(budget, 1);
    }

    this.script = script;
    parsed = new Lazy<Prepared<Script>>(() => Engine.PrepareScript(script));
    this.timeout = timeout ?? DefaultTimeout;
    this.allocationBudgetBytes = allocationBudgetBytes ?? DefaultAllocationBudgetBytes;

    for (var index = 0; index < poolSize; index++)
    {
      Engine engine;

      /*
       * Loading the bundle runs under the same timeout and allocation budget a
       * conversion does, so a caller who lowers either too far fails here. The
       * engine's own exception types are withheld from consumers at compile
       * time, so naming one would name something they cannot catch.
       */
      try
      {
        engine = CreateEngine(first: index == 0);
      }
      catch (MemoryLimitExceededException exception)
      {
        throw new BlokRuntimeStartupException(
            "Loading Blok's runtime bundle into an engine allocated more than the "
            + $"{this.allocationBudgetBytes}-byte allocation budget this runtime was created with. "
            + "Loading runs under the same allocation budget as a conversion, so raise "
            + $"`allocationBudgetBytes`: the default is {DefaultAllocationBudgetBytes} bytes (512 MiB), "
            + $"and {MinimumAllocationBudgetBytes} bytes is the floor this package accepts at all.",
            exception);
      }
      catch (TimeoutException exception)
      {
        throw new BlokRuntimeStartupException(
            $"Loading Blok's runtime bundle into an engine ran past the {this.timeout} timeout this "
            + "runtime was created with. Loading runs under the same timeout as a conversion, so "
            + $"raise `timeout`: the default is {DefaultTimeout}, and {MinimumTimeout} is the floor "
            + "this package accepts at all.",
            exception);
      }
      catch (Exception exception)
      {
        throw new BlokRuntimeStartupException(
            "Could not load Blok's runtime bundle into an engine.",
            exception);
      }

      engines.Put(engine);
    }
  }

  /*
   * Checked here, before the bundle is even read, so a host that starved one of
   * the constraints learns it from the argument it passed rather than from an
   * engine failure a second later.
   */
  internal static void ValidateConstraints(TimeSpan? timeout, long? allocationBudgetBytes)
  {
    if (allocationBudgetBytes is long budget)
    {
      ArgumentOutOfRangeException.ThrowIfLessThan(
          budget, MinimumAllocationBudgetBytes, nameof(allocationBudgetBytes));
    }

    if (timeout is TimeSpan limit)
    {
      ArgumentOutOfRangeException.ThrowIfLessThan(limit, MinimumTimeout, nameof(timeout));
    }
  }

  internal static JintBlokRuntime FromEmbeddedResource(
      int? poolSize = null,
      TimeSpan? timeout = null,
      long? allocationBudgetBytes = null)
  {
    ValidateConstraints(timeout, allocationBudgetBytes);

    using var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(BundleResourceName)
        ?? throw new InvalidOperationException($"Embedded resource '{BundleResourceName}' was not found.");
    using var reader = new StreamReader(stream);

    var resolvedPoolSize = poolSize
        ?? Math.Max(1, Math.Min(Environment.ProcessorCount, 4));

    return new JintBlokRuntime(reader.ReadToEnd(), resolvedPoolSize, timeout, allocationBudgetBytes);
  }

  public ValueTask<string> InvokeAsync(
      string operation,
      string inputJson,
      TimeSpan? timeout = null,
      CancellationToken cancellationToken = default) =>
      InvokeAsync(operation, inputJson, timeout, allocationBudgetBytes: null, cancellationToken);

  public ValueTask<string> InvokeAsync(
      string operation,
      string inputJson,
      TimeSpan? timeout,
      long? allocationBudgetBytes,
      CancellationToken cancellationToken = default) =>
      InvokeUntilAsync(operation, inputJson, timeout, allocationBudgetBytes, [], brings: false, CancellationToken.None, cancellationToken);

  // The bundle's answer from an engine that does not hold the named document (src/view/server-runtime.ts).
  private const string DocumentNotKept = "{\"documentNotKept\":true}";

  /// <summary>
  /// Answers a call that brings a document to a pool where a free engine has it by now: the caller
  /// asks for it by name.
  /// </summary>
  internal const string DocumentKept = "{\"documentKept\":true}";

  public ValueTask<string> InvokeUntilAsync(
      string operation,
      string inputJson,
      TimeSpan? timeout,
      long? allocationBudgetBytes,
      IReadOnlyList<string> documents,
      bool brings,
      CancellationToken gone,
      CancellationToken cancellationToken = default)
  {
    ArgumentNullException.ThrowIfNull(inputJson);

    return RunUntilAsync(operation, brings ? inputJson.Length : 0, () => inputJson, timeout, allocationBudgetBytes, documents, gone, cancellationToken);
  }

  public ValueTask<string> BringUntilAsync(
      string operation,
      int length,
      Func<string> write,
      TimeSpan? timeout,
      long? allocationBudgetBytes,
      IReadOnlyList<string> documents,
      CancellationToken gone,
      CancellationToken cancellationToken = default) =>
      RunUntilAsync(operation, Math.Max(1, length), write, timeout, allocationBudgetBytes, documents, gone, cancellationToken);

  // brings is the length of the document the call carries, or 0.
  private async ValueTask<string> RunUntilAsync(
      string operation,
      int brings,
      Func<string> write,
      TimeSpan? timeout,
      long? allocationBudgetBytes,
      IReadOnlyList<string> documents,
      CancellationToken gone,
      CancellationToken cancellationToken)
  {
    var since = Stopwatch.GetTimestamp();

    // An engine that lacks the document says so at once. Asking one that holds it is less work than a
    // second copy.
    while (true)
    {
      var (result, engine) = await RunAsync(operation, brings, write, timeout, allocationBudgetBytes, documents, since, gone, cancellationToken);

      if (engine is null || result != DocumentNotKept || !engines.Lacks(documents, engine, since))
      {
        return result;
      }
    }
  }

  private async ValueTask<(string Result, Engine? Engine)> RunAsync(
      string operation,
      int brings,
      Func<string> write,
      TimeSpan? timeout,
      long? allocationBudgetBytes,
      IReadOnlyList<string> documents,
      long since,
      CancellationToken gone,
      CancellationToken cancellationToken)
  {
    ArgumentNullException.ThrowIfNull(operation);

    ValidateConstraints(timeout, allocationBudgetBytes);

    using var waiting = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, gone);
    if (await engines.TakeAsync(documents, brings, since, waiting.Token) is not { } engine)
    {
      // The call brings a document that a free engine has.
      return (DocumentKept, null);
    }
    string inputJson;

    try
    {
      inputJson = write();
    }
    catch
    {
      engines.Failed(engine);
      engines.Put(engine);
      throw;
    }
    var deadline = Deadline(engine);
    var memory = Memory(engine);
    var callTimeout = timeout ?? this.timeout;
    var callBudget = allocationBudgetBytes ?? this.allocationBudgetBytes;

    /*
     * Jint's deadline stops running code, not the wait on a promise that
     * never settles. This token ends that wait at the same deadline, so one
     * call cannot hold an engine for good.
     */
    using var waitLimit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
    var reusable = true;
    var running = false;
    string? result = null;

    try
    {
      deadline.Begin(callTimeout, CancellationToken.None);

      // Every op's input passes here, so Go and C# read it alike. It runs
      // under the call's deadline, budget and cancellation, before the engine.
      inputJson = JsonInputNormalizer.Normalize(inputJson, callBudget, () =>
      {
        cancellationToken.ThrowIfCancellationRequested();
        deadline.Check();
      });

      running = true;
      var entry = engine.GetValue("blokServerInvoke") is Function ? "__blokServerInvokeSettled" : "blokServerInvoke";
      result = (await OnEngineStack(
          () =>
          {
            memory.Begin(callBudget);

            try
            {
              waitLimit.CancelAfter(callTimeout);
              return engine.InvokeAsync(entry, waitLimit.Token, operation, inputJson).GetAwaiter().GetResult();
            }
            finally
            {
              memory.End();
            }
          })).AsString();
    }
    /*
     * NEVER wrapped: a caller's own cancellation has to stay cancellation, or
     * every `catch (OperationCanceledException)` upstream stops working.
     */
    catch (OperationCanceledException exception) when (running && !cancellationToken.IsCancellationRequested)
    {
      reusable = false;
      throw new BlokDocumentConversionException(BlokConversionFailure.TimedOut, exception);
    }
    catch (OperationCanceledException)
    {
      reusable = !running;
      throw;
    }
    // Only the input rewrite throws this here, and it never touched the engine.
    catch (BlokDocumentConversionException)
    {
      throw;
    }
    /*
     * Only what leaves an engine mid-execution is poison, which is why the two
     * constraint failures replace the engine and the JavaScript ones do not.
     * Runaway recursion is deliberately among the latter: the stack guard turns
     * it into an ordinary JavaScript error, so the engine finished normally and
     * goes straight back in the pool.
     */
    catch (TimeoutException exception)
    {
      reusable = !running;
      throw new BlokDocumentConversionException(BlokConversionFailure.TimedOut, exception);
    }
    catch (MemoryLimitExceededException exception)
    {
      reusable = false;
      throw new BlokDocumentConversionException(BlokConversionFailure.DocumentTooLarge, exception);
    }
    /*
     * Two shapes for one thing. The bundle's entry point is `async`, so an error
     * thrown while reading the input rejects its promise and arrives as a
     * rejection; anything the engine raises outside that promise arrives as a
     * JavaScript exception. Both carry the same error value, and both are
     * classified from it.
     */
    catch (PromiseRejectedException exception)
    {
      var rejected = exception.RejectedValue;

      if (rejected is ObjectInstance wrapper &&
          ReferenceEquals(wrapper.Prototype, engine.GetValue("__blokRejection")))
      {
        rejected = wrapper.Get("value");
      }

      throw new BlokDocumentConversionException(Classify(rejected), exception);
    }
    catch (JavaScriptException exception)
    {
      throw new BlokDocumentConversionException(Classify(exception.Error), exception);
    }
    /*
     * Whatever this is, it left an engine mid-execution, so the engine goes.
     */
    catch (Exception exception)
    {
      reusable = false;
      throw new BlokDocumentConversionException(BlokConversionFailure.Unknown, exception);
    }
    finally
    {
      deadline.End();
      if (result is null)
      {
        engines.Failed(engine);
      }
      else if (result != DocumentNotKept)
      {
        engines.Keeps(documents, engine);
      }

      /*
       * The pool is fixed size, so a slot that is not refilled is gone for
       * good and the pool eventually blocks forever. Building the replacement
       * can itself fail — the bundle load is bounded by the same timeout — so
       * a failure here puts the spent engine back rather than losing the slot,
       * and never throws over whatever brought us into this block.
       */
      Engine returnedEngine;

      try
      {
        returnedEngine = reusable ? engine : CreateEngine();
        if (!reusable)
        {
          engines.Forget(engine);
        }
      }
      catch (Exception)
      {
        returnedEngine = engine;
      }

      engines.Put(returnedEngine);
    }

    return (result, engine);
  }

  /*
   * The runtime rejects input it cannot read by throwing a `TypeError`, and
   * `JSON.parse` rejects malformed JSON with a `SyntaxError`. Nothing else the
   * bundle raises is a statement about the input — the stack guard's own
   * `RangeError` included — so nothing else is reported as one.
   */
  private static BlokConversionFailure Classify(JsValue error)
  {
    string? name;

    /*
     * Reading `name` can run JS (a getter, a toString) that throws. This runs
     * inside a catch clause, so an exception here would escape raw.
     */
    try
    {
      name = error is ObjectInstance instance ? instance.Get("name").ToString() : null;
    }
    catch (JavaScriptException)
    {
      return BlokConversionFailure.Unknown;
    }

    return name is "SyntaxError" or "TypeError"
        ? BlokConversionFailure.InvalidDocument
        : BlokConversionFailure.Unknown;
  }

  /*
   * `StackOverflowGuard` rather than a recursion limit, for the same reason the
   * limit was there: an uncatchable .NET StackOverflowException kills the whole
   * process. The guard measures the remaining native stack instead of counting
   * one function definition's frames, so it keeps that protection while letting
   * an ordinary deeply indented outline through — the readers recurse once per
   * nesting level, and a frame count cannot tell those two apart.
   */
  /*
   * A deadline the HOST arms per call instead of `TimeoutInterval`, which is
   * fixed when the engine is built and so could not give one call a larger
   * budget. It also covers the whole call: the bundle's entry point is async,
   * and the built-in timeout re-arms on every top-level entry.
   */
  private Engine CreateEngine(bool first = false)
  {
    var ready = first ? default : parsed.Value;
    var deadline = new OperationDeadlineConstraint();
    var memory = new OperationMemoryConstraint();
    var engine = new Engine(options =>
    {
      options.Constraint(deadline);
      options.Constraint(memory);
      options.LimitMemory(Math.Max(allocationBudgetBytes, DeferredConcatCeilingBytes));
      options.Constraints.StackOverflowGuard = true;
    });

    deadline.Begin(timeout, CancellationToken.None);
    memory.Begin(allocationBudgetBytes);

    try
    {
      engine.Execute(Prelude);
      AddTextHelper(engine, "blokHashText", HashText);
      AddTextHelper(engine, "blokHashManifest", HashManifest);
      AddTextHelper(engine, "blokSortKeys", SortKeys);
      AddTextHelper(engine, "blokNestsDeeperThan", NestsDeeperThan);
      AddTextHelper(engine, "blokNesting", Nesting);

      return first ? engine.Execute(script) : engine.Execute(ready);
    }
    finally
    {
      memory.End();
      deadline.End();
    }
  }

  // The bundle's own loops as native code, over UTF-16 units: cyrb53 and canonicalJson (src/shared/agent/revision.ts),
  // fnv1a (src/shared/tool-manifest.ts) and textNestsDeeperThan (src/shared/mcp/wire-json.ts).
  private static void AddTextHelper(Engine engine, string name, Func<JsValue, JsValue[], JsValue> helper)
  {
    engine.Global.FastSetProperty(name, new PropertyDescriptor(new ClrFunction(engine, name, helper), writable: true, enumerable: false, configurable: true));
  }

  private static JsValue NestsDeeperThan(JsValue self, JsValue[] arguments)
  {
    var limit = arguments[1].AsNumber();

    return NestingUpTo(arguments[0].AsString(), limit) > limit ? JsBoolean.True : JsBoolean.False;
  }

  private static JsValue Nesting(JsValue self, JsValue[] arguments)
  {
    return arguments.Length > 0 && arguments[0].IsString()
        ? JsNumber.Create(NestingUpTo(arguments[0].AsString(), double.PositiveInfinity))
        : JsValue.Undefined;
  }

  // depthOf (src/shared/agent/snapshot.ts) of the value a JSON text holds. It stops once past the limit.
  private static int NestingUpTo(string text, double limit)
  {
    var (depth, deepest) = (0, 0);
    var inString = false;

    for (var at = 0; at < text.Length; at++)
    {
      switch (text[at])
      {
        case '\\' when inString:
          at++;
          break;
        case '"':
          inString = !inString;
          break;
        case '{' or '[' when !inString:
          deepest = Math.Max(deepest, ++depth);
          if (depth > limit)
          {
            return deepest;
          }
          break;
        case '}' or ']' when !inString:
          depth--;
          break;
      }
    }

    return deepest;
  }

  private static JsValue HashManifest(JsValue self, JsValue[] arguments)
  {
    if (arguments.Length == 0 || !arguments[0].IsString())
    {
      return JsValue.Undefined;
    }
    var hash = 0x811c9dc5u;

    foreach (var unit in arguments[0].AsString())
    {
      hash = unchecked((hash ^ unit) * 0x01000193u);
    }

    return hash.ToString("x8", CultureInfo.InvariantCulture);
  }

  private static JsValue SortKeys(JsValue self, JsValue[] arguments)
  {
    return arguments.Length > 0 && arguments[0].IsString() && JsonKeySorter.Sort(arguments[0].AsString()) is { } sorted
        ? new JsString(sorted)
        : JsValue.Undefined;
  }

  private static JsValue HashText(JsValue self, JsValue[] arguments)
  {
    if (arguments.Length == 0 || !arguments[0].IsString())
    {
      return JsValue.Undefined;
    }
    var (h1, h2) = (0xdeadbeefu, 0x41c6ce57u);

    unchecked
    {
      foreach (var unit in arguments[0].AsString())
      {
        h1 = (h1 ^ unit) * 2654435761u;
        h2 = (h2 ^ unit) * 1597334677u;
      }
      h1 = ((h1 ^ (h1 >> 16)) * 2246822507u) ^ ((h2 ^ (h2 >> 13)) * 3266489909u);
      h2 = ((h2 ^ (h2 >> 16)) * 2246822507u) ^ ((h1 ^ (h1 >> 13)) * 3266489909u);
    }

    return (((ulong)(h2 & 0x1fffff) << 32) | h1).ToString("x", CultureInfo.InvariantCulture);
  }

  /*
   * The stack guard stops recursion where the CALLING thread's native stack
   * runs low, so on a thread-pool thread the depth a document could
   * nest depended on how deep the caller already was and on JIT tiering:
   * 26 to 175 outline levels to HTML, measured, against a fixture that needs
   * 120. Every call runs on a fresh thread of its own fixed stack instead,
   * where the reachable depth no longer depends on the caller. 32 MiB, as
   * the Rust server's engine thread; it converts about 2500 toggles in
   * toggles to HTML, and lists in lists take no stack. A thread costs about
   * 0.1 ms to start, against about 0.35 ms for the smallest conversion.
   */
  private const int EngineStackBytes = 32 << 20;

  private static Task<JsValue> OnEngineStack(Func<JsValue> run)
  {
    var done = new TaskCompletionSource<JsValue>(TaskCreationOptions.RunContinuationsAsynchronously);
    var thread = new Thread(
        () =>
        {
          try
          {
            done.SetResult(run());
          }
          catch (Exception exception)
          {
            done.SetException(exception);
          }
        },
        EngineStackBytes)
    {
      IsBackground = true,
      Name = "blok-jint",
    };

    thread.Start();

    return done.Task;
  }

  private static OperationDeadlineConstraint Deadline(Engine engine)
  {
    return engine.Constraints.Find<OperationDeadlineConstraint>()
        ?? throw new InvalidOperationException("A Blok runtime engine has no deadline constraint.");
  }

  private static OperationMemoryConstraint Memory(Engine engine)
  {
    return engine.Constraints.Find<OperationMemoryConstraint>()
        ?? throw new InvalidOperationException("A Blok runtime engine has no memory constraint.");
  }
}
