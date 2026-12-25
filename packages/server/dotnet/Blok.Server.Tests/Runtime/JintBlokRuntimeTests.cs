using System.Text.Json;
using Blok.Server.Documents;
using Blok.Server.Runtime;
using Xunit;

namespace Blok.Server.Tests.Runtime;

public sealed class JintBlokRuntimeTests
{
  // Parsing the bundle is most of an engine's load, and every engine runs the same text.
  [Fact]
  public void AllEnginesAfterTheFirstShareOneParse()
  {
    var one = AllocatedByAPoolOf(1);
    var eight = AllocatedByAPoolOf(8);

    Assert.True(eight < one * 5, $"1 engine: {one} bytes, 8 engines: {eight} bytes");
  }

  private static long AllocatedByAPoolOf(int size)
  {
    var before = GC.GetAllocatedBytesForCurrentThread();
    _ = JintBlokRuntime.FromEmbeddedResource(poolSize: size);

    return GC.GetAllocatedBytesForCurrentThread() - before;
  }

  // An engine keeps what earlier calls built, so the next call takes the one used last.
  [Fact]
  public async Task OneCallAtATimeStaysOnOneEngine()
  {
    var runtime = new JintBlokRuntime(
        "let calls = 0; globalThis.blokServerInvoke = () => String(++calls);", poolSize: 3);

    for (var call = 1; call <= 20; call++)
    {
      Assert.Equal(call.ToString(System.Globalization.CultureInfo.InvariantCulture), await runtime.InvokeAsync("count", "{}"));
    }
  }

  [Fact]
  public async Task ImportsMarkdown()
  {
    var runtime = JintBlokRuntime.FromEmbeddedResource(poolSize: 1);

    var output = await runtime.InvokeAsync(
        "markdownToBlocks",
        """{"markdown":"# Hello"}""");

    var block = FirstBlock(output);
    Assert.Equal("header", block.GetProperty("type").GetString());
    Assert.Equal("""[{"text":"Hello"}]""", block.GetProperty("data").GetProperty("text").GetRawText());
    Assert.Equal(1, block.GetProperty("data").GetProperty("level").GetInt32());
  }

  [Fact]
  public async Task ImportsMarkdownMath()
  {
    var runtime = JintBlokRuntime.FromEmbeddedResource(poolSize: 1);

    var output = await runtime.InvokeAsync(
        "markdownToBlocks",
        """{"markdown":"$$E = mc^2$$"}""");

    var data = FirstBlock(output).GetProperty("data");
    Assert.Equal("E = mc^2", data.GetProperty("code").GetString());
    Assert.Equal("latex", data.GetProperty("language").GetString());
  }

  [Fact]
  public async Task ConvertsHtmlFieldsToSegmentsInOrder()
  {
    var runtime = JintBlokRuntime.FromEmbeddedResource(poolSize: 1);

    var output = await runtime.InvokeAsync(
        "htmlFieldsToSegments",
        """[{"id":"a","type":"paragraph","field":"text","html":"Hi <b>there</b>"},{"type":"header","field":"text","html":"a &lt; b &amp;&amp; <img src=\"x.png\">"}]""");

    using var document = JsonDocument.Parse(output);
    var fields = document.RootElement;
    Assert.Equal(2, fields.GetArrayLength());

    var first = fields[0];
    Assert.Equal("a", first.GetProperty("id").GetString());
    Assert.Equal("paragraph", first.GetProperty("type").GetString());
    Assert.Equal("text", first.GetProperty("field").GetString());
    Assert.Equal(
        """[{"text":"Hi "},{"text":"there","marks":{"bold":true}}]""",
        first.GetProperty("segments").GetRawText());

    var second = fields[1];
    Assert.False(second.TryGetProperty("id", out _));
    Assert.Equal("header", second.GetProperty("type").GetString());
    var segments = second.GetProperty("segments");
    Assert.Equal(2, segments.GetArrayLength());
    Assert.Equal("a < b && ", segments[0].GetProperty("text").GetString());
    Assert.False(segments[0].TryGetProperty("marks", out _));
    Assert.Equal("<img src=\"x.png\">", segments[1].GetProperty("embed").GetProperty("html").GetString());
  }

