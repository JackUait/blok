<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./static/blok-logo-dark.svg">
    <img width="150" alt="Blok" src="./static/blok-logo-light.svg">
  </picture>
</p>

<p align="center"><b>Found a security problem? Report it privately.</b></p>

<!-- art:report:start (drawn by scripts/generate-readme-art.mjs) -->
<p align="center">
<a href="https://github.com/JackUait/blok/security/advisories/new"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/report-dark.svg"><img width="352" height="46" alt="Report a vulnerability privately" src="./static/readme/report-light.svg"></picture></a>
</p>
<!-- art:report:end -->

## Reporting a vulnerability

Report it privately, through GitHub: [open a private report on `JackUait/blok`](https://github.com/JackUait/blok/security/advisories/new). On the repository, that is *Security → Advisories → Report a vulnerability*.

Please do **not** open a public issue, a discussion, or a pull request for a security problem. A public report is readable by everyone the moment you press send, including people running the affected code.

Helpful things to include, as far as you have them:

- what an attacker can do, in one sentence
- the smallest steps that reproduce it
- the version or commit you tested
- for the service: the `--auth` mode and whether it was reachable from the internet

If you have a fix in mind, say so in the report. Do not open a pull request for it: a pull request is public and describes the hole before it is patched.

## What happens next

<!-- art:facts:start (drawn by scripts/generate-readme-art.mjs) -->
<p>
<picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/fact-ack-dark.svg"><img width="50.48%" alt="Within 5 business days: You get an acknowledgment" src="./static/readme/fact-ack-light.svg"></picture><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/fact-fix-dark.svg"><img width="49.51%" alt="Within 90 days of that: A fix is released, or a public advisory is published" src="./static/readme/fact-fix-light.svg"></picture>
</p>
<!-- art:facts:end -->

You get an acknowledgment within **5 business days**. A fix is released, or a public advisory is published, within **90 days** of that acknowledgment.

If a fix is going to take longer than 90 days, the advisory is published anyway, with whatever mitigation is available at the time. Silence past the window is not an outcome we will use.

We will keep you updated as it moves, credit you in the advisory unless you would rather we did not, and let you know before anything is published.

We ask the same in return: please give us the 90 days before you publish, and do not test against anyone else's live deployment.

## Supported versions

Blok ships as one family. The editor, the framework adapters, the presets and the server all carry the same version number and are released together.

**Only the current version receives fixes.** There are no long-term support branches and no backports to older lines. If you are behind, upgrading to the current version is the fix.

The current version is on the [releases page](https://github.com/JackUait/blok/releases).

## Turning link previews off immediately

Nearly every server-side risk in this project lives in one feature: link previews. To build a preview card, `blok-server` fetches the URL a user pasted. That is the one place where something a user typed causes the server to make a request of its own.

So there is a switch for it, and it does not wait for a release:

```bash
blok-server --no-unfurl
```

Restart with that flag and the preview route is not merely refused. It is not registered at all, so nothing on the fetching path can be reached. Uploads keep working. Nothing in your own app changes, and you do not redeploy it. Pasted links keep working too: with no preview available, the block renders as a plain link showing the domain, which is the same thing it does for the many sites that serve no preview data.

This is the first thing to do on hearing about a preview-related problem, and the thing you can undo by removing the flag once a fixed version is out.

## What is in scope

- `@bloklabs/core` and the framework adapters
- `@bloklabs/presets`
- `blok-server` (`packages/server/`) and its container image
- the documentation site, `blokeditor.com`

Out of scope: findings that need an attacker to already control the machine or the browser profile, reports produced by a scanner with no working reproduction, and anything about a third-party service Blok merely talks to (report those to that service).

---

<!-- art:foot:start (drawn by scripts/generate-readme-art.mjs) -->
<p>
<a href="https://blokeditor.com"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/foot-blok-dark.svg"><img width="39.18%" alt="Blok" src="./static/readme/foot-blok-light.svg"></picture></a><a href="https://blokeditor.com"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/foot-docs-dark.svg"><img width="9.25%" alt="Docs" src="./static/readme/foot-docs-light.svg"></picture></a><a href="https://t.me/that_ai_guy"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/foot-telegram-dark.svg"><img width="19.71%" alt="Telegram channel" src="./static/readme/foot-telegram-light.svg"></picture></a><a href="./CONTRIBUTING.md"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/foot-contributing-dark.svg"><img width="15.38%" alt="Contributing" src="./static/readme/foot-contributing-light.svg"></picture></a><a href="./LICENSE"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/foot-license-dark.svg"><img width="16.46%" alt="Apache-2.0" src="./static/readme/foot-license-light.svg"></picture></a>
</p>
<!-- art:foot:end -->
