using System.Text.Json.Nodes;
using Blok.Server.AspNetCore;
using Blok.Server.Mcp.Core;
using Blok.Server.Mcp.Outbound;
using Blok.Server.Runtime;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Blok.Server.Mcp.Tests;

public sealed class McpBudgetTests : IDisposable
{
  private readonly string dir = Directory.CreateTempSubdirectory("blok-mcp-budget-").FullName;

  public McpBudgetTests()
  {
    File.WriteAllText(Path.Combine(dir, "doc.json"), """{"blocks":[]}""");
  }

  public void Dispose()
  {
    Directory.Delete(dir, recursive: true);
  }

  // A batch past the engine's budget is the agent's to split, not a JSON-RPC -32603.
  [Fact]
  public async Task ABatchPastTheAllocationBudgetIsAToolError()
  {
    // 256 MiB opens a document; 300 inserts of 2000 characters need about 760 MiB.
    var bundle = new McpBundle(JintBlokRuntime.FromEmbeddedResource(1, TimeSpan.FromSeconds(60), 256L << 20));
    await using var core = new McpServerCore(bundle, new McpConfig { Source = new McpSourceConfig.Files(dir) }, new McpHttpCaller());
    var caller = await core.CallerAsync("local", "test", null, CancellationToken.None);
    var open = await core.CallToolAsync("blok_open", new JsonObject { ["documentId"] = "doc", ["write"] = true }, caller, null, CancellationToken.None);
    var commands = new JsonArray([.. Enumerable.Range(0, 300).Select(_ => (JsonNode)new JsonObject
    {
      ["name"] = "block.insert",
      ["args"] = new JsonObject { ["type"] = "paragraph", ["data"] = new JsonObject { ["text"] = new string('a', 2000) } },
    })]);

    var result = await core.CallToolAsync(
        "blok_execute", new JsonObject { ["handle"] = open.Answer!["structuredContent"]!["handle"]!.DeepClone(), ["commands"] = commands }, caller, null, CancellationToken.None);
    var answer = result.Answer!;

    Assert.True((bool?)answer["isError"]);
    Assert.Equal("INVALID_ARGS", (string?)answer["structuredContent"]?["error"]?["code"]);
    Assert.False((bool?)answer["structuredContent"]?["error"]?["retryable"]);
  }

  private sealed class RecordingRuntime(IBlokRuntime inner) : IBlokRuntime
  {
    internal List<(string Operation, TimeSpan? Timeout, bool Cancellable)> Calls { get; } = [];

    public ValueTask<string> InvokeAsync(string operation, string inputJson, TimeSpan? timeout = null, CancellationToken cancellationToken = default)
    {
      lock (Calls)
      {
        Calls.Add((operation, timeout, cancellationToken.CanBeCanceled));
      }

      return inner.InvokeAsync(operation, inputJson, timeout, cancellationToken);
    }
  }

  // An execute ignores the client's cancel (as Node's does), so the runtime's own deadline is what
  // ends a runaway one: every runtime call carries the 60 s budget, which ends even an uncancellable
  // call (JintBlokRuntimeTests.TimesOutInsteadOfHanging).
  [Fact]
  public async Task AnExecuteTheClientCannotCancelStillRunsUnderTheCallDeadline()
  {
    var runtime = new RecordingRuntime(JintBlokRuntime.FromEmbeddedResource(1, TimeSpan.FromSeconds(60), 256L << 20));
    await using var core = new McpServerCore(new McpBundle(runtime), new McpConfig { Source = new McpSourceConfig.Files(dir) }, new McpHttpCaller());
    var caller = await core.CallerAsync("local", "test", null, CancellationToken.None);
    var open = await core.CallToolAsync("blok_open", new JsonObject { ["documentId"] = "doc", ["write"] = true }, caller, null, CancellationToken.None);

    await core.CallToolAsync("blok_execute", new JsonObject
    {
      ["handle"] = open.Answer!["structuredContent"]!["handle"]!.DeepClone(),
      ["commands"] = new JsonArray(new JsonObject { ["name"] = "doc.setTitle", ["args"] = new JsonObject { ["title"] = "x" } }),
    }, caller, null, CancellationToken.None);

    var execute = runtime.Calls.Single(call => call.Operation == "agentExecute");

    Assert.False(execute.Cancellable);
    Assert.Equal(TimeSpan.FromSeconds(60), execute.Timeout);
    Assert.All(runtime.Calls, call => Assert.NotNull(call.Timeout));
  }

  [Theory]
  [InlineData(true)]
  [InlineData(false)]
  public void SharesTheRegisteredBlokRuntimePoolWithAddBlokDocumentsInEitherOrder(bool documentsFirst)
  {
    var services = new ServiceCollection();
    var sharedRuntime = new RecordingRuntime(JintBlokRuntime.FromEmbeddedResource(1, TimeSpan.FromSeconds(60), 256L << 20));
    services.AddSingleton<IBlokRuntime>(sharedRuntime);

    if (documentsFirst)
    {
      services.AddBlokDocuments(poolSize: 1, warmUp: false, allocationBudgetBytes: 256L << 20);
      services.AddBlokMcp(options =>
      {
        options.FilesDirectory = dir;
        options.AllowEveryCallerEveryDocument = true;
      });
    }
    else
    {
      services.AddBlokMcp(options =>
      {
        options.FilesDirectory = dir;
        options.AllowEveryCallerEveryDocument = true;
      });
      services.AddBlokDocuments(poolSize: 1, warmUp: false, allocationBudgetBytes: 256L << 20);
    }

    using var provider = services.BuildServiceProvider();
    var host = provider.GetRequiredService<BlokMcpHost>();

    Assert.Same(sharedRuntime, host.Bundle.Runtime);
  }

  [Fact]
  public async Task SharedRuntimeWithSmallConversionBudgetStillRunsLargeMcpBatch()
  {
    var services = new ServiceCollection();
    services.AddBlokDocuments(poolSize: 1, warmUp: false, allocationBudgetBytes: 256L << 20);
    services.AddBlokMcp(options =>
    {
      options.FilesDirectory = dir;
      options.AllowEveryCallerEveryDocument = true;
    });

    await using var provider = services.BuildServiceProvider();
    var registered = provider.GetRequiredService<IBlokRuntime>();
    var host = provider.GetRequiredService<BlokMcpHost>();
    Assert.Same(registered, host.Bundle.Runtime);

    // 300 inserts of 2000 chars churn ~760 MiB — past the 256 MiB conversion default,
    // within MCP's per-call AllocationBudgetBytes on the same shared engine pool.
    var core = provider.GetRequiredService<McpServerCore>();
    var caller = await core.CallerAsync("local", "test", null, CancellationToken.None);
    var open = await core.CallToolAsync("blok_open", new JsonObject { ["documentId"] = "doc", ["write"] = true }, caller, null, CancellationToken.None);
    var commands = new JsonArray([.. Enumerable.Range(0, 300).Select(_ => (JsonNode)new JsonObject
    {
      ["name"] = "block.insert",
      ["args"] = new JsonObject { ["type"] = "paragraph", ["data"] = new JsonObject { ["text"] = new string('a', 2000) } },
    })]);

    var result = await core.CallToolAsync(
        "blok_execute", new JsonObject { ["handle"] = open.Answer!["structuredContent"]!["handle"]!.DeepClone(), ["commands"] = commands }, caller, null, CancellationToken.None);

    Assert.False((bool?)result.Answer?["isError"]);
  }
}
