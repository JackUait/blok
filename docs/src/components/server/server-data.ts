// docs/src/components/server/server-data.ts

export type ServerPathId = 'own-storage' | 'dotnet' | 'own-server' | 'serverless';

export interface ServerCodeSample {
  /** Plain-language label above the block, e.g. "Start the service". */
  label: string;
  language: 'bash' | 'csharp' | 'go' | 'typescript';
  code: string;
  /** A package install command; reported as `copy_kind: "install"` on copy. */
  install?: true;
}

/** One thing that goes wrong, in the reader's words, with what to do about it. */
export interface ServerFailureMode {
  symptom: string;
  cause: string;
  fix: string;
}

export interface ServerPath {
  id: ServerPathId;
  title: string;
  /** One line naming the reader's situation, so they can stop at the right heading. */
  situation: string;
  description: string;
  /** False only for own-storage, which is why it comes first. */
  runsService: boolean;
  /** What the reader starts. Empty for own-storage — there is nothing to start. */
  whatToRun: ServerCodeSample[];
  /** The single route the reader adds to their own app. Empty for own-storage. */
  appRoute: ServerCodeSample[];
  editorConfig: ServerCodeSample;
  /**
   * Set only on own-storage: that path is fully documented on /docs/presets, and the
   * page links there rather than restating it. Locale-neutral — the page
   * prefixes it for the tree it is rendering in.
   */
  presetsPath?: string;
  failureModes: ServerFailureMode[];
}

/** One build of the MCP server: what it is, how to install it, how to embed it. */
export interface ServerMcpBuild {
  id: 'node' | 'csharp' | 'go' | 'rust';
  title: string;
  description: string;
  samples: ServerCodeSample[];
}

export interface ServerLimit {
  id: string;
  title: string;
  body: string;
  /** Code under the body, such as a reference adapter. */
  samples?: ServerCodeSample[];
}

/**
 * The coverage limit, stated on the first screen rather than discovered in
 * production. The design commits to this wording being unsoftened.
 */
export const serverCoverageNote: string =
  'Link previews work for roughly 70% of the sites people paste. X, Instagram, LinkedIn and many news sites serve no preview data to anything that is not a browser, and no service can read what a site does not send.\n\nWhen a preview cannot be read, the block falls back to a plain link showing the domain. It is never an error, and nothing about the paste breaks.';

/**
 * The deployment paths, in the order a reader should meet them. The path
 * that runs no service leads: an extra service to run is the single biggest
 * reason someone installs nothing at all.
 */
