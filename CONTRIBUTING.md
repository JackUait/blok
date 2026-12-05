<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./static/blok-logo-dark.svg">
    <img width="150" alt="Blok" src="./static/blok-logo-light.svg">
  </picture>
</p>

<p align="center"><b>Thanks for helping with Blok.</b></p>

<!-- art:doors:start (drawn by scripts/generate-readme-art.mjs) -->
<p>
<a href="https://github.com/JackUait/blok/issues"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/door-bug-dark.svg"><img width="33.65%" alt="Report a bug: Open an issue" src="./static/readme/door-bug-light.svg"></picture></a><a href="https://github.com/JackUait/blok/discussions"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/door-ask-dark.svg"><img width="33.65%" alt="Ask or suggest: Start a discussion" src="./static/readme/door-ask-light.svg"></picture></a><a href="./SECURITY.md"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/door-security-dark.svg"><img width="32.69%" alt="Report a security problem: See SECURITY.md" src="./static/readme/door-security-light.svg"></picture></a>
</p>
<!-- art:doors:end -->

## Change the code

<p><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/cstep-1-dark.svg"><img width="240" height="24" alt="1. Ask first for anything big" src="./static/readme/cstep-1-light.svg"></picture></p>

Open a [discussion](https://github.com/JackUait/blok/discussions) or an [issue](https://github.com/JackUait/blok/issues), so we agree on the direction before you write code. Small fixes can skip this.

<p><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/cstep-2-dark.svg"><img width="100" height="24" alt="2. Set up" src="./static/readme/cstep-2-light.svg"></picture></p>

Fork the repo, then:

```bash
git clone https://github.com/YOUR-USERNAME/blok.git
cd blok
yarn install
yarn serve          # starts the playground
```

You need Node 20.19 or newer and Yarn 4.

<p><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/cstep-3-dark.svg"><img width="180" height="24" alt="3. Make the change" src="./static/readme/cstep-3-light.svg"></picture></p>

Branch from `main`. Keep one topic per branch. Follow the patterns already in the code.

```bash
git checkout -b fix/merged-cells-paste
```

Update the docs if usage or configuration changes.

<p><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/cstep-4-dark.svg"><img width="230" height="24" alt="4. Add tests and run them" src="./static/readme/cstep-4-light.svg"></picture></p>

If you change behavior or add a feature, add tests that cover it.

```bash
yarn test path/to/your.test.ts    # one file
yarn test                          # all unit tests
yarn lint                          # ESLint and TypeScript
```

<p><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/cstep-5-dark.svg"><img width="110" height="24" alt="5. Commit" src="./static/readme/cstep-5-light.svg"></picture></p>

Messages follow [Conventional Commits](https://www.conventionalcommits.org). A hook rejects anything else.

```
fix(table): keep merged cells on paste
```

Types: `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`. The first line is 100 characters at most.

<p><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/cstep-6-dark.svg"><img width="200" height="24" alt="6. Open a pull request" src="./static/readme/cstep-6-light.svg"></picture></p>

Say why, what you changed, and any trade-offs. Link the issue or discussion.

## Conduct

Be constructive. Assume good intent. Respect other people's time.

---

<!-- art:foot:start (drawn by scripts/generate-readme-art.mjs) -->
<p>
<a href="https://blokeditor.com"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/foot-blok-dark.svg"><img width="39.18%" alt="Blok" src="./static/readme/foot-blok-light.svg"></picture></a><a href="https://blokeditor.com"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/foot-docs-dark.svg"><img width="9.25%" alt="Docs" src="./static/readme/foot-docs-light.svg"></picture></a><a href="https://t.me/that_ai_guy"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/foot-telegram-dark.svg"><img width="19.71%" alt="Telegram channel" src="./static/readme/foot-telegram-light.svg"></picture></a><a href="./CONTRIBUTING.md"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/foot-contributing-dark.svg"><img width="15.38%" alt="Contributing" src="./static/readme/foot-contributing-light.svg"></picture></a><a href="./LICENSE"><picture><source media="(prefers-color-scheme: dark)" srcset="./static/readme/foot-license-dark.svg"><img width="16.46%" alt="Apache-2.0" src="./static/readme/foot-license-light.svg"></picture></a>
</p>
<!-- art:foot:end -->