  [Fact]
  public async Task RendersHtml()
  {
    var runtime = JintBlokRuntime.FromEmbeddedResource(poolSize: 1);

    var output = await runtime.InvokeAsync(
        "blocksToHtml",
        """{"blocks":[{"type":"paragraph","data":{"text":"Hi <b>there</b>"}}]}""");

    Assert.Equal("<p>Hi <b>there</b></p>", output);
  }

  [Fact]
  public async Task RendersPlainText()
  {
    var runtime = JintBlokRuntime.FromEmbeddedResource(poolSize: 1);

    var output = await runtime.InvokeAsync(
        "blocksToPlainText",
        """{"blocks":[{"type":"paragraph","data":{"text":"Hi <b>there</b>"}}]}""");

    Assert.Equal("Hi there", output);
  }

  [Fact]
  public async Task HandlesConcurrentCallsWithoutSharingAnEngine()
  {
    var runtime = JintBlokRuntime.FromEmbeddedResource(poolSize: 4);
    using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));

    var calls = Enumerable.Range(0, 64).Select(async index =>
    {
      var expected = $"row-{index}";
      var input = JsonSerializer.Serialize(new
      {
        blocks = new[]
              {
                    new
                    {
                        type = "paragraph",
                        data = new { text = expected },
                    },
            },
      });

      var output = await runtime.InvokeAsync("blocksToPlainText", input, cancellationToken: timeout.Token);
      Assert.Equal(expected, output);
    });

    await Task.WhenAll(calls).WaitAsync(timeout.Token);
  }

  [Fact]
  public async Task ReplacesAnEngineAfterCancellation()
  {
    const string script = """
            globalThis.blokServerInvoke = async (operation) => {
              if (operation === 'wait') return await new Promise(() => {});
              return 'ok';
            };
            """;
    var runtime = new JintBlokRuntime(script, poolSize: 1);
    using var cancelled = new CancellationTokenSource(TimeSpan.FromMilliseconds(50));

    await Assert.ThrowsAnyAsync<OperationCanceledException>(
        () => runtime.InvokeAsync("wait", "{}", cancellationToken: cancelled.Token).AsTask());

    using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
    var output = await runtime.InvokeAsync("ready", "{}", cancellationToken: timeout.Token);
    Assert.Equal("ok", output);
  }

  private const string PendingScript = """
            let calls = 0;
            globalThis.blokServerInvoke = async (operation) => {
              calls++;
              if (operation === 'wait') return await new Promise(() => {});
              return String(calls);
            };
            """;

  /*
   * A promise that never settles: the caller's cancel before the call
   * timeout ends the wait with the cancel, and the engine is replaced. Go
   * and Rust pin the same.
   */
  [Fact]
  public async Task WaitsOnAPendingPromiseUntilTheCallerCancels()
  {
    var runtime = new JintBlokRuntime(PendingScript, poolSize: 1, timeout: TimeSpan.FromSeconds(5));
    using var cancelled = new CancellationTokenSource(TimeSpan.FromMilliseconds(300));
    var clock = System.Diagnostics.Stopwatch.StartNew();

    await Assert.ThrowsAnyAsync<OperationCanceledException>(
        () => runtime.InvokeAsync("wait", "{}", cancellationToken: cancelled.Token).AsTask());

    Assert.InRange(clock.Elapsed, TimeSpan.FromMilliseconds(250), TimeSpan.FromSeconds(4));
    Assert.Equal("1", await runtime.InvokeAsync("count", "{}"));
  }

  /*
   * With no cancel the wait ends at the call timeout, as a timeout, and the
   * engine is replaced, so one call cannot hold a pool of 1 for good.
   */
  [Fact]
  public async Task EndsAPendingPromiseAtTheCallTimeout()
  {
    var runtime = new JintBlokRuntime(PendingScript, poolSize: 1, timeout: TimeSpan.FromMilliseconds(200));
    var clock = System.Diagnostics.Stopwatch.StartNew();

    var failure = await Assert.ThrowsAsync<BlokDocumentConversionException>(
        () => runtime.InvokeAsync("wait", "{}").AsTask().WaitAsync(TimeSpan.FromSeconds(5)));

    Assert.Equal(BlokConversionFailure.TimedOut, failure.Reason);
    Assert.InRange(clock.Elapsed, TimeSpan.FromMilliseconds(150), TimeSpan.FromSeconds(3));
    Assert.Equal("1", await runtime.InvokeAsync("count", "{}").AsTask().WaitAsync(TimeSpan.FromSeconds(5)));
  }

  [Fact]
  public async Task TimesOutInsteadOfHanging()
  {
    const string script = """
      globalThis.blokServerInvoke = function () {
        for (;;) {}
      };
      """;
    var runtime = new JintBlokRuntime(script, poolSize: 1, timeout: TimeSpan.FromMilliseconds(200));

    var failure = await Assert.ThrowsAsync<BlokDocumentConversionException>(
        async () => await runtime.InvokeAsync("blocksToMarkdown", "{}"));

    Assert.Equal(BlokConversionFailure.TimedOut, failure.Reason);
  }

  /// <summary>
  /// A consumer explaining the failure to its own users must not have to
  /// reference the engine package to name what went wrong. Every one of these
  /// arrived as an engine type before, which is how a downstream reader ended
  /// up matching on a substring the engine does not even write.
  /// </summary>
  [Fact]
  public async Task ReportsAMemoryLimitAsBloksOwnFailure()
  {
    const string script = "globalThis.blokServerInvoke = function () {"
        + "  let grown = 'x';"
        + "  for (;;) { grown += grown; }"
        + "};";
    var runtime = new JintBlokRuntime(script, poolSize: 1, allocationBudgetBytes: 8 * 1024 * 1024);

    var failure = await Assert.ThrowsAsync<BlokDocumentConversionException>(
        async () => await runtime.InvokeAsync("blocksToHtml", "{}"));

    Assert.Equal(BlokConversionFailure.DocumentTooLarge, failure.Reason);
  }

  private const string EchoScript = "globalThis.blokServerInvoke = function (op, input) { return input; };";

  [Fact]
  public async Task HandsTheEngineTheLastValueOfARepeatedKey()
  {
    var runtime = new JintBlokRuntime(EchoScript, poolSize: 1);

    Assert.Equal("""{"a":2,"b":1}""", await runtime.InvokeAsync("x", """{"a":1,"b":1,"a":2}"""));
  }

  /// <summary>
  /// The rewrite runs on the host, so it is held to the engine's allocation
  /// budget too. The echo script would hand the text back if it got that far.
  /// </summary>
  [Fact]
  public async Task RefusesARewriteLargerThanTheAllocationBudgetAndKeepsServing()
  {
    var runtime = new JintBlokRuntime(EchoScript, poolSize: 1, allocationBudgetBytes: 8 * 1024 * 1024);
    var blocks = string.Join(",", Enumerable.Range(0, 100_000).Select(i => $$$"""{"id":"b{{{i}}}","type":"paragraph","data":{"text":"x"}}"""));

    var failure = await Assert.ThrowsAsync<BlokDocumentConversionException>(
        async () => await runtime.InvokeAsync("x", $$"""{"blocks":[],"blocks":[{{blocks}}]}"""));

    Assert.Equal(BlokConversionFailure.DocumentTooLarge, failure.Reason);
    Assert.IsType<InsufficientMemoryException>(failure.InnerException);
    Assert.Equal("{}", await runtime.InvokeAsync("x", "{}"));
  }

  /// <summary>
  /// The stack guard's <c>RangeError</c>, and anything else the bundle raises
  /// that is not a rejection of the input, is NOT reported as a bad document.
  /// It is still Blok's own exception: the point is that a caller never sees an
  /// engine type, not that every failure is blamed on what it sent.
  /// </summary>
  [Fact]
  public async Task DoesNotBlameTheDocumentForAFailureThatIsNotAboutIt()
  {
    const string script = "globalThis.blokServerInvoke = function () {"
        + "  throw new Error('the bundle itself broke');"
        + "};";
    var runtime = new JintBlokRuntime(script, poolSize: 1);

    var failure = await Assert.ThrowsAsync<BlokDocumentConversionException>(
        async () => await runtime.InvokeAsync("blocksToHtml", "{}"));

    Assert.Equal(BlokConversionFailure.Unknown, failure.Reason);
  }

  /// <summary>
  /// The protection that matters is that the process survives: a .NET
  /// StackOverflowException cannot be caught and takes the host with it. The
  /// stack guard converts it into an ordinary JavaScript error, which means the
  /// engine is still usable afterwards — so the pool must NOT treat it as
  /// poison, and the second call here is what proves the slot was not lost.
  /// </summary>
  [Fact]
  public async Task SurvivesRunawayRecursionAndKeepsServing()
  {
    const string script = """
      globalThis.blokServerInvoke = function (operation) {
        if (operation === 'runaway') {
          const recurse = (depth) => depth === 0 ? 0 : recurse(depth - 1) + 1;
          return String(recurse(1000000));
        }
        return 'ok';
      };
      """;
    var runtime = new JintBlokRuntime(script, poolSize: 1);

    await Assert.ThrowsAnyAsync<Exception>(
        async () => await runtime.InvokeAsync("runaway", "{}"));

    Assert.Equal("ok", await runtime.InvokeAsync("blocksToMarkdown", "{}"));
  }

  /// <summary>
  /// A one-off job (migrating a room) may need more than the runtime's
  /// default. The budget is per call: the next call is back on the default.
  /// </summary>
  [Fact]
  public async Task APerCallTimeoutReplacesTheDefaultForThatCallOnly()
  {
    var runtime = new JintBlokRuntime(SpinningScript, poolSize: 1, timeout: TimeSpan.FromMilliseconds(200));

    Assert.Equal("ok", await runtime.InvokeAsync("spin", "{}", timeout: TimeSpan.FromSeconds(30)));

    var failure = await Assert.ThrowsAsync<BlokDocumentConversionException>(
        async () => await runtime.InvokeAsync("spin", "{}"));
    Assert.Equal(BlokConversionFailure.TimedOut, failure.Reason);
  }

  [Fact]
  public async Task APerCallTimeoutCanBeShorterThanTheDefault()
  {
    var runtime = new JintBlokRuntime(SpinningScript, poolSize: 1);

    var failure = await Assert.ThrowsAsync<BlokDocumentConversionException>(
        async () => await runtime.InvokeAsync("spin", "{}", timeout: TimeSpan.FromMilliseconds(200)));

    Assert.Equal(BlokConversionFailure.TimedOut, failure.Reason);
  }

  [Fact]
  public async Task KeepsServingAfterATimeout()
  {
    const string script = """
      globalThis.blokServerInvoke = function (operation) {
        if (operation === 'spin') { for (;;) {} }
        return 'ok';
      };
      """;
    var runtime = new JintBlokRuntime(script, poolSize: 1, timeout: TimeSpan.FromMilliseconds(200));

    // Repeated, not once: the pool is fixed size, so a slot that goes
    // unreturned even on the third failure leaves every later caller waiting
    // on a reader that will never be written to again.
    for (var attempt = 0; attempt < 3; attempt++)
    {
      await Assert.ThrowsAnyAsync<Exception>(
          async () => await runtime.InvokeAsync("spin", "{}"));

      Assert.Equal("ok", await runtime.InvokeAsync("blocksToMarkdown", "{}"));
    }
  }

  /// <summary>
  /// A long article has to convert under the engine's own memory limit. Joining
  /// the finished segments by repeated concatenation allocated the whole
  /// document again for every block, which is quadratic: 250 KB already
  /// allocated past 64 MB and the conversion failed outright rather than merely
  /// running slowly. Sized at 600 KB deliberately — well past where the old
  /// shape died — so the limit is proven to scale with the document rather than
  /// merely to have been nudged.
  ///
  /// <para>blocksToHtml was left out when that was fixed and failed for its own
  /// reason: it sanitized every inline field, and sanitizing parses the fragment
  /// twice — once for a &lt;div&gt; parse context rebuilt per call. A field with no
  /// markup now skips the parser entirely, so every reader here is covered.</para>
  /// </summary>
  [Theory]
  [InlineData("blocksToPlainText")]
  [InlineData("blocksToMarkdown")]
  [InlineData("blocksToHtml")]
  public async Task ConvertsALongArticleWithoutExhaustingTheMemoryLimit(string operation)
  {
    var runtime = JintBlokRuntime.FromEmbeddedResource(poolSize: 1, timeout: TimeSpan.FromMinutes(5));
    var paragraph = string.Join(' ', Enumerable.Repeat("слово", 30));
    var blocks = Enumerable.Range(0, 3600).Select(index => new
    {
      id = $"b{index}",
      type = "paragraph",
      data = new { text = paragraph },
    });
    var input = JsonSerializer.Serialize(new { blocks });

    Assert.True(input.Length > 600_000, $"the document has to be long enough to matter: {input.Length}");

    var output = await runtime.InvokeAsync(operation, input);

    Assert.Contains(paragraph, output, StringComparison.Ordinal);
  }

  /// <summary>
  /// A pasted screenshot is stored as a data URL in an image's url, often
  /// several MiB long. Writing a URL as a Markdown destination must cost about
  /// its length, not a string per character. A bookmark cannot take a data
  /// URL as a link, so it carries a long https URL instead.
  /// </summary>
  [Theory]
  [InlineData("image", "data:image/png;base64,")]
  [InlineData("bookmark", "https://example.com/?q=")]
  public async Task WritesAMultiMegabyteUrlToMarkdown(string type, string prefix)
  {
    var runtime = JintBlokRuntime.FromEmbeddedResource(poolSize: 1, timeout: TimeSpan.FromMinutes(2));
    var url = prefix + new string('A', 3 * 1024 * 1024);
    var input = JsonSerializer.Serialize(new
    {
      blocks = new[] { new { id = "u1", type, data = new { url } } },
    });

    var output = await runtime.InvokeAsync("blocksToMarkdown", input);

    Assert.Contains($"({url})", output, StringComparison.Ordinal);
  }

  /// <summary>
  /// A deeply indented outline has to convert. The readers recurse once per
  /// nesting level, and a frame COUNT on one function definition cannot tell an
  /// ordinary nested list from a runaway recursion — it stops both. The
  /// protection that matters is that the process survives, and that is a
  /// property of the native stack, not of a frame count.
  /// </summary>
  [Theory]
  [InlineData("blocksToPlainText")]
  [InlineData("blocksToMarkdown")]
  public async Task ConvertsADeeplyNestedOutline(string operation)
  {
    var runtime = JintBlokRuntime.FromEmbeddedResource(poolSize: 1, timeout: TimeSpan.FromMinutes(2));
    var blocks = Enumerable.Range(0, 120).Select(depth => new
    {
      id = $"n{depth}",
      parent = depth == 0 ? null : $"n{depth - 1}",
      type = "list",
      data = new { style = "unordered", text = $"level {depth}" },
    });
    var input = JsonSerializer.Serialize(new { blocks });

    var output = await runtime.InvokeAsync(operation, input);

    Assert.Contains("level 119", output, StringComparison.Ordinal);
  }

  /// <summary>
  /// How deep a document may nest must not depend on who calls. The stack
  /// guard measures the calling thread's native stack, so a call from a thread
  /// that had already spent 512 KiB stopped at about 100
  /// outline levels to HTML, and one from a fresh thread at about 170. Every
  /// call now runs on an engine thread of its own fixed stack.
  /// </summary>
  [Fact]
  public void ConvertsTheSameDepthWhateverTheCallerHasSpentOfItsStack()
  {
    var runtime = JintBlokRuntime.FromEmbeddedResource(poolSize: 1, timeout: TimeSpan.FromMinutes(2));
    var blocks = Enumerable.Range(0, 1000).Select(depth => new
    {
      id = $"n{depth}",
      parent = depth == 0 ? null : $"n{depth - 1}",
      type = "list",
      data = new { style = "unordered", text = $"level {depth}" },
    });
    var input = JsonSerializer.Serialize(new { blocks });
    string? output = null;
    Exception? failure = null;
    var caller = new Thread(() =>
    {
      try
      {
        output = Spend(512, () => Convert(runtime, input));
      }
      catch (Exception exception)
      {
        failure = exception;
      }
    });

    caller.Start();
    caller.Join();

    Assert.Null(failure);
    Assert.Contains("level 999", output, StringComparison.Ordinal);
  }

  /// <summary>
  /// The shared fixture asks for 2300 levels to HTML. Code that is not yet
  /// optimized takes more stack per level, so the stack needs room above that.
  /// The allocation budget is raised, because by default it stops HTML near 2400.
  /// </summary>
  [Fact]
  public async Task HasStackForMoreLevelsThanTheSharedFixtureAsksFor()
  {
    var runtime = JintBlokRuntime.FromEmbeddedResource(
        poolSize: 1,
        timeout: TimeSpan.FromMinutes(5),
        allocationBudgetBytes: 2L << 30);
    var blocks = Enumerable.Range(0, 2600).Select(depth => new
    {
      id = $"n{depth}",
      parent = depth == 0 ? null : $"n{depth - 1}",
      type = "list",
      data = new { style = "unordered", text = $"level {depth}" },
    });

    var output = await runtime.InvokeAsync("blocksToHtml", JsonSerializer.Serialize(new { blocks }));

    Assert.Contains("level 2599", output, StringComparison.Ordinal);
  }