export const serverPaths: ServerPath[] = [
  {
    id: 'own-storage',
    title: 'You already have storage',
    situation: 'You use Supabase, S3, Cloudinary or similar, and you want uploads to go straight there.',
    description:
      'Run nothing. The browser uploads to the storage you already pay for, using a ready-made uploader from @bloklabs/presets. This is the cheapest path and the one most people should take.\n\nTwo things it cannot do: link previews and live collaboration.\n- A preview means reading another site\'s page, which a browser is not allowed to do.\n- Live collaboration means carrying edits between people\'s browsers, which needs something running that both of them can reach.\n\nIf you want either, keep this uploader and add the service for that feature. The two do not conflict.',
    runsService: false,
    whatToRun: [],
    appRoute: [],
    editorConfig: {
      label: 'Point the editor at your storage',
      language: 'typescript',
      code: `import { Blok } from '@bloklabs/core';
import { supabaseStorage } from '@bloklabs/presets';

new Blok({
  holder: 'editor',
  uploader: supabaseStorage(supabase, { bucket: 'blok' }),
  // Nothing here turns on live editing: it needs the service in the middle,
  // exactly like link previews do. The three paths below run it — take one
  // and keep this uploader as it is.
});`,
    },
    presetsPath: '/docs/presets',
    failureModes: [
      {
        symptom: 'A pasted link stays a plain link instead of becoming a preview card.',
        cause:
          'Nothing is reading the page behind that link. A browser cannot fetch another site and read its title and image. The site has to allow it, and almost none do.',
        fix: 'Run the service for previews only, or point the bookmark tool at a third-party preview service. If you do not want previews at all, this is already the finished state.',
      },
      {
        symptom: 'Pasting an image URL from another site saves that URL instead of copying the image to your storage.',
        cause:
          'Copying a remote file needs a fetch made by a server. Supabase and presigned uploads happen entirely in the browser, so there is nobody to make it.',
        fix: 'The Cloudinary preset does this on its own, and so does the service. With the others the original URL is stored as-is. It still renders, but it depends on the other site staying up.',
      },
      {
        symptom: 'Two people open the same document and neither sees the other\'s edits.',
        cause:
          'Nothing is carrying edits between their browsers. Live collaboration needs the service in the middle, for the same reason link previews do: the browser alone cannot do it.',
        fix: 'Run the service with --collab, pointed at the place your app saves documents. This uploader keeps working unchanged beside it.',
      },
    ],
  },
  {
    id: 'dotnet',
    title: 'Your app runs ASP.NET Core',
    situation: 'You want Blok routes inside the .NET app that already owns your users and deployment.',
    description:
      'Install the ASP.NET Core package and map the shared C# handlers in your existing process. There is no second host, port or container to operate. Your application authorization policy protects uploads and link previews.\n\nLive collaboration runs in the same process too. Allow WebSockets, tell Blok where your documents live, and add a check that decides who may open which document. The editor calls the route prefix you choose.\n\nSupport for database blocks and MySQL integration comes later.\n\nThe package also converts saved documents in-process, to Markdown, HTML or plain text, and back from Markdown. It runs Blok\'s own implementation rather than a C# port of it. A port silently loses every block it was never taught.',
    runsService: true,
    whatToRun: [
      {
        label: 'Install the ASP.NET Core package',
        language: 'bash',
        code: 'dotnet add package Blok.Server.AspNetCore',
        install: true,
      },
    ],
    appRoute: [
      {
        label: 'Register and map Blok in your app',
        language: 'csharp',
        code: `using Blok.Server.AspNetCore;

builder.Services.AddBlokServer(options =>
{
  options.StorageDirectory = "./blok-uploads";
  options.PublicUrl = "https://uploads.example.com/files";
  options.UnfurlDisabled = false;
  // Live collaboration. The service keeps a working copy of open documents
  // and loads and saves the record through your own document routes.
  options.CollabEnabled = true;
  options.DocEndpoint = "https://myapp.com/api/documents";
});

var app = builder.Build();

// Without this call the service cannot open the long-lived connection
// collaboration needs, and refuses it with a message saying so.
app.UseWebSockets();

app.MapBlokServer("/api/blok").RequireAuthorization();`,
      },
      {
        label: 'Decide who may open which document',
        language: 'csharp',
        code: `using System.Security.Claims;
using Blok.Server.AspNetCore;

// Asked when someone opens a document for live collaboration, after your
// RequireAuthorization policy has already run. Without it, any signed-in
// user may open any document.
public sealed class DocumentRules : IBlokAuthorization
{
  public ValueTask<bool> CanReadDocumentAsync(
      ClaimsPrincipal user, string documentId, CancellationToken cancellationToken = default)
    => ValueTask.FromResult(true /* your own check */);

  public ValueTask<bool> CanWriteDocumentAsync(
      ClaimsPrincipal user, string documentId, CancellationToken cancellationToken = default)
    => ValueTask.FromResult(true /* your own check */);
}

// Chain it onto the registration above:
builder.Services.AddBlokServer(options => { /* as above */ })
  .UseAuthorization<DocumentRules>();`,
      },
      {
        label: 'Convert documents — no storage, no route',
        language: 'csharp',
        code: `using Blok.Server.Documents;

// Registers the converter on its own. AddBlokServer includes it, but a service
// that only reads documents does not have to configure a bucket to get one.
// Its engine pool is built at startup, so no reader waits a second for it;
// pass warmUp: false in a test host that starts often and converts rarely.
builder.Services.AddBlokDocuments();

// Anywhere you already have the saved JSON — an MCP tool, an agent, an export.
public sealed class ArticleExport(IBlokDocumentConverter blok)
{
  public async Task<string> ToMarkdownAsync(string contentJson, CancellationToken ct)
  {
    var conversion = await blok.ToMarkdownAsync(contentJson, ct);

    foreach (var warning in conversion.Warnings)
    {
      // e.g. construct "callout", action "degraded", detail "callout is written as a [!CALLOUT] alert; its emoji is lost"
      logger.LogInformation("{Construct} {Action}: {Detail}", warning.Construct, warning.Action, warning.Detail);
    }

    return conversion.Markdown;
  }
}`,
      },
      {
        label: 'Translate a document without giving a model its JSON',
        language: 'csharp',
        code: `// A model handed a document's JSON breaks the structure — dropped ids,
// reordered blocks, invented fields. Hand it a flat list of strings instead.
var texts = await blok.ExtractTextsAsync(documentJson, cancellationToken: ct);
var translated = await TranslateAsync(texts, ct);
var document = await blok.InjectTextsAsync(documentJson, translated, cancellationToken: ct);

// The list is in document order, holds no URLs and no file names, and skips
// empty values. A count that does not match the document throws rather than
// misplacing a translation.

// The version a saved document carries is whatever wrote it, so ask for the
// one the editor stamps rather than inventing a number.
var version = await blok.GetVersionAsync(ct);

// The saved format as JSON Schema, for constraining a model's structured
// output or validating an import.
var schema = await blok.GetSchemaAsync(ct);`,
      },
      {
        label: 'Index a document, and handle a conversion that fails',
        language: 'csharp',
        code: `// The default text is what a reader sees on screen. A search index wants
// more: the alt text of an image, the artist of a track, the URL somebody
// pasted as a bare link. That is what includeHiddenText adds.
var text = await blok.ToPlainTextAsync(contentJson, includeHiddenText: true, cancellationToken: ct);

// Conversion runs Blok's own JavaScript, so it is bounded. Every failure
// arrives as one type carrying a reason — you never catch the engine's.
try
{
  var markdown = await blok.ToMarkdownAsync(contentJson, ct);
}
catch (BlokDocumentConversionException failure)
{
  var advice = failure.Reason switch
  {
    BlokConversionFailure.DocumentTooLarge => "Split the document and try again.",
    BlokConversionFailure.TimedOut => "Split the document and try again.",
    BlokConversionFailure.InvalidDocument => "This is not a saved Blok document.",
    _ => "Retry, then report it.",
  };

  logger.LogWarning("Conversion failed ({Reason}): {Advice}", failure.Reason, advice);
}

// A conversion is bounded by a timeout and by how much the interpreter may
// allocate for one call. The budget is allocation churn, not resident memory,
// and nothing is reserved — raise it for documents with large inline images.
builder.Services.AddBlokDocuments(allocationBudgetBytes: 1024L * 1024 * 1024);`,
      },
    ],
    editorConfig: {
      label: 'Point the editor at the mapped routes',
      language: 'typescript',
      code: `import { Blok } from '@bloklabs/core';

new Blok({
  holder: 'editor',
  // The prefix you mapped above. Fills in the uploader and the link-preview
  // endpoint; anything you set yourself wins.
  server: '/api/blok',
  // Live collaboration. Everyone who opens the same doc edits together, and
  // the name and color are what the other people see.
  collaboration: {
    doc: 'article-42',
    user: { name: 'Jack', color: '#f60' },
  },
});`,
    },
    failureModes: [
      {
        symptom: 'Upload routes return 404 while health and link previews work.',
        cause:
          'Storage is disabled, so the package does not map routes that could never complete.',
        fix: 'Set StorageDirectory, or configure the S3 options, when calling AddBlokServer.',
      },
      {
        symptom: 'The app rejects its Blok configuration before it maps routes or opens storage.',
        cause:
          'MaxUploadBytes cannot be larger than Array.MaxLength when storage and remote unfurl are both enabled. RateLimitPerMinute must be zero or greater.\n- PublicUrl must be HTTP(S) or root-relative.\n- S3BucketUrl must be absolute HTTP(S).\n- Neither may contain credentials, a query or a fragment.\n- S3Endpoint must be an origin without credentials, a path, a query or a fragment, and it must use HTTPS except for loopback HTTP.\n- ListenAddress rejects a DNS host, because the standalone Kestrel host would bind every network interface.',
        fix: 'Use a safe public URL, keep remote S3 endpoints on HTTPS, lower the buffered-upload limit when required, and bind an IP address, localhost or an explicit wildcard.',
      },
      {
        symptom: 'The log warns at startup that the collaboration routes are open to anyone who can reach the app.',
        cause:
          'Collaboration is on, the service is not using passes, and no document check is registered. So nothing decides who may open which document. The warning names the three routes it covers: the sync connection, its reset and its edit.',
        fix: 'Register the document check shown above, or switch the service to passes. The warning is written once, at registration, and it cannot see your policy. So a mapped group that already carries RequireAuthorization() gets the warning too. The sentence says as much itself.',
      },
      {
        symptom: 'Opening a document for live collaboration fails at once with a message about WebSockets.',
        cause:
          'The app never called UseWebSockets(), so the long-lived connection collaboration needs cannot be opened. The service refuses with a message that names the missing call. It does not let the editor time out.',
        fix: 'Add app.UseWebSockets(); before MapBlokServer, as in the sample above.',
      },
    ],
  },
  {
    id: 'own-server',
    title: 'You run your own backend',
    situation: 'You have a Django, Rails, Laravel, Node or Go app running on a machine you control.',
    description:
      'Run the service next to your app, listening only on 127.0.0.1. That address is reachable from your own machine and from nowhere else, so nothing on the internet can call it.\n\nYour app gets one new route that passes the request through. Your existing login check guards that route the same way it guards everything else. There is no second set of users, no second password, and no domain or certificate to arrange.\n\nLive collaboration flows through the same route. The one extra thing your proxy must do is let its long-lived connection through, shown below.',
    runsService: true,
    whatToRun: [
      {
        label: 'Start the service beside your app',
        language: 'bash',
        code: `docker run \\
  --network host \\
  --mount type=volume,source=blok-server-data,target=/data \\
  ghcr.io/jackuait/blok-server \\
  --listen 127.0.0.1:4000 \\
  --auth proxy \\
  --allow-origin https://myapp.com \\
  --storage-dir /data \\
  --public-url https://uploads.myapp.com/files`,
      },
    ],
    appRoute: [
      {
        label: 'Add one forwarding route to your app',
        language: 'typescript',
        code: `import { createProxyMiddleware } from 'http-proxy-middleware';

// Everything under /api/blok goes to the service. requireLogin is your own
// existing check — the service trusts whatever reaches it, so this line is
// what decides who may upload.
app.use(
  '/api/blok',
  requireLogin,
  createProxyMiddleware({
    target: 'http://127.0.0.1:4000',
    pathRewrite: { '^/api/blok': '' },
    // Live collaboration holds a connection open through this route.
    // Without ws: true uploads work and collaboration never connects.
    ws: true,
  }),
);`,
      },
    ],
    editorConfig: {
      label: 'Point the editor at your own route',
      language: 'typescript',
      code: `import { Blok } from '@bloklabs/core';

new Blok({
  holder: 'editor',
  // Fills in the uploader and the link-preview endpoint. Anything you set
  // yourself wins, so your own storage still works alongside it.
  server: '/api/blok',
  // Live collaboration. Everyone who opens the same doc edits together, and
  // the name and color are what the other people see.
  collaboration: {
    doc: 'article-42',
    user: { name: 'Jack', color: '#f60' },
  },
});`,
    },
    failureModes: [
      {
        symptom: 'The container prints "blok-server refused to start" and exits immediately.',
        cause:
          'It was told to listen on an address other than 127.0.0.1 while running in a mode that checks nothing. Refusing is deliberate: starting would have put an unauthenticated service on the internet.',
        fix: 'Keep --listen on 127.0.0.1. If you really need the service reachable from outside, that is the third path below, and it uses --auth ticket.',
      },
      {
        symptom: 'Uploads come back as 404 while link previews work.',
        cause: 'That deployment has no storage configured, so the upload routes are not registered at all.',
        fix: 'Give the service somewhere to put files with --storage-dir, or point it at an S3-compatible bucket.',
      },
      {
        symptom: 'Uploads succeed, but the images are broken for everyone except you.',
        cause:
          '--public-url is the address the browser loads stored files from. It defaults to the loopback address the service listens on. That address means "this machine" on every machine, so it works for you and nobody else.',
        fix: 'Set --public-url to a real address, and point that hostname at the service or at a web server holding the same directory. Use a different hostname than your app. The reason is in the section above.',
      },
      {
        symptom: 'Large uploads fail before they reach the service.',
        cause: 'Every uploaded file travels through your app on this path, so your app\'s own request-size limit applies first.',
        fix: 'Raise the body-size limit on the forwarding route, or take the storage-only path above, where files never touch your app.',
      },
      {
        symptom: 'One busy user makes everyone else hit "rate limit exceeded".',
        cause:
          'Every request arrives at the service from your app. From the service\'s point of view they all come from the same caller and share one allowance.',
        fix: 'Limit per user in your own app, on the forwarding route, where you already know who is signed in.',
      },
      {
        symptom: 'You point the editor straight at http://127.0.0.1:4000 during development and the browser blocks the request.',
        cause:
          'The service only answers a browser that arrives from an address it was told to expect, and by default it was told none.',
        fix: 'Go through your app\'s own route as shown above, or pass --allow-origin with your dev server\'s address.',
      },
    ],
  },
  {
    id: 'serverless',
    title: 'You are on Vercel or Netlify',
    situation: 'Your app is deployed to a host that runs your code on demand. Nothing runs beside it.',
    description:
      'There is no machine to sit the service next to, so it is deployed on its own (Fly, Railway, Render, a small VPS) under a hostname you own. It is now reachable from the internet, so it checks every request. The hosting platform or a reverse proxy must terminate TLS before forwarding plain HTTP to the service.\n\nYour app adds one route that hands the browser a short-lived pass naming the signed-in user. The service checks the pass by itself, with no call back to your app. It then lets the request through or refuses it.\n\nLive collaboration runs on the same deployment. The service keeps a working copy of the documents people are editing. It loads and saves the record through your app\'s own document routes.',
    runsService: true,
    whatToRun: [
      {
        label: 'Deploy the service under a hostname you own',
        language: 'bash',
        // The secret rides an environment variable, not a flag: a flag lands in
        // the machine's process list, where anyone with a shell can read it.
        code: `docker run \\
  -p 127.0.0.1:4000:4000 \\
  --mount type=volume,source=blok-server-data,target=/data \\
  -e BLOK_SECRET \\
  ghcr.io/jackuait/blok-server \\
  --listen 0.0.0.0:4000 \\
  --auth ticket \\
  --allow-origin https://myapp.com \\
  --storage-dir /data \\
  --public-url https://blok.myapp.com/files`,
      },
      {
        label: 'The same service, with live collaboration',
        language: 'bash',
        // The working copy gets its own volume: --collab-dir may not live
        // inside --storage-dir, because everything there is served publicly.
        // BLOK_DOC_ENDPOINT_AUTH rides an env var for the same reason the
        // secret does.
        code: `docker run \\
  -p 127.0.0.1:4000:4000 \\
  --mount type=volume,source=blok-server-data,target=/data \\
  --mount type=volume,source=blok-collab,target=/collab \\
  -e BLOK_SECRET \\
  -e BLOK_DOC_ENDPOINT_AUTH \\
  ghcr.io/jackuait/blok-server \\
  --listen 0.0.0.0:4000 \\
  --auth ticket \\
  --allow-origin https://myapp.com \\
  --storage-dir /data \\
  --public-url https://blok.myapp.com/files \\
  --collab \\
  --collab-dir /collab \\
  --doc-endpoint https://myapp.com/api/documents`,
      },
    ],
    appRoute: [
      {
        label: 'Add one route that hands out a pass',
        language: 'typescript',
        code: `// app/api/blok-ticket/route.ts
import { blokTicket } from '@bloklabs/server/ticket';

export async function GET(request: Request) {
  const session = await getSession();

  if (!session) {
    return new Response('Not signed in', { status: 401 });
  }

  // With live collaboration on, the editor asks for a pass naming the
  // document it is opening (?doc=…). This is where your own permission
  // check runs: refuse here and that person never gets in. A collaboration
  // pass is checked once, when the connection opens, so it gets a longer
  // life than the five-minute upload default.
  const doc = new URL(request.url).searchParams.get('doc');

  return Response.json({
    ticket: blokTicket(process.env.BLOK_SECRET, {
      user: session.userId,
      write: true,
      ...(doc === null ? {} : { doc, ttlSeconds: 30 * 60 }),
    }),
  });
}`,
      },
      {
        label: 'The same route, if your backend is not JavaScript',
        language: 'typescript',
        code: `// A pass is a standard HS256 JWT and nothing more. Every language has a
// one-line library for it; this is spelled out so you can see there is no
// magic in it, and so you can port it wherever your backend lives.
//
//   header   {"alg":"HS256","typ":"JWT"}   these two keys, in this order
//   claims   user   your own user id, stored but never interpreted
//            doc    for live collaboration, the one document this pass
//                   may open; upload and preview routes ignore it
//            write  false may read previews; uploads need true
//            exp    seconds since the epoch; keep the life short
//   secret   the same BLOK_SECRET the service runs with, 32 chars or more
//
// Both segments are base64url with the padding stripped, joined with a dot,
// and the signature is HMAC-SHA256 over that string, base64url again.
import { createHmac } from 'node:crypto';

const b64 = (value: string) => Buffer.from(value).toString('base64url');

const head = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
const body = b64(
  JSON.stringify({
    user: session.userId,
    write: true,
    exp: Math.floor(Date.now() / 1000) + 60 * 60,
  }),
);
const signature = createHmac('sha256', process.env.BLOK_SECRET ?? '')
  .update(\`\${head}.\${body}\`)
  .digest('base64url');

const ticket = \`\${head}.\${body}.\${signature}\`;`,
      },
    ],
    editorConfig: {
      label: 'Point the editor at the service, carrying the pass',
      language: 'typescript',
      code: `import { Blok } from '@bloklabs/core';

new Blok({
  holder: 'editor',
  server: 'https://blok.myapp.com',
  // The editor fetches a pass from this route, keeps it, and replaces it
  // shortly before it expires. Uploads and link previews share one; live
  // collaboration asks the same route for its own, naming the document.
  ticket: '/api/blok-ticket',
  // Live collaboration. Everyone who opens the same doc edits together, and
  // the name and color are what the other people see.
  collaboration: {
    doc: 'article-42',
    user: { name: 'Jack', color: '#f60' },
  },
});`,
    },
    failureModes: [
      {
        symptom: 'The service refuses to start and complains about the secret.',
        cause: 'The shared secret is shorter than 32 characters, or missing. A short one is almost always a password somebody typed.',
        fix: 'Generate a long random one with openssl rand -base64 48. Put it in the BLOK_SECRET environment variable on both sides. The service and the app that mints passes have to hold the same string.',
      },
      {
        symptom: 'The service refuses to start and asks for an origin.',
        cause:
          'Anyone can reach the service, and it has no list of who may call it. Someone can use it to fire requests at other sites from your address. It will not start that way.',
        fix: 'Pass --allow-origin with your app\'s address. List several by separating them with commas.',
      },
      {
        symptom: 'Every request comes back 403 "origin not allowed", including ones from your own scripts.',
        cause:
          'In this mode the service refuses anything that does not say which site it came from. Browsers omit that on same-origin requests. Non-browser callers omit it entirely.',
        fix: 'Send an Origin header that matches one of the --allow-origin values. Check for typos: the scheme and port are part of the match.',
      },
      {
        symptom: 'A signed pass can load link previews but cannot upload files.',
        cause: 'A pass with write: false may call only the unfurl route. Both upload routes require write: true.',
        fix: 'Mint upload passes with write: true. Use write: false when a caller should be limited to link previews.',
      },
      {
        symptom: 'Uploads worked, then started coming back 401 after the tab had been open a while.',
        cause: 'The pass expired. That is what makes it safe to hand to a browser.',
        fix: 'Mint a new one per request, as the uploader config above does. Give it a lifetime measured in minutes or hours, not days.',
      },
      {
        symptom: 'Uploads keep working but link previews start failing after an hour.',
        cause:
          'The bookmark tool takes a fixed set of headers when the editor is created. So it keeps sending the pass it was given at startup.',
        fix: 'Give the bookmark tool a longer-lived pass. You can also route link previews through a small endpoint in your own app that adds a fresh one.',
      },
      {
        symptom: 'Uploads work, but a live-collaboration session drops the moment it opens.',
        cause:
          'The pass was turned away at the collaboration door. A collaboration pass must name the document being opened in its doc claim. It must also still be alive when the editor connects. A pass without the claim, for a different document, or already expired is refused.',
        fix: 'Mint collaboration passes with doc set to the document being opened. Check first that the user may see it. Give each pass about 30 minutes of life.',
      },
      {
        symptom: 'A document opens read-only with a reconnecting notice and never becomes editable.',
        cause:
          'The service could not load the document from your routes. The --doc-endpoint address is wrong, the endpoint is down, or it refused the request. The service will not open an empty document and later save it over your record, so it refuses the session. The editor shows the last copy it has read-only while it retries.',
        fix: 'Check that --doc-endpoint points at your document routes. Check that BLOK_DOC_ENDPOINT_AUTH holds the header value they expect. Once the endpoint answers, the next retry connects and the document becomes editable.',
      },
    ],
  },
];

