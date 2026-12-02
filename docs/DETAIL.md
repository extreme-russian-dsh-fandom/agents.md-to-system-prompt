# AGENTS.md in the system prompt

This bundle keeps the workspace instruction chain inside the system prompt: one scoped prompt section is registered per agent, and its text function runs on every prompt assembly.

## What it does

- Loads the user-global chain (`$DSH_HOME/AGENTS.md`, then `$DSH_AGENTS_HOME/AGENTS.md`) and the project chain from the nearest `.git` root down to the session working directory.
- Rebuilds the section for every model request, so an edited file is visible on the next message without a restart.
- Deduplicates identical files, budgets the rendered text, and names omitted or truncated paths.
- Registers the `agents-md-system-prompt` skill with the same facts for on-demand reading.

## Configuration

| Key | Default |
|---|---|
| `order` | `100` |
| `maxBytes` | `65536` |
| `maxSourceBytes` | `1048576` |
| `projectFileNames` | `["AGENTS.md", "CLAUDE.md"]` |
| `userGlobalFileNames` | `["AGENTS.md"]` |
| `projectRootMarkers` | `[".git"]` |
| `includeUserGlobal` | `true` |
| `includeProject` | `true` |
| `includeSubagents` | `true` |

## Built-in loader

Shipped presets mount their own `agent-instructions` row, which delivers the same files once as a durable user message. That message is one-time per session and on change, while this section is rebuilt per request. A profile patch cannot remove a row nested in a preset plugin list; override the preset declaration to drop it.

## Limits

- The section is read synchronously and cached by size and modification time.
- A nested `AGENTS.md` below the session working directory is not discovered; change the working directory first.
- Repository files become system-prompt text, so review untrusted repositories.
