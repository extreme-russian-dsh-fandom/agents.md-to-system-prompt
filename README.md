# AGENTS.md in the system prompt

A DeepSeek Harness (DSH) bundle that puts the workspace `AGENTS.md` instruction chain into the system prompt of every model request. It also registers a companion skill, `agents-md-system-prompt`, that explains tuning and verification.

Tested on DSH `0.2.2-rc.5` with a `web` profile composed from `@deepseek-ai/dsh-base` and `@deepseek-ai/dsh-web-app`.

## What it does

- On `agent/created`, the plugin registers a scoped system-prompt section on that agent's context.
- DSH assembles the system prompt before every proposed model step. The section's text function runs on each assembly, so the AGENTS.md chain is fresh for every request, including later steps of the same turn.
- The chain loads in broad-to-specific order:
  1. user-global files: `$DSH_HOME/AGENTS.md`, then `$DSH_AGENTS_HOME/AGENTS.md` (`~/.agents` by default);
  2. project files: from the nearest ancestor holding a project-root marker (`.git` by default) down to the session working directory, loading `AGENTS.md` then `CLAUDE.md` in each directory.
- Identical trimmed content is loaded once. A byte budget drops broader files first and truncates the most specific file last; a notice names omitted or truncated paths.

The plugin has no npm dependencies and no build step. It imports only `node:fs`, `node:os`, `node:path`, and `node:url`.

## Requirements on a clean harness