/**
 * What an operator should read before deploying, not after. Each of these is a
 * decision the service made on purpose, so the answer is never "we will fix it".
 * The link-preview coverage limit is not here because it leads the page.
 */
export const serverLimits: ServerLimit[] = [
  {
    id: 'no-documents',
    title: 'Documents stay yours, and the service keeps only a working copy',
    body: 'Saving and loading documents stays a small endpoint in your own app, the same place your permission check already lives. That endpoint remains the record. It is what lands in your backups, and it is what you clean when someone asks you to delete their data.\n\nLive collaboration adds one moving part. While people edit together, the service keeps a working copy of the open document, in storage you point it at. Every few seconds it writes what people type back to your endpoint.\n\nLosing that working copy costs at most the few seconds of changes not yet written back. The next open starts fresh from your endpoint.\n\nThose same few seconds are a lag in the other direction too. Your record trails what the people in the document are looking at. So an export, a report or another service reading your database sees the document as of the last write-back. It does not see the keystroke someone just typed.\n\nA write-back your endpoint refuses is retried with a growing delay rather than dropped. A document whose last write-back has not landed stays loaded until it does, even after everybody has left it. So a short outage at your endpoint costs time, not edits.\n\nThat cadence belongs to the working copy alone. Register an operation journal and the document keeps no working copy at all. The entry below on retry-safe outside edits says how.\n\nWith a journal, an edit becomes durable in the journal. The record at your endpoint is then refreshed from a published checkpoint. That refresh happens on eviction and on drain, not on a timer. The lag above is then no longer a few seconds, and the entry on the rollback boundary prices it.',
  },
  {
    id: 'collab-replaces-persistence',
    title: 'With live collaboration on, your app stops saving the document itself',
    body: 'You cannot combine the editor\'s own persistence option with collaboration. That option is the pair of load and save callbacks a single-player editor uses to talk to your endpoint.\n\nThe editor refuses the pair the moment it is created, and it says which one to drop. Otherwise the document would have two owners writing the same record from two places.\n\nNothing is lost in the trade. The service loads the document from your document endpoint and writes it back to the same route. So it is your endpoint either way, called from the service instead of from the browser.\n\nThe same goes for saving by hand. onChange and onSave keep firing while people edit together, including for the edits other people make. That is deliberate, so a form bound to the editor stays current.\n\nDo not write what they hand you back into your record. That is the service\'s job now, and a second writer only fights it.\n\nRead it the other way round too. The persistence option writes the whole document JSON on a debounce. When saves pile up, only the newest payload goes out.\n\nEvery save carries the whole document, so nothing anybody typed is lost: the newest payload carries it. What is never recorded anywhere is the document states in between. It is the compatibility route for a build with no service, not a record of what happened.\n\nWhere durable saving is the point, collaboration is the path. The entry on the save state below says what saved means there.',
  },
  {
    id: 'working-copy-privacy',
    title: 'The working copy must not be publicly readable',
    body: 'While people edit together, the working copy lives in the folder you name with --collab-dir. It can also live under the S3 prefix you set with --collab-s3-prefix. It holds document content, so it must not be publicly readable.\n\nUploaded files are meant to be served to anyone with the link. The working copy is meant for the service alone. That is also why the service refuses to put it inside the uploads directory: everything there is served.\n\nTwo things about the folder --collab-dir names.\n\n- A file the service cannot read is renamed beside itself with an .unreadable- suffix.\n  - The document is then loaded fresh from your endpoint, so one damaged file never wedges a document.\n- Temporary files left behind by a writer that died mid-write are deleted when the service starts.\n\nWherever the working copy lives, one written in a format this service does not read fails the open instead of being guessed at. The log names the format, and the file has to be removed before that document opens again.',
  },
  {
    id: 'collab-operation-journal',
    title: 'Retry-safe outside edits need an operation journal',
    body: 'Two promises about POST /sync/{doc}/edit hold only where the service has an operation journal.\n\n- Retrying the same Blok-Idempotency-Key returns the first result instead of applying the edit a second time.\n- Reusing that key for different work is refused with 409.\n\nThe working copy is not a journal. Neither the folder named by --collab-dir nor the prefix named by --collab-s3-prefix keeps the history of what it holds. There are two ways to get one.\n\n- On the standalone host, add --collab-journal, or set BLOK_COLLAB_JOURNAL=true.\n  - It keeps the built-in journal on local disk, beside the working copy under --collab-dir.\n  - It needs --collab. It is refused with --collab-s3-prefix, because a second instance sharing the bucket would not see a journal on this machine\'s disk.\n  - So it serves one instance. In-process, the same switch is options.CollabJournal.\n- For more than one instance, write your own store.\n  - Inside your own ASP.NET Core app, implement ICollabOperationStore over storage you already trust with transactions.\n  - Register it with AddBlokServer(...).UseCollabOperationStore<YourStore>().\n  - A store you register replaces the built-in one.\n\nEither way, the first open of each document adopts the working copy it had as the journal\'s starting point, then deletes it. Nothing the working copy held is lost.\n\nDocument purge needs one more interface. Your store must also implement ICollabOperationPurgeStore. Otherwise PurgeDocumentAsync throws NotSupportedException before it removes anything. The built-in journal already does.\n\nWith no journal the service is working-copy-only. An outside edit then behaves like any other request you can retry. It is applied, answered 204, and applied again if you send it twice.\n\nWith a journal, every accepted change is committed to your journal before anybody is told about it. So a change that reached a tab is a change that survived the process dying. And an edit the journal cannot commit is answered 503 with nothing relayed, instead of a 204 for a save that did not happen.\n\nWhat the service asks of a store you write is strict.\n\n- It needs one live writer per document.\n- It needs a read that sees every earlier commit.\n- It must be durable before the call returns.\n- The duplicate check and the sequence assignment happen in one step.\n- Any failure must be thrown rather than swallowed.\n\nThe server package\'s README states the whole list beside a working registration.',
  },
  {
    id: 'collab-rollback-boundary',
    title: 'Turning the operation journal off is not a rollback',
    body: 'Registering an operation store is close to one-way, per document. A journal-backed document keeps no working copy at all. The whole-JSON record your endpoint holds is refreshed by three things only: a published checkpoint, an eviction, and a drain. It is never refreshed once per edit window.\n\nRead that as a ceiling, not a promise. The check below is what tells you how fresh the record actually is.\n\nBetween those moments the journal is ahead of everything else, so the last edits the service acknowledged sit nowhere a build without your store can read. Unregister the store, or go back to a binary that never had it, and the document lands on whatever else it has.\n\n- A document that has been journal-backed from the start has no working copy.\n  - It is loaded fresh from your endpoint, and it comes back as the last record that endpoint accepted.\n  - Every operation acknowledged since then is still in your journal, and nothing serves it.\n- The first open under the journal adopts a document\'s working copy as its starting point, then deletes it.\n- A document that ran under --collab-dir or --collab-s3-prefix and has not been opened since you registered the store still holds the working copy it had that day.\n  - A working copy with anything in it wins the open, and your endpoint is never consulted.\n  - That document comes back as it was on the day you switched, with no error and nothing in the log to say so.\n\nBlok does not keep a second whole-document copy beside the journal to make the switch back instant. The journal is the record, and the JSON is a projection of it.\n\nRun this before you roll back.\n\n- Drain the service, which flushes every open room\'s record.\n  - The standalone host drains on a graceful stop.\n  - An in-process app calls ICollabRoomManager.DrainAsync.\n- Then check, per document, that the last write-back your endpoint accepted carries a Blok-Doc-Sequence equal to your journal head\'s durable-through on the same Blok-Doc-Lineage.\n  - Anything short of that is what the rollback drops.\n- For every document that comes up short, open it once on the new build.\n  - A read-only join is enough.\n  - Then run the drain and the check again.\n  - Loading a journal-backed room marks its record owed, and a document whose process crashed with one owed had no room for the drain to flush.\n- Only then start the old build, and keep clients held off while you do.\n\nA room hydrated from a working copy carries no document version yet. Its first write-back goes out with no Blok-Doc-Version, so your endpoint has nothing to answer 409 on. One character typed by one user before the reset lands writes the day-of-switch document over the record you just verified.\n\nFinish with one POST /sync/{doc}/reset for every document that had a working copy before you registered the store. That empties the copy, and the next open seeds from your endpoint. Let clients back in after the last reset has returned, not before.\n\nThe way forward is one-way too. Register the store again and the journal wins the open, so whatever was typed while the old build was serving is not in it.',
  },
  {
    id: 'collab-reset',
    title: 'Changing a document from outside: two calls, and when to use which',
    body: 'While a document is open for live collaboration, the working copy wins. A change written straight into your own records will be overwritten the next time the service writes the document back. So there are two ways in from the outside, and both take a write pass for that document.\n\nTo change a few blocks, call POST /sync/{doc}/edit with a list of what to insert, update or remove. That fits a status flipped by a workflow, or a field filled in by a job.\n\n- The change lands in the document.\n- It appears in everybody\'s tab within moments.\n- It gets written back to your records like any other edit.\n\nThe whole request is one step: if any part of it is refused, nothing is applied. Every edit also needs a `Blok-Idempotency-Key` header with 1 to 128 printable ASCII characters.\n\n- With an operation journal, retrying the same key with the same request returns the first result without applying it again.\n- Reusing that key for different work returns 409.\n- A 204 follows the durable commit.\n  - It includes `Blok-Doc-Lineage` and `Blok-Doc-Sequence` response headers.\n- If that commit cannot finish, the service returns 503 and does not relay the change.\n\nA working-copy-only service does not deduplicate the key, and it never answers 409 for reusing one. Retrying it there has ordinary retry behavior, and its 204 still starts the existing write-back retry path. Either way, your own records trail by the write-back delay.\n\nAn edit can also be guarded. Send `If-Match: "<lineage>:<sequence>"`, written exactly as those two response headers print them. The edit then applies only while the document is still at that head.\n\n- A different head returns 412 and applies nothing. The 412 carries the current `Blok-Doc-Lineage` and `Blok-Doc-Sequence`, so you can retry the same key with a fresh tag.\n- A key that is already committed still returns its first result, even when its tag is now stale.\n- A working-copy-only service has no head to check, so any `If-Match` returns 428 and applies nothing.\n- A list, `*`, a weak tag or any other shape returns 400.\n\nTo read before you edit, call GET /sync/{doc}/state. It returns the live document as JSON, edits made a moment ago included, and it needs only a read pass for that document. With an operation journal it also sends `Blok-Doc-Lineage`, `Blok-Doc-Sequence` and `ETag: "<lineage>:<sequence>"` for the exact head it reflects. Send that ETag back as `If-Match`, and the edit applies only if nothing changed in between.\n\nPlan for two refusals. Both return 422 and apply nothing.\n\n- Placing a block under a parent that has no children list.\n- An `after` the parent\'s children list does not hold.\n\nEach answer names the step and the block:\n\n- `collab: op 0: block "p1" has no children list, so nothing can be placed under it.`\n- `collab: op 0: block "b7" is not in the document order, so nothing can be placed after it.`\n\nInserts apply one after another against the document as it stands. So two inserts naming the same `after` land in reverse order. To append in order, chain them, each naming the one before it.\n\nTo replace a document wholesale, for a migration or a support fix, save your version to your own records first. Then call POST /sync/{doc}/reset.\n\n- The service throws its working copy away.\n- It loads the document fresh from your endpoint.\n- Then it tells every open tab to drop what it had and pick up the new version.\n\nNobody has to close anything either way. Editing a document nobody has open works too, because the service loads it for the occasion.\n\nOne more thing closes the gap between your save and the reset. Once your endpoint answers with a version, every write-back carries the last one it gave in a Blok-Doc-Version header. That header is your optimistic-concurrency handle.\n\nBump the version on your own save, and answer a stale PUT with 409. The service treats it as a failed write-back and retries. It stays refused until the reset loads your version. So a write already on the wire when you save cannot land over it.',
  },
  {
    id: 'collab-version-history',
    title: 'Version history comes from the journal, and your app builds the UI',
    body: 'With an operation journal, a document keeps its past. Your app can list its versions, read one, list the edits inside one, compare two, restore one and delete old history. Blok ships the data and the routes. Your app builds the history UI.\n\nA version is a point, the pair (lineage, sequence). A lineage is one unbroken run of the journal. A reset, a first seed or the format migration starts a new one. Sequence 0 is the state the lineage started from.\n\nStore points in your own records, never positions in the list. The newest version keeps growing while people edit, so positions shift.\n\nEight routes serve history. Each one checks the pass\'s doc claim, like the other collaboration routes.\n\n- GET /sync/{doc}/history lists every lineage still held, and the versions grouped by time. It needs read access.\n  - Times are Unix milliseconds. An unknown time is null.\n  - By default, a new group starts after 2 minutes without edits, or once a group spans 10 minutes.\n  - Add `group` with 1, 15 or 60 to use that many minutes for both limits. Any other `group` answers 400.\n  - Add `by=actor` to also start a new group where the actor changes. It works with `group` too. Any other `by` is ignored.\n  - The list has no cap, so with `by=actor` a busy document can list one version per record.\n- GET /sync/{doc}/history/{lineage}/{sequence} returns the document as it was at that point. It needs read access.\n  - The answer also carries `title` and `icon`: the page title and icon at that point, at the top level, as your document endpoint gets them. Each is left out when the point has none.\n  - It also carries `page` and `values`: any other page fields, and the values `history.track` keeps, as they were at that point. Only plain JSON keys are listed, and an empty map is left out.\n  - An unknown or malformed lineage, or a sequence past the head, answers 404. A sequence that is not a whole number of zero or more answers 400.\n- GET /sync/{doc}/history/{lineage}/{sequence}/changes lists the edits inside one version, one row per journal record. It needs read access.\n  - Pass `since` as the sequence of the next older version in your list. Rows cover the records after `since`, up to and including the sequence. Without `since`, they start after 0.\n  - Rows come oldest first, with `sequence`, `committedAt` and `actor`. Each touched block is `added`, `removed`, `changed` or `moved`, with its `before` and `after`.\n  - `page` lists the page fields that changed, such as `title` and `icon`. A tracked value shows up as `values.<key>`. A record with no visible edit still gets a row with empty `blocks`.\n  - One answer holds at most 200 rows and at most 4 MiB of rows. Past that, it holds the newest rows that fit, `truncated` is true and `olderEnd` names the oldest row: `{lineage, sequence, committedAt}`. To read older rows, ask again with `olderEnd.sequence` minus 1 in the path and the same `since`.\n  - A malformed `since`, or one above the sequence, answers 400.\n  - Add `detail=properties` to see inside database edits. A changed `database-row` block then carries `properties`, one `{id, before, after}` per property value that changed. A side is left out when the value is absent.\n  - With `detail=properties`, a changed `database` block carries `schema`, one `{id, name, action}` per property that was `created`, `updated` or `deleted`. It also carries `views`, one `{id, action}` per view. Each list is left out when empty, or when either side holds more than 500 entries.\n  - Values compare as blocks do. Rich text in the old HTML format compares as raw HTML. Any other `detail` answers 400.\n  - Add `block=<id>` to keep only the changes of that block. A row that did not touch it is left out, and so is `page`. An empty or repeated `block` is ignored.\n  - A narrowed answer can be cut with no rows left. Its `olderEnd` then names the oldest record it read, so keep paging from there.\n- GET /sync/{doc}/history/at reads which point the document was at, at a given `time`. It needs read access.\n  - `time` is an ISO 8601 time with an offset, such as `2026-10-07T12:00:00Z`. Send a plus sign as `%2B`, because a raw one in a query reads as a space. A time without an offset answers 400.\n  - It finds the newest point at or before the time. Sequence 0 counts as a point at the lineage\'s creation time. So a time just after a reset finds sequence 0 of the new lineage.\n  - It answers 302 to `{lineage}/{sequence}`, relative to the history route. With `Accept: application/json` it answers `{lineage, sequence, committedAt}` instead.\n  - A time before the oldest point answers 404 with `{"reason":"not_found"}`.\n- GET /sync/{doc}/history/changes lists the edits in a time range, across lineages. It needs read access.\n  - `from` and `to` are times in the same format, with `from` included and `to` not. Without `to` the range ends now, and without `from` it starts 24 hours before `to`.\n  - Rows come newest first, shaped like the rows above with `lineage` added. It takes `detail=properties` and `block` too.\n  - `before=<lineage>:<sequence>` keeps only the records older than that point.\n  - The caps are the same, and one answer reads at most 8 lineages. On a cut, `truncated` is true and `olderEnd` names the oldest row. Ask again with the same range and `before` set to that row.\n  - Do not page with `to`. Times are whole milliseconds, so rows in the same millisecond would be skipped.\n  - A bad time, `from` after `to`, a malformed `before`, or an empty or repeated `block` answers 400. A `before` lineage the journal does not hold answers 404.\n- POST /sync/{doc}/history/{lineage}/{sequence}/restore makes the live document match that point. It needs write access.\n  - It is a forward edit, not a rewind. It runs through the same path as an outside edit, so every open tab sees it.\n  - It also brings back the page title and icon, and the values `history.track` keeps. A key the point lacks is removed. All of it is one edit and counts toward the 413 limit.\n  - It needs a `Blok-Idempotency-Key` and takes an optional `If-Match`. It answers like the edit route: 204 with the new head, 400 for a bad key or tag, 412 for a stale tag, 413 for a change too large, 422 for a refused change. A stale tag answers 412 even when the point is gone.\n  - It can ask first. Turn on `CollabEnforceRestoreGuards` on the server options (Rust: `collab_enforce_restore_guards`). It is off by default, and then a restore never asks.\n  - With it on, a restore that changes who can see or fill out a database view (`share`), unlocks a locked database (`unlock`), or removes or reshapes one (`lockedReshape`) answers 409 and changes nothing.\n  - That 409 is JSON: `{"error": "confirmation_required", "guards": [...]}`. Each guard has `kind` and `blockId`, and a share guard also has `viewId`. It carries the header `X-Blok-Restore-Refusal: confirmation_required`.\n  - To confirm, name the kinds in `X-Blok-Restore-Confirm`, such as `share, unlock`, or in a JSON body `{"confirm": ["share"]}`. Every kind present must be named. The refusal does not use up the key, so retry with the same one.\n  - A confirm covers every guard of that kind, including one that appeared since you looked. So confirm together with the preview\'s `expectRevision` as `If-Match`: a document that moved in between then answers 412.\n  - Confirming is a step for anyone with write access, not an access check. Who may restore at all is still decided by your write check.\n  - The 409 for a reused key stays plain text, without that header. Tell the two apart by the header, never by the status alone.\n  - Add `databases=keep` to leave every database block as it is now, with its rows and their bodies. The default, `databases=restore`, restores them as before. Only one exact `keep` keeps them: any other value is a plain restore, as older servers ignored the param.\n  - With `keep`, a database deleted since the point stays deleted, and one made since stays.\n  - If the restore would remove the block a kept database sits in, it answers 409 with `{"error": "restore_refused", "guards": [...]}`, one `orphanedDatabase` guard per database, and the header `X-Blok-Restore-Refusal: restore_refused`. No confirm passes it. Restore without `keep`, or move the database first.\n  - Database comments are blocks too. Comments added after the point are removed, and older ones come back as they were, resolved state included.\n  - A `page` block added after the point is removed by default, and the sub-page\'s own document is then left with nothing pointing at it. Turn on `CollabRestoreTrashesPages` (Rust: `collab_restore_trashes_pages`) to keep the block and set `data.trashed` on it instead. The preview plans the same way.\n  - With it on, the block keeps its place. When the same restore removes the block\'s parent, the block goes to the end of the document.\n  - `trashed` holds `at` in Unix milliseconds, `by` (the user who restored, or null), and `formerParentId` and `formerIndex`, where the block sat. `formerParentId` is null at the top level. `formerParentId` can name a block the same restore removed, so a restore from Trash must check that the parent still exists.\n  - The editor does not hide a trashed block yet. A host that turns the option on must treat such a block as in Trash: hide it, or show it as trashed.\n  - `trashed` is block data that anyone with write access can set. Never treat its `by` or `at` as proof of who trashed the page, or as grounds to purge it, without your own checks.\n- POST /sync/{doc}/history/{lineage}/{sequence}/restore/preview previews the restore. It writes nothing and needs no key. It needs write access, like the restore.\n  - It answers 200 with `wouldUndo`, `guards`, `fits`, `frameBytes`, `limitBytes` and `expectRevision`. `wouldUndo` has `blocks` (each with `id`, `type` and `kind`) and the `page` keys, as /changes would list them.\n  - It reports the guards whether or not the server enforces them. `fits` is false when the real restore would answer 413.\n  - It takes `databases` too, and answers 400 for any value other than `keep` or `restore`. With `keep`, a database the restore would orphan is listed as an `orphanedDatabase` guard.\n  - Send `expectRevision` as the real restore\'s `If-Match`, in quotes. If anyone edited in between, the restore answers 412. The preview takes an `If-Match` too.\n  - A server older than this route answers it with 404 and restores nothing.\n  - Agents reach it with `history.previewRestore`: blok-mcp\'s live handles call this route, and the in-process agent asks the room the same way, with the same body.\n- DELETE /sync/{doc}/history/{lineage} deletes one old lineage. It needs write access.\n  - It answers 204, 404 for an unknown or malformed lineage, and 409 for the current one.\n\nHistory can also say who wrote each record. Register a record notes store: `UseCollabRecordNotes<T>()` in C#, `CollabRecordNotes` on the Go options, or `collab_record_notes` in Rust. `InMemoryCollabRecordNotes` keeps them in memory, until a restart.\n\n- With a store, each version carries `actorKinds`, one `{id, kind, onBehalfOf}` per actor that has a note. Each changes row carries `actors`, with its actor, or empty.\n  - `kind` is `agent` for a write by Blok\'s own agent executor. Its `onBehalfOf` names the person it acted for, and is left out when there is none.\n  - Any other actor is `person`. The text of an actor id never makes it an agent, because your app mints the ids. Your store may rewrite the kind as it writes a note.\n- Without a store, neither field is sent.\n- A note is written right after its record, but not in the same step. A crash in between loses that note, and the record then has no kind. The edit is never refused for it.\n- Blok never deletes notes. Delete them yourself when you purge a document or delete a lineage.\n\nThe server can also own block stamps. Turn on `CollabStampAuthority` on the server options (Rust: `collab_stamp_authority`). It is off by default, and then an edit keeps the stamps it sends.\n\n- With it on, POST /sync/{doc}/edit replaces the six stamps of an insert. `createdAt` and `lastEditedAt` become the server\'s time.\n- `createdBy` and `lastEditedBy` become the actor of the pass. The `With` stamps are left out, since a pass never says it is an agent.\n- An update also stamps its block with `lastEditedAt` and `lastEditedBy`. So an update that changes nothing is still journalled.\n- With no actor, an insert gets only the two times, and an update gets no stamp.\n- The request is checked against its key before the stamps change, so a retry still matches. A restore keeps the stamps it brings back.\n\nTo compare two versions, read both and pass them to diffOutputData from @bloklabs/core/view. It matches blocks by id. To build an activity feed, pass changes rows to foldUpdates from the same entry. It folds one person\'s nearby edits into one entry.\n\nHistory needs a journal that keeps it. The built-in journal does. A store you write must also implement ICollabOperationHistoryStore. Without one of those, every history route answers 501.\n\nHistory starts at this release. The built-in journal lists no lineage it finished before. Its oldest lineage is the one that was current when this release first touched the document.\n\nBlok never deletes history by itself. Deleting is your call. To trim, call POST /sync/{doc}/reset, then delete the old lineage. A lineage is kept whole or deleted whole.\n\nYour app can narrow history with three optional hooks on its authorization hook. Each one keeps today\'s behaviour until your app answers otherwise.\n\n- `CanReadHistoryAsync` decides who may read history. It is asked on the list, a version read, its changes, `history/at`, `history/changes`, a restore and its preview, after the read check said yes. No answers 403, and the default is yes.\n  - A restore asks it too, since a restore reads the version it writes. A delete is still decided by your write check.\n- `HistoryWindowAsync` sets how far back a caller may see. A point older than now minus the window is hidden, never deleted. The default is no window.\n  - Reading a hidden point, its changes, a restore to it and its preview answer 404 with `{"reason":"retention"}`. So does an `at` that lands on one, or a `before` that names one.\n  - The list and `history/changes` leave hidden points out. A changes read starts after the window edge.\n  - A point exactly at the edge is kept. A point below a hidden one in the same lineage is hidden too.\n  - A baseline with no created-at, as on a lineage from before history, is hidden by any window.\n  - The list builds its groups from visible records only, and gives a lineage whose baseline is hidden a null `createdAt`.\n  - The hook is asked on every request, so a smaller window applies at once.\n- `IsHistoryHeldAsync` protects a lineage from DELETE. A held lineage answers 409 with `{"reason":"held"}`. It is asked before any other check on the lineage, and the default holds nothing.\n  - Blok stores no bookmarks. If your app names versions, hold the lineages they sit in.\n  - A document purge does not ask this hook.\n\nIn Go these are the optional interfaces `HistoryReadAuthorizer`, `HistoryWindower` and `HistoryHolder`, found on your `Authorization`. If you wrap your `Authorization` in another type, implement them on the wrapper too: a hook Go cannot find is not asked, so history stays open. In Rust they are the trait methods `can_read_history`, `history_window` and `is_history_held`, each with a default body.\n\nThe read and window hooks also apply when the server\'s in-process agent runs `history.versions`, `history.read`, `history.changes`, `history.restore` or `history.previewRestore`. The agent has no request, so the hooks get a user named by the person it acts for (`OnBehalfOf`), or else by the agent\'s id. A hidden version reads to the agent as one that does not exist.\n\nBlok can also tell your app what changed, soon after it happens. Make your activity observer take change signals.\n\n- C#: override `OnChangesAsync` on `ICollabActivityObserver`.\n- Go: implement `collabstore.ChangeObserver` on the same observer.\n- Rust: return one from `changes()`.\n\nWithout that, the server keeps no windows and reads nothing. Signals also need a journal that keeps history.\n\n- A window starts at a document\'s first journalled write and lasts 60 seconds. Set `CollabChangeSignalWindow` on the server options to change it (Rust: `collab_change_signal_window_nanos`). Zero or less uses 60 seconds, and more than one day is refused.\n- The Go server keeps the documents of the last signals in memory, so the next signal replays only the new edits. Set `CollabReplayMemoryBytes` to change how much memory they may take in one process. The default is 64 MiB and zero keeps none.\n  - A document counts as 28 times the size of its journal, so 64 MiB fits a journal of about 2.4 MB. A larger one still gets its signals, but each one replays its whole journal.\n  - This memory comes on top of the open documents.\n- When the window ends, the observer gets one signal with `doc`, `lineage`, `fromSequence`, `toSequence`, `windowStart`, `windowEnd` and `truncated`.\n- A signal names what changed by id only, never content. Read GET /sync/{doc}/history/changes for the content.\n  - `blocks` holds `{id, kind}`, and `page` the changed page keys.\n  - `properties` holds one `{rowId, ids}` per database row whose values changed.\n  - `schema` holds one `{databaseId, id, action}` per database property that was `created`, `updated` or `deleted`. Property names are content, so they are left out.\n- A block added and removed in the same window is left out, with its properties. A window with nothing left sends no signal.\n- `authors` holds one `{id, kind}` per actor of the window, first seen first. `kind` comes from the record note, and is null without one.\n- A write on a new lineage, as after a reset or a restore, closes the open window early.\n- One signal reads at most 200 records. A busier window sends `truncated: true`, and `fromSequence` is then the oldest record it read.\n\nSignals can be lost, so treat them as a hint.\n\n- A server that stops inside a window loses that window.\n- A journal read or an observer call that fails, or runs past 30 seconds, is logged and dropped.\n- Past 1024 waiting signals and events, the oldest is dropped and logged.\n- A truncated signal leaves out the window\'s older records.\n- A slow observer only delays later signals. It never holds up a document.\n- To miss nothing, keep the newest point you have handled. Then read GET /sync/{doc}/history/changes from there and follow `olderEnd`.\n\nThe same observer can take typed audit events: `OnEventAsync` in C#, `collabstore.AuditObserver` in Go, or `audit()` in Rust. Blok stores none of them.\n\n- `content.edited` comes after a journalled write by a known actor, at most once per 55 seconds per document and actor. Presence heartbeats do not count toward that limit. Its `actor` is `{id, kind, onBehalfOf}`, from the record note.\n- `history.lineageDeleted` comes after DELETE removes a lineage. Its `actor` is the pass\'s user. Its `kind` is always `person`, because the text of an id is never trusted to make it an agent.\n- `document.purged` comes after a purge. It has no actor, because the purge call takes none.\n- A restore event and the page trash events are not sent yet.\n\nDelivery belongs to your app. The Go sample below posts each signal to a webhook. It is an example, not part of Blok.\n\n- It signs the delivery id, the time and the body together with HMAC-SHA256. A receiver checks the signature with `hmac.Equal` and rejects a time older than 5 minutes.\n- It tries 8 times, doubling the wait from 10 minutes, about 21 hours in all. It does not retry a 4xx answer, except 408 and 429.\n- It sends at most 8 at once, gives each request 30 seconds, and never logs the body.\n- Its retries live in memory, so a restart loses them.',
    samples: [
      {
        label: 'Post each change signal to a signed webhook (Go, an example)',
        language: 'go',
        code: `// signalHook posts each change signal to your webhook. Register it as
// blokserver.Options.CollabActivityObserver.
type signalHook struct {
	url    string
	secret []byte
	client *http.Client  // set Timeout: 30 * time.Second
	slots  chan struct{} // make(chan struct{}, 8): at most 8 sends at once
}

func (h *signalHook) Record(context.Context, string, string, time.Time, collabstore.ActivityKind) error {
	return nil
}

func (h *signalHook) OnChanges(_ context.Context, s collabstore.ChangeSignal) error {
	body, err := json.Marshal(map[string]any{
		"doc": s.DocID, "lineage": s.Lineage,
		"fromSequence": s.FromSequence, "toSequence": s.ToSequence,
		"windowStart": s.WindowStart.UnixMilli(), "windowEnd": s.WindowEnd.UnixMilli(),
		"blocks": s.Blocks, "page": s.Page, "properties": s.Properties,
		"schema": s.Schema, "authors": s.Authors, "truncated": s.Truncated,
	})
	if err != nil {
		return err
	}
	id := make([]byte, 16)
	if _, err := rand.Read(id); err != nil {
		return err
	}
	// Retries run on their own goroutine, so the next signal is not held up.
	// They live in memory: a restart loses them.
	go h.send(hex.EncodeToString(id), body)
	return nil
}

func (h *signalHook) send(delivery string, body []byte) {
	wait := 10 * time.Minute
	for try := 1; try <= 8; try++ {
		status, err := h.post(delivery, body)
		switch {
		case err == nil && status < 300:
			return
		case err == nil && status >= 400 && status < 500 && status != 408 && status != 429:
			log.Printf("change signal %s refused with %d", delivery, status)
			return
		}
		if try < 8 {
			time.Sleep(wait)
			wait *= 2
		}
	}
	log.Printf("change signal %s dropped after 8 tries", delivery)
}

func (h *signalHook) post(delivery string, body []byte) (int, error) {
	h.slots <- struct{}{}
	defer func() { <-h.slots }()
	sent := strconv.FormatInt(time.Now().Unix(), 10)
	// The receiver rebuilds this, compares with hmac.Equal, and rejects a
	// time older than 5 minutes.
	mac := hmac.New(sha256.New, h.secret)
	mac.Write([]byte(delivery + "." + sent + "."))
	mac.Write(body)
	request, err := http.NewRequest(http.MethodPost, h.url, bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-Blok-Delivery", delivery)
	request.Header.Set("X-Blok-Timestamp", sent)
	request.Header.Set("X-Blok-Signature", "sha256="+hex.EncodeToString(mac.Sum(nil)))
	response, err := h.client.Do(request)
	if err != nil {
		return 0, err
	}
	defer response.Body.Close()
	return response.StatusCode, nil
}`,
      },
    ],
  },
  {
    id: 'collab-access-lifecycle',
    title: 'Access, trash and permanent deletion belong to your app',
    body: 'Your host owns grants, trash, restore, retention and permanent deletion. Blok supplies recheck, purge and offline-scope operations, but no access-settings UI.\n\nFor revocation, this C# is host pseudocode. Inject `ICollabRoomManager` as `rooms` and `ICollabDocumentPurger` as `purger`. Commit the ACL before asking Blok to recheck live members.\n\n- `await host.CommitRevocationAsync(documentId, userId);`\n- `await rooms.RecheckAccessAsync(documentId);`\n\nA revoked tab closes with 4403 forbidden. Allowed peers remain connected and can keep writing. Make new admissions read the committed ACL too. Call RecheckAccessAsync on each server instance serving the document. Do not use reset for an ACL change.\n\nTrash keeps the document ID, body, working set and journal for your retention period. Restore changes only host state and access. Neither action calls purge.\n\nFor permanent deletion, this C# is host pseudocode. Commit a durable host tombstone before purging sidecar state.\n\n- `await host.CommitPermanentTombstoneAsync(documentId);`\n- `var result = await purger.PurgeDocumentAsync(documentId, token => host.CanPurgeAsync(operatorUser, documentId, token));`\n\nHost authorization and consumer GET/PUT must deny the tombstoned ID after the commit, even with a journal. DocumentOpenElsewhere means another instance holds the document, so retry after quiescing it. A partial failure keeps this process barred; keep the host tombstone and retry the purge. After your policy checks, remove the canonical page record and parent pointer separately. Never reuse an opaque page ID.\n\nWithout a journal, quiesce every sidecar instance and make consumer GET/PUT durably refuse the tombstoned ID. The in-process gate alone cannot protect another instance or a restart. A journal tombstone blocks re-seeding even if the consumer GET still holds stale content.\n\nFor logout or account switch, this TypeScript is host pseudocode. Import `inspectOfflineScope` and `forgetOfflineScope` from `@bloklabs/core`. `showDiscardWarning` and `closeEditorsAndSwitchScope` are functions in your app.\n\n- `const report = await inspectOfflineScope(oldScope);`\n- `showDiscardWarning(report);`\n- `await closeEditorsAndSwitchScope(oldScope);`\n- `await forgetOfflineScope(oldScope, { discardPending: true });`\n\nInspect the pending outbox, adoptable updates and quarantine before explicitly discarding the whole offline scope. Close or switch every active tab first, or it may recreate that scope. A blocked or failed delete is not success. An already-offline device cannot be remotely erased until it reconnects.\n\nDeleting sidecar data is not physical erasure from backups, replicas or S3 versions. Your host retention policy must handle those copies.',
  },
  {
    id: 'doc-endpoint-auth',
    title: 'Your document endpoint keeps its own login check',
    body: 'The service calls your document endpoint in two cases. It loads a document the first time someone opens it, and it writes changes back while people edit.\n\nIf that endpoint requires login, and it should, put the header value it already expects into the BLOK_DOC_ENDPOINT_AUTH environment variable, Bearer and all. The service sends it verbatim on every call. Your route, your auth scheme, nothing new to build.\n\nOne rule on the value: it must be a single line. A carriage return or newline in it stops the service from starting, and it says so. The usual cause is a trailing newline from `echo` or from a file. A header carrying one would be dropped from every call, with nothing to see anywhere.\n\nThe same value can be passed as --doc-endpoint-auth instead, but the service warns against that: a flag puts the credential in the machine\'s process list.',
  },
  {
    id: 'collab-new-documents',
    title: 'A brand-new document must answer with nothing, not 404',
    body: 'When the first person opens a document, the service asks your document endpoint for it. For a document you have never saved, answer 200 with null (or { "data": null }). That means "nothing yet", and the editor starts empty.\n\nA 404, a 5xx or an unreachable endpoint is treated as a failure, not as "new". The editor shows a reconnecting notice and nobody can start editing.\n\nSeeding an empty document over a record that merely failed to load would later overwrite it. It also means a mistyped --doc-endpoint path fails loudly at the first open, instead of quietly emptying your documents.',
  },
  {
    id: 'collab-rich-text-segments',
    title: 'Rich text reaches your endpoint as segments, not HTML',
    body: 'The service writes rich text fields to your document endpoint as segments. GET /sync/{doc}/state answers the same way. Before, `data.text` was an HTML string such as `a <b>b</b>`. Now it is a list such as `[{ "text": "a " }, { "text": "b", "marks": { "bold": true } }]`.\n\n- Your endpoint must accept segments when the service writes a document back.\n- It may keep serving HTML. The service still accepts HTML from your endpoint and from POST /sync/{doc}/edit, and writes segments back.\n- The built-in paragraph, header, quote, toggle and list `text` fields are always rich.\n\nYour own tools\' rich fields need listing. On the standalone host, pass --rich-text-fields as JSON, such as `{"callout":["title"]}`, or set BLOK_RICH_TEXT_FIELDS. In-process, the same list is options.RichTextFields. List exactly what each tool\'s richTextFields declares on the client.\n\nUpgrade the service and the editor together. A document stored by an older service is moved to the new format the first time it opens. An older editor refuses the new service, and a new editor refuses an older one.',
  },
  {
    id: 'file-origin',
    title: 'Serve uploaded files from a different hostname than your app',
    body: 'A file someone uploads is served by whatever hostname you put it on, and a browser trusts a page by its hostname. So if uploads are served from the same hostname as your app, an uploaded file can act as if it were one of your own pages. It can read the signed-in user\'s session and call your API as them.\n\nThe service sends Content-Disposition: attachment and X-Content-Type-Options: nosniff, so a browser downloads such a file instead of running it. But the only complete answer is to put uploads on a different hostname from your app, such as uploads.myapp.com or an S3 bucket\'s own address.',
  },
  {
    id: 'asset-cors',
    title: 'The hostname serving your uploads has to answer CORS',
    body: 'Five things in the editor read an uploaded file back after it is stored.\n\n- The audio player fetches the track to draw its waveform.\n- The image block fetches a GIF before turning it into a video, and an SVG to read its real size.\n- The file block fetches a document to show a preview.\n- The image download button fetches the picture so the browser saves it rather than opening it.\n\nOnce uploads are served from their own hostname, every one of those is a cross-origin request. The browser refuses it unless the response carries Access-Control-Allow-Origin for your app.\n\nEach of them is written to give up quietly rather than break the block. So you get no error.\n\n- The player has no waveform.\n- The GIF stays a still image.\n- The SVG is the wrong size.\n- The preview never appears.\n- The download opens the file instead of saving it.\n\nNothing in Blok reports why. Allow your app\'s origin on the bucket or hostname the files are served from. With local storage, --files-cors does this for every --allow-origin origin.',
  },
  {
    id: 's3-untested',
    title: 'The S3 support has not met a real bucket yet',
    body: 'Uploading to S3-compatible storage is built and covered by tests. But those tests check the request against our own reading of the specification. It has never been run against a real bucket, at AWS or anywhere else. Try it on a throwaway bucket before you rely on it.\n\nIf the storage refuses a request, the service passes the storage\'s own explanation through. The message you see is the one that endpoint sent.',
  },
  {
    id: 'cors-preflight',
    title: 'A browser calling the service directly needs --allow-origin',
    body: 'Every request that carries an Origin must match an address listed with --allow-origin, in every auth mode. In none and proxy modes, an originless request marked Sec-Fetch-Site: cross-site is also refused. A genuine server-to-server backend request that carries neither header still works.\n\nTicket mode always requires an allowed Origin. Preflight requests follow the same allowlist.',
  },
  {
    id: 'loopback-host',
    title: 'A loopback server answers only its own names',
    body: 'With --auth none or proxy, the standalone service refuses a request whose Host is not its own with 421 host not allowed. This stops DNS rebinding: a web page whose name now points at 127.0.0.1 sends its own name as Host.\n\n- Allowed: localhost, a 127.x.x.x address and [::1], with any port.\n- Also allowed: the host of each --allow-origin entry and of --public-url.\n\nIf a front proxy forwards your public Host, add that origin to --allow-origin, or make the proxy send a loopback Host. Ticket mode does not check Host. Behind a proxy that is the proxy\'s job.\n\nAn ASP.NET Core app turns the check on with UseLoopbackHostCheck(). Leave it off when the app serves the routes under its own public name.',
  },
  {
    id: 'upload-by-url-json',
    title: 'Remote uploads accept JSON requests only',
    body: 'POST /upload-by-url requires Content-Type: application/json. Parameters such as charset=utf-8 are allowed. Other media types, including application/problem+json, receive 415 before the service fetches the URL.',
  },
  {
    id: 'frame-check',
    title: 'GET /frame-check says whether a page lets your editor frame it',
    body: 'GET /frame-check?url=… is open whenever /unfurl is. It answers `{"verdict": …, "link": …, "oembed": {…}}`. The editor calls it before a generic embed when `server` is set and `linkPaste.checkEmbed` is not.\n\n- blocked means the final page\'s enforced `frame-ancestors` or `X-Frame-Options` refuses your editor. Report-only policies, `<meta>` tags and redirect hops do not count.\n- insecure means the final page is not https. blocked wins over it.\n- unknown means the request had no Origin, or the page could not be fetched or did not answer 2xx.\n\nYour editor is the request\'s Origin, used only when it is an allowed origin. `link` is the final URL after redirects. `oembed` holds only `title`, `provider_name`, an https `thumbnail_url`, and `width` and `height` capped at 4096.\n\nThe verdict is a hint for your interface, not a security check. The service cannot see the reader\'s cookies, the frames above your editor, or scripts that break out of frames.',
  },
  {
    id: 'file-bytes',
    title: 'GET /file-bytes hands the PDF preview a file\'s bytes',
    body: 'GET /file-bytes?url=… is off by default. Turn it on with --file-bytes. It is apart from --no-unfurl, because it relays whole files. It sits behind the same origin, pass and rate checks as /unfurl, and a pass with write: false may call it.\n\nIn-process, the options are FileBytesEnabled, FileBytesMaxBytes and FilesCors in C#. Go spells the last one FilesCORS, and Rust uses file_bytes_enabled, file_bytes_max_bytes and files_cors. The `server` shorthand points the file tool\'s `previewEndpoint` at this route.\n\nWhat the route does:\n\n- It serves PDFs only. It looks for `%PDF-` in the file\'s first 1024 bytes and answers 415 otherwise. That check can cost one more request against the rate limit.\n- One answer holds at most 1 MiB. Ask for a Range, as the editor does. A larger answer gets 413.\n- A file larger than --file-bytes-max-bytes gets 413. The default is 100 MiB.\n- A file this service stored on local disk is read from disk. Anything else is fetched with the same guards as /upload-by-url.\n\nOther answers:\n\n- 404: the route is off, or a stored file is missing.\n- 416: the Range starts past the end of a stored file.\n- 429: the rate limit is used up.\n- 502: the file could not be fetched, or its host did not answer 2xx.\n\n--files-cors lets a page on another origin read the files this service stores on local disk. It answers CORS for each --allow-origin origin, and it is off by default. With it on, the editor can read a stored PDF directly.\n\nA 200 or 206 answer is `application/pdf`, with `nosniff` and `Content-Security-Policy: sandbox`, so a browser never runs it as a page.',
  },
  {
    id: 'outbound-redirects',
    title: 'Remote fetches follow five redirects at most, and never from https to http',
    body: 'When the service fetches a URL for you, it follows at most 5 redirects. A redirect from https to http is refused. So is a response head over 64 KiB, and so is a URL whose raw text holds a control character (C0, DEL or C1), whether you send it or a redirect points to it.\n\nWhen a rate limit is on, each redirect hop counts as one more request for the caller. A long chain can then end in `{"success":0}` from /unfurl or 400 from /upload-by-url, and later requests reach 429 sooner. Raise --rate-limit if real traffic hits it.\n\nThe service runs at most four page fetches for /unfurl and /frame-check, and four downloads for /upload-by-url, at once. So slow downloads never hold up link checks. When a rate limit is on, one caller may run at most two of each at once. A third waits for one of that caller\'s own slots, within its own time limit, and other callers are not held up.',
  },
  {
    id: 'proxy-rate-limit',
    title: 'Behind your own app, the rate limit is one allowance for everybody',
    body: 'The service limits how often a caller may make it fetch a URL.\n\n- When --rate-limit is omitted, ticket mode allows 60 requests a minute per caller.\n- Otherwise the limit is 0, which turns it off.\n- Any explicit value must be zero or greater.\n\nThe service tells callers apart by the address the request came from. When your app forwards every request, every request arrives from the same address. So the whole deployment shares one allowance, and one busy user can use it up.\n\nLimiting per user belongs in your own app, on the forwarding route, where you already know who is signed in. This does not apply on the third path, where the pass names the user and each user is counted separately.',
  },
  {
    id: 'ticket-not-scoped',
    title: 'A pass names a user, and a collaboration pass also names its document',
    body: 'A pass always says who is holding it and whether they may write. For uploads and link previews that is all the service reads.\n\nThose routes do not confine the holder to one document. So a pass handed to someone who opened a single page works for every upload and every preview that page can make, for as long as the pass lives.\n\nLive collaboration is stricter.\n\n- A collaboration pass also names the document it may open, and the service checks that name at the door.\n  - A pass that names no document, or a different one, is turned away.\n- It has to name its user as well, because the connection cap and the per-minute allowance both key on that name.\n  - A collaboration pass with an empty user is refused, not pooled with every other anonymous one.\n\nKeep the life short either way. Hand a pass out only from a route that has already checked who is signed in. Keep the per-document check for uploads in your own app, where you know which document is open.',
  },
  {
    id: 'collab-pass-lifetime',
    title: 'Give a collaboration pass about 30 minutes',
    body: 'An upload pass is checked on every request, so a few minutes of life is right for it. A collaboration pass is checked once, when the connection opens, and the connection then outlives it. So the pass has to be alive at the moments the editor connects and reconnects.\n\nAround 30 minutes is the balance.\n\n- It is short enough that a leaked pass ages out quickly.\n- It is long enough that a laptop waking up or a network blip does not fail because the pass died in between.\n\nTaking someone\'s access away works the same way. It applies the next time they reconnect, not mid-connection.',
  },
  {
    id: 'collab-connection-cap',
    title: 'Eight live connections per person per document',
    body: 'In ticket mode, where the browser carries a pass, one person may hold up to eight open collaboration connections to one document. Every tab counts as one. The ninth is refused with "too many connections" (HTTP 429) until one of them closes.\n\nA collaboration pass has to name a user. A pass that names none is turned away at the door with "pass names no user" (close code 4401).\n\nBehind a proxy every such pass would share one cap and one rate window with all the others. When the service runs inside your own ASP.NET app and your login check has named the user, that user is what is counted.\n\nBehind your own app or proxy, in the none and proxy modes of the standalone service, there is no cap at all. Nothing there names the person. Every connection arrives from the one proxy address, and a shared cap would throttle everyone together.\n\nIf you need a limit there, put it in the proxy, where you already know who is signed in.',
  },
  {
    id: 'collab-connection-ceiling',
    title: '1,024 live connections per process, everybody together',
    body: 'The cap above counts one person. This ceiling counts everybody together, in every auth mode.\n\nWith --collab on, the standalone service holds at most 1,024 open collaboration connections per process. So a flood of connections that are opened and then only held open cannot use up every connection the process can hold. The service keeps that count itself.\n\nPast the ceiling a new connection is refused with "too many connections on this server" (HTTP 503), until one of the open ones closes. The refusal comes before the document is loaded, so nothing is fetched from your endpoint for a connection that will not run.\n\nInside your own ASP.NET app there is no ceiling unless you set CollabMaxConnections, where 0 means none. Give it the same number as Kestrel\'s MaxConcurrentUpgradedConnections. Kestrel stays the backstop underneath, and it refuses later and less usefully: it lets the document load first and then answers 500.',
  },
  {
    id: 'collab-scale-out',
    title: 'To scale out, split the documents across processes',
    body: 'While a document is open, exactly one service process holds its working copy in memory. Every connection to that document must reach that same process.\n\nTwo processes opening the same document would each keep a copy of their own. They would take turns overwriting each other\'s work in storage. So more processes only help if each document belongs to one of them.\n\nThe split is simple, because the document id is right in the connection address. Route by the document id, so every request whose path starts with /sync/{doc} lands on the same process. Anything deterministic works, from "ids starting with a through m go to the first process" to a hash of the id.\n\n- The reset call lives under the same path, so it automatically reaches the process that owns the document.\n- Each process then carries its own share of the documents, with its own connection ceiling.\n- All of them may share one storage folder or bucket and one document endpoint, because no two of them ever open the same document.\n- Uploads and link previews hold nothing in memory, so those requests may go to any process.\n\nThere is no built-in coordination behind this. The processes do not know about each other, and nothing in the service stops a routing mistake from opening one document twice. The routing rule is the guarantee, and it is yours to keep.',
  },
  {
    id: 'collab-what-is-not-limited',
    title: 'What the service does not limit for you',
    body: 'The service puts no cap on how many documents one person may have open. It puts no cap on how large a document may grow. It puts no cap on how often an unknown document id makes the service ask your document endpoint for a seed.\n\nThose are your records and your rules. If you need such limits, put them in your own backend, where the permission check already lives.\n\nWhat the service does bound is one connection, in five ways.\n\n- A single message is at most 1 MiB. A bigger one closes the connection.\n- A browser can stop taking messages, for example a frozen tab or a dead network.\n  - It is closed once the messages waiting for it pass 8 MiB.\n  - It catches up when it reconnects.\n  - Inside your own ASP.NET app, CollabMaxMessageBytes moves both numbers together.\n- A connection that floods the service is closed with "inbound rate exceeded" (code 1008), and the editor reconnects.\n  - Flooding means more than about 50 messages a second once a burst of 100 is used up.\n  - It also means more than 60 requests a minute to resend the whole document or to ask everyone present to re-announce themselves.\n  - And it means one message split into an absurd number of pieces. The allowance is sixteen pieces plus one more for every 64 bytes the message carries. So a flood of empty fragments ends at the seventeenth.\n- Presence is counted in bytes as well: about 128 KiB a second per connection after a burst of about 512 KiB.\n  - Flooding it earns that same close.\n  - Inside your own ASP.NET app the knobs are CollabInboundFramesPerSecond, CollabInboundBurstFrames, CollabInboundResyncsPerMinute and CollabInboundAwarenessBytesPerSecond.\n  - A value of 0 turns any of the rates off.\n- Opening a connection spends the same per-minute --rate-limit budget as every other route.\n\nBeyond those five, an open connection is not limited. The service tells the editor the message-size limit when it connects. So the editor refuses to send something too big instead of being disconnected for it.\n\nOne rule is about shape rather than size. The sync wire is binary, so a text message closes the connection with "binary frames only" (code 1003). Blok\'s editor never sends one, so that close means something else is talking to the route.',
  },
  {
    id: 'collab-what-is-not-checked',
    title: 'What the service does not check for you',
    body: 'The service checks the shape of what a write pass sends, not its meaning. Three things pass through as a result, and they are worth knowing.\n\n- A lone surrogate becomes U+FFFD on the wire. That is half of a UTF-16 pair, which typing never produces but a script can. Every replica then reads the replacement character, including that browser\'s own copy after a reload.\n- An update can integrate nothing because the changes it depends on never arrive. It is not refused. It is relayed and persisted like any other.\n  - From outside, a duplicate delivery and a legitimately out-of-order change look the same. So a writer who keeps sending them grows the working copy until the document is evicted from memory, and nothing else bounds it.\n- Anything arriving through the document, another browser or an edit request, can place a block under a container whose childTools denies it. The editor places it where the document says, and logs a warning naming the child and the container. It does not demote it, because demoting would write back and loop against the peer.\n\nThe one thing that does not pass through is a block the reader cannot make sense of. A block whose id or type is not text is left out of the saved document. So is a block whose data is not a set of fields. Each one gets a warning naming it.\n\nA value nested more than 256 levels deep is saved as null. The editor and the service do exactly the same thing here. So what a browser saves and what the service writes back to your records agree block for block.',
  },
  {
    id: 'collab-connection-states',
    title: 'Read-only until the first sync, editable through a dropped connection',
    body: 'A document opens read-only and stays that way until the first sync arrives. The editor never starts from a copy of its own. Two browsers each starting from their own copy and then syncing would duplicate every block.\n\nOnce that first sync lands the document becomes editable. This holds as long as the pass grants write and your app has not put the editor in read-only itself.\n\nAfter that the behaviour is deliberately asymmetric. If the connection drops, the document stays editable. What gets typed piles up in that tab. It is shipped the moment that tab reconnects. So a tunnel or a sleeping laptop does not freeze the page under someone\'s hands.\n\nThe editor reports each step on the collaboration:status event. The steps are connecting, connected, offline while it keeps retrying, and error. error means it has stopped for good and will not reconnect by itself.\n\nBlok tries again by itself, with a growing pause. For a Try again button, call editor.collaboration.connect(). It starts the next try at once and keeps the longer wait for the document. A try that is already running is left alone. Do not call it on every offline step, because the pause protects a busy service.\n\nThe event carries the list of people present, so you can render your own indicator in the shape your product already uses. Blok does not paint one for you.\n\nNone of those four says the work is saved. They describe the socket, not the queue behind it. The next entry is the one that says what has been taken.',
  },
  {
    id: 'collab-save-state',
    title: 'Connected is not saved: the editor reports the two separately',
    body: 'Connecting, connected and offline describe the socket. None of them says the work has been taken. The same collaboration:status event carries a second block that does say it: save.\n\nIts state is one of five.\n\n- saved means nothing is waiting.\n- pending means edits are queued in this tab and not acknowledged yet.\n  - A connected session reports pending too, because a socket that is up is not a save.\n- blocked means the local queue broke and nothing more may be sent, with the reason local-storage-failed.\n  - Editing stops for the rest of the session.\n- quarantined means edits were taken out of the queue and will never be sent, and quarantinedOperations counts them.\n  - With the offline option on they stay in this browser\'s copy.\n  - Without it only that count survives.\n- unavailable means no durable save can be reported at all.\n  - That is what a service without an operation journal answers, with the reason legacy-protocol once it has said so.\n\nBeside the state, pendingOperations and pendingBytes size the queue. serverSequence is where the journal put the last acknowledged edit. It is a decimal string, because the ceiling does not fit a JavaScript number.\n\n- Draw connected with pending as saving, and saved as saved.\n- Draw quarantined as an error somebody has to be told about.\n- Draw unavailable as no save indicator at all, rather than a green one.\n\nThe event carries this whether or not the connection changed. A save state that moves on its own publishes one. An identical payload publishes nothing. One replay lands shortly after the editor is ready, so a listener attached late still learns where it stands.\n\nOne caution about the counts: a local queue that cannot be read at all reports zero rows. So zero under blocked means unknown, not nothing waiting.\n\nThe boundary is exact. An edit counts as saved once the service has committed it to your operation journal. That append has to return before anybody else is shown the edit.\n\n- A socket send is not it.\n- A peer seeing the change is not it.\n- Neither is the whole-JSON write-back to your endpoint, which happens later and can fail on its own.\n\nThis is also why one person on their own should use it. A single-user editor pointed at the service gets the same queue, the same journal and the same receipt as ten people do. Here too, save is what an indicator should read.\n\nWithout an operation journal none of it is reachable. No flag registers one, so a stock service negotiates the legacy protocol and reports unavailable for the life of every session.',
  },
  {
    id: 'collab-offline-reload',
    title: 'A reload while it says offline loses what was typed offline',
    body: 'By default those offline edits live in that tab and nowhere else until it reconnects. Reload the tab, close it or lose the browser before that happens, and they are gone. The tab was holding the only copy, and nothing had reached the working copy or your records yet.\n\nTurning on the editor\'s offline option changes that. It keeps a copy of the document in that browser. A reload then picks the work back up and sends it on the next connection.\n\nThe option is off unless you ask for it. It writes document content into the visitor\'s browser storage. That is a decision about your data rather than about the editor.\n\nTwo things to know about the copy.\n\n- Nothing is kept until the first successful sync. So an editor that never reached the service still cannot start from a copy of its own.\n- The copy is thrown away whenever the service says its history no longer matches, after a reset for instance. That way a stale copy can never be mistaken for the live document.\n\nTurning the option on requires one more thing: an offlineScope, a stable id for whoever is signed in. Browser storage belongs to the browser rather than to a person. That id is what keeps each person\'s copy to themselves.\n\nThe editor refuses to start with the offline option on and no offlineScope. So there is no unpartitioned copy left to get wrong.\n\nMake that id opaque and stable: the same string every time that person signs in, on every device. Anything that rotates, such as a ticket or a session id, mints a fresh partition on every refresh. It strands every copy behind it, offline edits included.\n\nThe copy is also not a backup. Blok never asks the browser to keep it, so a browser short of space may drop it without telling anyone. Clearing site data does the same on purpose.\n\nIf you do not turn the offline option on, the guidance stays the plain one. While the editor says it is offline, leave the tab alone and let it reconnect.',
  },
  {
    id: 'collab-merge-granularity',
    title: 'Two people in one field: the last write wins',
    body: 'Edits to different blocks merge cleanly, and so do edits to different fields of the same block. One person retitling a heading while another ticks a checklist item never collide, and neither loses anything.\n\nInside one field it is coarser. Two people typing in the same paragraph at the same moment do not get their letters woven together. Whichever change lands last is the one everybody keeps, and the other is dropped.\n\nNotion behaves the same way, and so does every editor that syncs whole fields rather than characters. Character-by-character merging is a later phase. In practice two people rarely type in one sentence at once, and presence is there so they can see when they are about to.',
  },
  {
    id: 'collab-presence-identity',
    title: 'Who is here, and where they are',
    body: 'Blok draws presence itself.\n\n- You get small avatars for the people in the document.\n- You get a colored cursor where each of them is typing.\n- You get a small face with their initials parked in the margin beside the block they are in.\n\nThe cursor pulses once they stop moving. Hover the face for the full name. The cursor itself carries no name tag, so a document with four people in it never becomes a wall of them.\n\nBoth read the display identity you pass in the editor\'s collaboration option. That identity is a name, plus an optional color used for that person\'s avatar, face and cursor.\n\nLeave it out and the person still shows up as a space silhouette, such as a comet, a rocket or a satellite. The silhouette comes with a matching name in the reader\'s own language. So nobody is a blank disc, and no two people in a document wear the same one.\n\nThis is display only. It is independent of the separate user option that stamps who last edited a block.\n\nOne answers "whose cursor is that", the other answers "who gets the credit for this edit". Set either, both or neither.\n\nWhen somebody else selects text within a single block, that run is tinted in their color too. The tint is a translucent wash laid over the text, not behind it. It never intercepts a click, so you can still put your own cursor anywhere inside it. A selection that spans several blocks is not drawn at all, cursor included.',
  },
  {
    id: 'collab-presence-unverified',
    title: 'Presence is not verified',
    body: 'The small avatars and cursors that show who is in the document are relayed exactly as each browser sends them. The service never reads what they say, like every collaboration server built on the same sync protocol.\n\nIt does check their shape. A presence message the receiving browsers cannot read ends their session, so every one is walked and each person\'s state has to be valid JSON.\n\n- A state that is not valid is dropped and written to the log.\n- The third bad one from a single connection closes it with "malformed awareness" (code 1008), and the editor reconnects as it always does.\n\nWhat is never checked is what presence claims. Any participant, including one holding a read-only pass, can announce any name and any position. Document content is what the pass protects: who may open a document and who may change it is checked at the door.\n\nPresence is a courtesy signal for the people in the room, not an identity check. Never build permissions or an audit trail on it.',
  },
  {
    id: 'collab-presence-room-size',
    title: 'Presence covers up to 256 people in one document',
    body: 'A document relays presence for up to 256 people at once. Presence means the avatars, and the cursor showing where each person is typing.\n\nPast that the presence updates are dropped instead of passed on, and the service writes a line to its log saying so. That is a drop and nothing more: a crowded room costs nobody their connection, unlike a presence message the service cannot parse at all.\n\nEditing is untouched. Everyone keeps typing, and every change still merges and reaches your records as usual. So if a document ever gets that crowded, what breaks is people seeing each other, not people working.\n\nThis is a presence-only degradation, not a limit on how many may edit one document. There is no setting for the number. It is fixed inside the service.',
  },
  {
    id: 'collab-doc-id-shape',
    title: 'A document id is one path segment',
    body: 'The document id travels in the connection address (/sync/{doc}) and inside the pass, and the two must match character for character. The core rule follows from that: the id has to be one path segment.\n\nLetters, digits, dashes, underscores and dots are safe. A slash, even an encoded one, is refused at the door with a clear message, "document ids must be a single path segment". It does not fail later as a pass that mysteriously names another document.\n\nUse your own opaque ids. If your records are addressed by paths, map each path to a token on your side and hand the editor the token.',
  },
  {
    id: 'tls-termination',
    title: 'Terminate TLS before internet traffic reaches the service',
    body: 'The standalone host speaks plain HTTP. It does not terminate TLS or manage certificates. An internet-facing deployment must sit behind a reverse proxy or hosting platform that accepts HTTPS and forwards HTTP over a private or loopback connection. Never send a ticket over plain internet traffic.',
  },
];

