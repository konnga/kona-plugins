# Kona Extensions

[简体中文](README.zh-CN.md) | **English**

[![Validate contributions](https://github.com/konnga/kona-plugins/actions/workflows/check.yml/badge.svg)](https://github.com/konnga/kona-plugins/actions/workflows/check.yml)

Contribute plugins, Skills, MCP server configs, themes, A2UI cards and Bot templates to Kona. Every extension is versioned on its own, and the repository builds a unified catalog from the source files.

> The [contribution guide](CONTRIBUTING.md), the [spec](SPEC.md) and the per-extension READMEs are currently written in Chinese.

## How it works

1. Extensions live as source files under `extensions/<publisher>/<slug>/`; official content lives under `extensions/kona/`.
2. `npm run build` writes `registry.json` and `examples.json` to `dist/`. The former lists only the contributions under `extensions/`; the latter is for development preview.
3. Kona Cloud's publishing flow reads the reviewed contributions, and the desktop app installs, configures or creates local instances by type. Passing validation and merge is still followed by a market release; being in the catalog does not mean an extension is live.

Validation and index generation need no plugin dependencies, no plugin entry to be loaded and no MCP server to be reached.

## Choose what to contribute

| Goal | Type | Example | Boundaries |
| --- | --- | --- | --- |
| Let several Agents share one set of tools, or react to platform events | [Plugin](examples/demo/word-count/) | Word count | Runs Node.js code; requires manual review |
| Teach an Agent a repeatable workflow | [Skill](examples/demo/review-diff/SKILL.md) | Review a diff | Imported from the catalog; the user picks the target Agent |
| Let users configure an existing MCP server | [MCP](examples/demo/docs/mcp.json) | Docs lookup | Declares an HTTPS URL only; the sample domain does not resolve |
| Restyle the workbench colors | [Theme](examples/demo/harbor/theme.json) | Harbor | Try across the whole window, apply, and restore the previous colors |
| Present structured results | [A2UI](examples/demo/build-report/a2ui.json) | Build summary | Filled in by hand, saved as a project file, rendered with host components |
| Create a Bot with a fixed responsibility | [Bot template](examples/demo/code-review/bot-template.json) | Code review assistant | The user picks the project, Agent and model locally; the Bot is maintained independently after creation |

See [SPEC.md](SPEC.md) for the fields, versioning and index conventions of each type.

## Official content

Production content under `extensions/kona/` is maintained in this repository, separately from the `examples/`:

| Name | ID | Type | Summary |
| --- | --- | --- | --- |
| [GitHub](extensions/kona/github/) | `kona.github` | Plugin | Issues, pull requests, check status and commit queries |
| [Feishu](extensions/kona/feishu/) | `kona.feishu` | Plugin | Docs, group messages and session notifications |
| [Figma](extensions/kona/figma/) | `kona.figma` | Plugin | Design links, nodes and exports |
| [Sentry](extensions/kona/sentry/) | `kona.sentry` | Plugin | Error alerts and read-only triage |
| [Webhook](extensions/kona/relay/) | `kona.relay` | Plugin | Enqueues WeCom and generic webhook events |
| [Vercel](extensions/kona/vercel/) | `kona.vercel` | Plugin | Branch previews and deployment status |
| [SkillBuddy](extensions/kona/skillbuddy/) | `kona.skillbuddy` | Plugin | Manage local Skills, MCP servers, skill packs and AI instructions |
| [Paper Ink](extensions/kona/paper-ink/) | `kona.paper-ink` | Theme | Warm paper background and calm ink tones, with bronze-gold accents and a full code palette |
| [Developer Assistant](extensions/kona/developer/) | `kona.developer` | Bot template | Implements requirements, investigates issues and maintains code in the current project, delivering verified changes |
| [Microsoft Learn Docs](extensions/kona/microsoft-learn/) | `kona.microsoft-learn` | MCP | Microsoft's official documentation search config, curated by Kona; the service is run by Microsoft |
| [Project Handover Card](extensions/kona/project-handover/) | `kona.project-handover` | A2UI | Records goals, completed work, next steps and blockers; saved as a read-only card file in the project |

- Maintainers register official content item by item, with ID and type, in [official-extensions.json](official-extensions.json); the Cloud publishing side keeps a separate reviewed allowlist. Regular scaffolding still refuses reserved namespaces such as `kona`.
- Official content development does not include Skills; contributing, discovering and importing community Skills is still supported. The handover card is filled in by hand and saved as a local file.

## First contribution

Requires Node.js 22+. Run from the repository root, replacing `alice` and `review-api` with your GitHub user or organization name and the extension name:

~~~sh
npm ci --ignore-scripts
npm run new -- skill alice/review-api
# Edit extensions/alice/review-api/SKILL.md
npm run check
~~~

The command accepts plugin, skill, mcp, theme, a2ui and bot-template. Templates are only a starting point; replace the sample content before submitting. One PR may contain several independent extensions for the same scenario; a Skill that only makes sense alongside a plugin can live inside the plugin's directory.

| Command | What it does |
| --- | --- |
| `npm run check` | Validates the examples and the contributions under `extensions/` |
| `npm run build` | Validates and writes `dist/registry.json` and `dist/examples.json` |
| `npm test` | Runs the tests under `tests/` |

Generated files are not committed. Run `npm test` again when changing rules, templates or tooling. See [CONTRIBUTING.md](CONTRIBUTING.md) for the full flow and the review checklist for each type.

## Repository layout

~~~text
examples/demo/           The six examples; also the source of the scaffolding templates
extensions/<owner>/      Community contributions, at <GitHub user or organization>/<slug>
extensions/kona/         Official content
packages/providers/      Sources of the GitHub, Feishu, Figma, Sentry, Webhook and Vercel plugins
packages/skillbuddy/     SkillBuddy UI sources
schemas/                 Manifest schema snapshots
scripts/                 Validation, catalog, build and scaffolding scripts
tests/                   Tests
official-extensions.json Allowlist of official content
~~~

## Developing official packages

Building and checking requires a Kona SDK checkout with its dependencies installed, by default at `../kona-plugin-system`; override it with `--sdk <path>` or the `KONA_SDK_ROOT` environment variable. The built runtime packages do not depend on that checkout.

### SkillBuddy

The UI sources live in `packages/skillbuddy` and the published directory is `extensions/kona/skillbuddy`, both under AGPL-3.0-only.

~~~sh
npm run check:skillbuddy -- --sdk ../kona-plugin-system
npm run build:skillbuddy -- --sdk ../kona-plugin-system
# Sync the desktop first-install snapshot
npm run build:skillbuddy -- --sdk ../kona-plugin-system --sync-to ../kona-plugin-system
~~~

UI API v1 shares the host's Vue, Buddy UI and UI utilities. Only the individually reviewed `kona.skillbuddy` may provide a desktop UI; regular plugins are not granted this permission. After changing the sources, rebuild the published files, maintain SemVer and pass the catalog validation; merging does not automatically publish to Cloud.

### Platform plugins

The sources of the six platform plugins live in `packages/providers`; each manifest and distributable lives in `extensions/kona/<name>`, all under AGPL-3.0-only. Shared source is reused only at build time, and every published `index.mjs` contains all the code it needs without relying on desktop build chunks, the checkout or `npm install`.

~~~sh
npm run build:providers -- --sdk ../kona-plugin-system
npm run check:providers -- --sdk ../kona-plugin-system
npm test
npm run build
# Update the desktop offline first-install snapshot, keeping every other package's release receipt
npm run build:providers -- --sdk ../kona-plugin-system --sync-to ../kona-plugin-system
~~~

Each package maintains the version and `engines.kona` in its own manifest. After changing the sources, rebuild the corresponding distributable, review every file and permission in the directory, and let Cloud pin the commit for release. Updates keep local configuration and enabled state; credentials are stored by the host under the stable plugin ID. The workflow Skill bundled with GitHub ships with the plugin's version and is not published as a separate official Skill. Acceptance against real platform accounts and APIs requires the corresponding authorization; offline protocol tests do not mean a real account has been verified.

## License

The repository is [MIT](LICENSE). The sources under `packages/` and the seven official plugin directories (including their distributables) are AGPL-3.0-only; see the `LICENSE` in each directory. Keep the original license and attribution when redistributing content.