- A working DSH installation with at least one profile. Any profile built on `@deepseek-ai/dsh-base` mounts `@deepseek-ai/dsh-system-prompt`; that covers the shipped Web and Desktop setups.
- Network access to GitHub for the repository install below. For a private repository, use a local checkout instead of a URL; see [Install from a local checkout](#install-from-a-local-checkout).
- Write access to the profile. The installation flow below performs every profile change itself.

The repository must contain the bundle files at the branch or ref you install. A commit that carries `package.json`, `cordis.patch.yml`, `index.js`, and `skill/` is enough; the repository is not a published npm package and does not need a release.

## Install from the Git repository

This is the shortest path on a clean harness.

1. Start DSH and select the profile to change.
2. Open **Plugins** in the Web sidebar.
3. Select **Add plugin**. In the dialog, choose **Install a third-party plugin** and paste the repository URL:
   ```
   https://github.com/extreme-russian-dsh-fandom/agents.md-to-system-prompt.git
   ```
4. Start the installation and watch the output. DSH clones the repository into the profile, reads its `dsh.bundle.patch` manifest, composes the `agents-md-system-prompt` row, and activates it.
5. When the run reports success, confirm that **Installed plugins** lists the bundle and that its row is enabled.
6. Open a new session. Existing sessions keep the plugin revision they started with, so verify in a new one.

The installation dialog also accepts a package name and a local directory; the other sections below cover the local variant.

## Install from a local checkout

Use this for development, for a fork, or when the repository is private.

1. Clone the repository to a directory on the machine that runs DSH:
   ```
   git clone https://github.com/extreme-russian-dsh-fandom/agents.md-to-system-prompt.git
   ```
2. Open **Plugins** > **Add plugin** > **Install a third-party plugin**.
3. Select the local directory that holds `package.json` and `cordis.patch.yml`.
4. Finish the installation and confirm the enabled row in **Installed plugins**.
5. Open a new session and verify the section as described in [Verify](#verify).

The local install links the directory instead of copying it, so later edits to the checkout are visible after a DSH restart.

## Install from an agent session

When the agent has the `plugin_manager` tool, it can perform the same installation. Ask it to install the bundle and give it the repository URL or the absolute directory:

```text
Install the DSH bundle from https://github.com/extreme-russian-dsh-fandom/agents.md-to-system-prompt.git
```

The agent calls `plugin_manager` with `action: install_bundle` and the repository URL or absolute path as `target`. Installation executes plugin code in the Host process and may require approval.

Do not edit the profile's `package.json`, `cordis.patch.yml`, or `node_modules` by hand and do not run `pnpm` in the profile directory; the manager owns those steps.

## Verify

1. Create or open a workspace that contains an `AGENTS.md` file.
2. Open a new session in that workspace and send any message.
3. The system prompt of the first request already carries the section titled `# Workspace instructions from AGENTS.md`. No restart or file touch is needed after installation.
4. Edit `AGENTS.md` and send another message in the same session. The next request re-reads the file when its size or modification time changed.
5. To inspect the live configuration, ask an agent to query `cordis_inspect_query` with provider `Config` and entry `agents-md-system-prompt`. The projected schema lists every accepted key.
6. To confirm the companion skill, check the skill catalog of the session for `agents-md-system-prompt`.

## Configure

Configuration lives in the `config` object of the `agents-md-system-prompt` row in [`cordis.patch.yml`](cordis.patch.yml):

```yaml
- insert:
    - id: agents-md-system-prompt
      name: '@local/dsh-agents-md-system-prompt'
      config:
        order: 100
        maxBytes: 65536
        includeUserGlobal: true
        includeProject: true
```

| Key | Default | Meaning |
|---|---|---|
| `order` | `100` | System-prompt section order. Higher values render later. |
| `maxBytes` | `65536` | Byte budget for the rendered section. |
| `maxSourceBytes` | `1048576` | Files larger than this are ignored. |
| `projectFileNames` | `["AGENTS.md", "CLAUDE.md"]` | Candidate files in every project directory. |
| `userGlobalFileNames` | `["AGENTS.md"]` | Candidate files in the user-global roots. |
| `projectRootMarkers` | `[".git"]` | Entries that mark the project root. |
| `includeUserGlobal` | `true` | Load `$DSH_HOME` and `$DSH_AGENTS_HOME` files. |
| `includeProject` | `true` | Load the project chain. |
| `includeSubagents` | `true` | Also inject into subagent sessions. |

For a Git-installed copy, change these values in your fork, push, and reinstall the bundle. For a local checkout, edit the file and restart DSH. Then confirm the new values through the `Config` schema in a new session.

## Coexistence with the built-in loader

Shipped agent presets mount their own `@deepseek-ai/dsh-agent-instructions` row. That loader delivers the same files once as a durable user message at session start, and again only when a file changes. This plugin's section is rebuilt on every request, so sessions commonly hold both: one user message with the text, plus the system-prompt section.

A profile patch cannot remove a row nested inside a preset plugin list. To drop the built-in copy, override the active preset declaration and delete its `agent-instructions` entry. To keep only the built-in copy instead, remove this bundle.

## Update

- Git installation: pull or push a newer commit, then use **Update** on the bundle card, or Remove and install again. DSH reports whether a restart is required.
- Local installation: edit the checkout, then restart DSH. A changed `index.js` needs a fresh module generation; a changed `cordis.patch.yml`, `skill/SKILL.md`, or locale needs a new load as well.

Confirm the plugin row and the section in a new session after every update.

## Uninstall

1. Open **Plugins** and select the installed bundle.
2. Remove the bundle, or switch off the `agents-md-system-prompt` row first and remove the bundle afterwards.
3. Confirm that the row no longer appears in the composed profile and that a new session's system prompt has no `# Workspace instructions from AGENTS.md` section.

Removing the bundle does not touch repository files or the profile's own patch layer.

## Troubleshooting

- **Section is empty.** Confirm the session working directory contains `AGENTS.md`, or that an ancestor up to the project root does. Confirm `includeProject` or `includeUserGlobal` is not `false`. Check the section budget: `maxBytes` must fit the intro and at least part of the most specific file.
- **Changes do not appear.** The read cache keys on size and modification time. Rewrite the file so that its size or timestamp changes, then send the next message.
- **No section at all in a new session.** Confirm the plugin row is enabled in **Plugins** and that the profile mounts `@deepseek-ai/dsh-system-prompt`. Check the DSH log for a `agents-md-system-prompt:` warning.
- **Text appears twice.** The built-in preset loader is still active. See [Coexistence with the built-in loader](#coexistence-with-the-built-in-loader).
- **A nested `AGENTS.md` is missing.** Discovery covers the chain from the project root to the session working directory. A directory below the working directory is not scanned; change the session working directory or open the session there.
- **Installation from the URL fails.** Confirm the repository is reachable from the DSH Host and that the selected branch contains `package.json` with the `dsh.bundle.patch` manifest. For a private repository, install from a local checkout instead.

## Security note

This plugin promotes repository files to system-prompt text, which carries more authority than a user message. Review `AGENTS.md` in untrusted repositories before opening a session, or run that repository under a sandbox.

## Files

| Path | Role |
|---|---|
| [`index.js`](index.js) | Host plugin: section registration, file discovery, rendering. |
| [`cordis.patch.yml`](cordis.patch.yml) | Loader row and default configuration. |
| [`skill/SKILL.md`](skill/SKILL.md) | Companion skill body registered at runtime. |
| [`locale/en.json`](locale/en.json), [`locale/ru.json`](locale/ru.json) | Plugin manager title and description. |
| [`icon.svg`](icon.svg) | Plugin icon. |
| [`docs/DETAIL.md`](docs/DETAIL.md) | Detail page document. |
| [`.gitignore`](.gitignore) | Ignored build and editor artifacts. |