export const serverMcpIntro: string =
  'Blok\'s MCP server lets an outside agent read and edit Blok documents through any MCP client. It comes in four builds: Node, C#, Go and Rust.\n\nAll four serve the same six tools and take the same flags and environment variables. One shared test suite checks every build against the Node one. The Node README lists the flags.\n\nFour options let your own app take over more of the work:\n\n- Embedding serves Blok\'s `blok_*` tools and prompts on an MCP server you build, next to your own tools. Use `createBlok` in Node, `WithBlok` in C#, `blokmcp.Embed` in Go and `BlokTools` in Rust.\n- A document source of your own loads and saves stored documents through your code, instead of `files` or `endpoint`.\n- `--create-page <url>` lets your app make each new sub-page document. It needs `--page-titles page-map` and a stored `--source`.\n- `--handle-store memory|files:<dir>` sets where stored handles live. With one shared store, any process can serve any call for a stored handle. `files:<dir>` shares them on one machine.\n\nEvery build refuses JSON nested more than 48 levels of objects and arrays: in a call\'s arguments, in a document it opens, and in a document a call would save.';

export const serverMcpDifferences: string =
  'Where the C#, Go and Rust builds differ from Node, on purpose:\n\n- `--authorize` takes only an http(s) webhook URL. A module path is JavaScript, so they refuse it at startup.\n- Uploads work only through the library API, as in Node. There is no flag for them.\n- Each call runs in an embedded JavaScript engine, with a 60 second limit. Node has no such limit.\n- Each engine also has a memory budget per call: 2 GiB of allocations in C#, about 1 GiB of heap growth in Go, 256 MiB held in Rust.\n- The C# library checks the `Host` header only when you list `AllowedHosts`. Without it, use ASP.NET Core\'s own host filtering. Node answers 403 to a `Host` that is not loopback, unless `--public`.\n- In the Rust library, naming `hosts` in `Embedded::http` also serves callers from other machines, even without OAuth. In Node a caller from another machine needs `--public`, and `--public` needs OAuth.\n- The libraries can also open live handles on the rooms of their own app, in the same process, with no socket and no ticket: `LiveRooms` in C#, `Options.Rooms` in Go and `rooms` in Rust. They join a remote sync service too, as Node does with `--sync-url` (`SyncUrl` in C#).\n\nEach library\'s options are listed in its README, next to its code in `packages/server`.';