#pragma warning disable xUnit1031 // The call must start on the caller's own spent stack, not on an await continuation.
  private static string Convert(JintBlokRuntime runtime, string input) =>
      runtime.InvokeAsync("blocksToHtml", input).AsTask().GetAwaiter().GetResult();
#pragma warning restore xUnit1031

  [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
  private static string Spend(int kibibytes, Func<string> then)
  {
    Span<byte> frame = stackalloc byte[1024];

    frame[0] = 1;

    return kibibytes <= 0 ? then() : Spend(kibibytes - frame[0], then);
  }

  /// <summary>
  /// The regression its plain-prose sibling above cannot catch. That document's
  /// fields are bare words — no <c>&lt;</c>, no <c>&amp;</c> — so every one of
  /// them takes the fast path that skips the HTML tokenizer entirely, which
  /// means it proves nothing about a real article. A field carrying inline
  /// markup is parsed, and parsing allocates: measured at the old 64 MiB
  /// budget, a 300 KB article with a third of its fields marked up already
  /// exhausted it in <c>blocksToHtml</c>, and a 700 KB one exhausted it in all
  /// three readers, while the same 700 KB with the markup stripped converted in
  /// 34 ms.
  ///
  /// <para>No duration is asserted: these tests measure real time on a box that
  /// is also running other suites. That it converts at all is the property.</para>
  /// </summary>
  [Theory]
  [InlineData("blocksToPlainText")]
  [InlineData("blocksToMarkdown")]
  [InlineData("blocksToHtml")]
  public async Task ConvertsALongArticleWhoseFieldsCarryInlineMarkup(string operation)
  {
    var runtime = JintBlokRuntime.FromEmbeddedResource(poolSize: 1, timeout: TimeSpan.FromMinutes(5));
    var input = MarkedUpArticle();

    Assert.True(input.Length > 700_000, $"the document has to be long enough to matter: {input.Length}");

    var output = await runtime.InvokeAsync(operation, input);

    Assert.Contains("paragraph 1799", output, StringComparison.Ordinal);
  }

  /// <summary>
  /// The budget reaches a conversion, and the old default was the defect: the
  /// very document the theory above converts fails at 64 MiB, which is exactly
  /// what shipped. A caller that lowers it back gets a bounded conversion and a
  /// reason it can act on rather than an engine type.
  /// </summary>
  [Fact]
  public async Task StopsAConversionThatOutgrowsTheBudgetItWasGiven()
  {
    var runtime = JintBlokRuntime.FromEmbeddedResource(
        poolSize: 1,
        timeout: TimeSpan.FromMinutes(5),
        allocationBudgetBytes: 64 * 1024 * 1024);

    var failure = await Assert.ThrowsAsync<BlokDocumentConversionException>(
        async () => await runtime.InvokeAsync("blocksToHtml", MarkedUpArticle()));

    Assert.Equal(BlokConversionFailure.DocumentTooLarge, failure.Reason);
  }

  /// <summary>
  /// Loading the bundle is bounded by the same budget and timeout a conversion
  /// is, so a caller who sets either too low fails before any document does —
  /// and now on the argument itself, which names the floor. Above the floor the
  /// load can still fail, and that is
  /// <see cref="BlokRuntimeStartupException"/>; see
  /// <c>Documents/BlokRuntimeStartupTests.cs</c>.
  /// </summary>
  [Theory]
  [InlineData("budget", "allocationBudgetBytes")]
  [InlineData("timeout", "timeout")]
  public void ExplainsAStartUpTooSmallToLoadTheBundle(string setting, string parameter)
  {
    var failure = Assert.Throws<ArgumentOutOfRangeException>(() => JintBlokRuntime.FromEmbeddedResource(
        poolSize: 1,
        timeout: setting == "timeout" ? TimeSpan.FromMilliseconds(1) : null,
        allocationBudgetBytes: setting == "budget" ? 1024 : null));

    Assert.Equal(parameter, failure.ParamName);
  }

  [Fact]
  public async Task HonorsAPerCallAllocationBudgetOverrideWithoutAffectingDefaultCalls()
  {
    const string script = """
      globalThis.blokServerInvoke = function () {
        const chunks = [];
        for (let i = 0; i < 20000; i++) {
          chunks.push({ index: i, text: 'payload-' + i + '-' + 'x'.repeat(256) });
        }
        return String(chunks.length);
      };
      """;
    var runtime = new JintBlokRuntime(script, poolSize: 1, allocationBudgetBytes: 8L * 1024 * 1024);

    // Default budget (8 MiB) rejects the call.
    var failure = await Assert.ThrowsAsync<BlokDocumentConversionException>(
        async () => await runtime.InvokeAsync("work", "{}"));
    Assert.Equal(BlokConversionFailure.DocumentTooLarge, failure.Reason);

    // Per-call override (256 MiB) lets the same call finish on the same engine pool.
    var output = await runtime.InvokeAsync("work", "{}", timeout: null, allocationBudgetBytes: 256L * 1024 * 1024);
    Assert.Equal("20000", output);

    // Subsequent default calls still enforce the pool's 8 MiB budget.
    var after = await Assert.ThrowsAsync<BlokDocumentConversionException>(
        async () => await runtime.InvokeAsync("work", "{}"));
    Assert.Equal(BlokConversionFailure.DocumentTooLarge, after.Reason);
  }

  [Fact]
  public async Task RefusesAPerCallAllocationBudgetBelowTheFloor()
  {
    var runtime = new JintBlokRuntime(EchoScript, poolSize: 1);

    var failure = await Assert.ThrowsAsync<ArgumentOutOfRangeException>(
        async () => await runtime.InvokeAsync("x", "{}", timeout: null, allocationBudgetBytes: 1024));

    Assert.Equal("allocationBudgetBytes", failure.ParamName);
  }

  /// <summary>
  /// A long article shaped like a real one: a third of its paragraphs carry
  /// bold, a link and an entity, which is the markup density measured on the
  /// article that first failed.
  /// </summary>
  /// <summary>Runs for about 600 ms of wall clock, then answers.</summary>
  private const string SpinningScript = """
    globalThis.blokServerInvoke = function () {
      const until = Date.now() + 600;
      while (Date.now() < until) {}
      return 'ok';
    };
    """;

  private static string MarkedUpArticle()
  {
    const string plain = "An entirely ordinary paragraph with no markup at all inside it, ";
    const string marked = "Ships <b>today</b> &amp; see <a href=\"https://example.com/a\">the details</a>, ";
    var blocks = Enumerable.Range(0, 1800).Select(index => new
    {
      id = $"b{index}",
      type = "paragraph",
      data = new
      {
        text = string.Concat(Enumerable.Repeat(index % 3 == 0 ? marked : plain, 5)) + $"paragraph {index}",
      },
    });

    return JsonSerializer.Serialize(new { blocks });
  }

  private static JsonElement FirstBlock(string output)
  {
    using var document = JsonDocument.Parse(output);
    return document.RootElement.GetProperty("blocks")[0].Clone();
  }
}