/**
 * The MCP server's builds. Node leads: it is the one the others are tested
 * against. Signatures come from the code: `AddBlokMcp`/`MapBlokMcp` in
 * Blok.Server.Mcp, `blokmcp.New`/`Handler` in the Go module.
 */
export const serverMcpBuilds: ServerMcpBuild[] = [
  {
    id: 'node',
    title: 'Node: @bloklabs/mcp',
    description: 'The npm package. It needs Node 20.19 or newer.',
    samples: [
      {
        label: 'Run it against a folder of JSON documents',
        language: 'bash',
        code: 'npx @bloklabs/mcp --source files:./docs',
      },
    ],
  },
  {
    id: 'csharp',
    title: 'C#: Blok.Mcp and Blok.Server.Mcp',
    description:
      'Two NuGet packages, for .NET 10 and 11. `Blok.Mcp` is a .NET tool that runs `blok-mcp` on its own. `Blok.Server.Mcp` puts the same server inside your ASP.NET Core app.\n\nIn the app:\n\n- `AddBlokMcp` takes the document source and the access check.\n- Without `Authorize`, a registered `IBlokAuthorization` decides. With neither, `MapBlokMcp` throws at startup, unless you set `AllowEveryCallerEveryDocument` or serve only live rooms through `TicketUrl` with no document source.\n- `MapBlokMcp` serves stateless streamable HTTP. Its path defaults to `/mcp`.',
    samples: [
      {
        label: 'Install the tool and run it',
        language: 'bash',
        code: 'dotnet tool install -g Blok.Mcp\nblok-mcp --source files:./docs',
        install: true,
      },
      {
        label: 'Or run it once without installing',
        language: 'bash',
        code: 'dnx Blok.Mcp --yes -- --source files:./docs',
      },
      {
        label: 'Add the library to your app',
        language: 'bash',
        code: 'dotnet add package Blok.Server.Mcp',
        install: true,
      },
      {
        label: 'Register and map it',
        language: 'csharp',
        code: `using Blok.Server.Mcp;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddBlokMcp(options =>
{
  options.FilesDirectory = "./docs";
  // Your own check: may this principal open this document?
  options.Authorize = (request, cancellationToken) =>
    ValueTask.FromResult(MayOpen(request.Principal, request.DocumentId, request.Write));
});

var app = builder.Build();

app.MapBlokMcp("/mcp");
app.Run();`,
      },
    ],
  },
  {
    id: 'go',
    title: 'Go: blok-mcp and the blokmcp package',
    description:
      'The `blok-mcp` command and the `blokmcp` package are part of the Go module. Each release also carries `blok-mcp-go_<os>_<arch>` archives, if you would rather not build it.\n\nIn your app:\n\n- `blokmcp.New` takes `blokmcp.Options`, whose fields match the flags.\n- `Authorize` decides every open and every handle call.\n- `Handler()` serves `/mcp`, so mount it at the root. It needs `Transport.Kind` set to `"http"`.',
    samples: [
      {
        label: 'Install the command and run it',
        language: 'bash',
        code: 'go install github.com/JackUait/blok/packages/server/go/v3/cmd/blok-mcp@latest\nblok-mcp --source files:./docs',
        install: true,
      },
      {
        label: 'Serve it from your app',
        language: 'go',
        code: `server, err := blokmcp.New(blokmcp.Options{
	Transport: blokmcp.Transport{Kind: "http", Listen: "127.0.0.1:3001"},
	Auth:      blokmcp.Auth{Kind: "none"},
	Source:    &blokmcp.Source{Kind: "files", Dir: "./docs"},
	// Your own check: may this principal open this document?
	Authorize: func(ctx context.Context, principal, documentID string, write bool) (bool, error) {
		return mayOpen(principal, documentID, write), nil
	},
})
if err != nil {
	log.Fatal(err)
}
defer server.Close()

handler, err := server.Handler()
if err != nil {
	log.Fatal(err)
}
log.Fatal(http.ListenAndServe("127.0.0.1:3001", handler))`,
      },
    ],
  },
  {
    id: 'rust',
    title: 'Rust: blok-mcp on crates.io',
    description:
      'The `blok-mcp` crate on crates.io holds the command and the library. It needs Rust 1.99 or later. The `blok-*` crates it pulls in are its own parts, not a stable API.',
    samples: [
      {
        label: 'Install the command',
        language: 'bash',
        code: 'cargo install blok-mcp\nblok-mcp --source files:./docs',
        install: true,
      },
      {
        label: 'Add it to your app, then start it with blok_mcp::Embedded',
        language: 'bash',
        code: 'cargo add blok-mcp',
        install: true,
      },
    ],
  },
];
