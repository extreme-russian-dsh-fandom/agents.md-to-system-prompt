---
name: agents-md-system-prompt
description: "How the AGENTS.md system-prompt section works, and how to tune, verify, or turn it off."
whenToUse: "When you need to know how AGENTS.md reaches the system prompt, why an instruction file did not appear, or how to tune or disable the injection."
---

# AGENTS.md in the system prompt

The `@local/dsh-agents-md-system-prompt` bundle keeps the workspace instruction chain inside the system prompt instead of a durable user message.

## What happens on every request

`@deepseek-ai/dsh-system-prompt` assembles the prompt before every proposed model step. The plugin registers one scoped section on each agent's context; the section's `text` function runs once per assembly, so the section is rebuilt for every model request, including each further step of the same turn.

The rendered chain is loaded in broad-to-specific order:

1. user-global files: `$DSH_HOME/AGENTS.md`, then `$DSH_AGENTS_HOME/AGENTS.md` (`~/.agents` by default);
2. the project chain: for every directory from the nearest ancestor holding a project-root marker (`.git` by default) down to the session working directory, `AGENTS.md` then `CLAUDE.md`.

Identical trimmed content is loaded once. The section is named `agents-md:system-prompt` and defaults to prompt order `100`, which places it after the deployment persona and before tool policy.

## Configuration

All keys live in the bundle's patch row:

| Key | Default | Meaning |
|---|---|---|
| `order` | `100` | Prompt section order |
| `maxBytes` | `65536` | Byte budget for the rendered section |
| `maxSourceBytes` | `1048576` | Per-file cap; larger files are ignored |
| `projectFileNames` | `["AGENTS.md", "CLAUDE.md"]` | Project candidates per directory |
| `userGlobalFileNames` | `["AGENTS.md"]` | User-global candidates |
| `projectRootMarkers` | `[".git"]` | Entries that mark the project root |
| `includeUserGlobal` | `true` | Load the user-global chain |
| `includeProject` | `true` | Load the project chain |
| `includeSubagents` | `true` | Also inject into subagent sessions |

Within `maxBytes`, broader files are dropped first; the most specific remaining file is truncated last. The rendered section ends with a notice naming omitted or truncated paths.

## Verify

1. Start a new session in a workspace with an `AGENTS.md` file.
2. Send one message. The first model request already carries the section; no file touch or restart is needed.
3. To inspect the registration, use `cordis_inspect_query` (`Service`, `systemPrompt`) for the section contract and `Config.listConfigs` for the row's live schema.
4. To confirm freshness, edit `AGENTS.md`, then send a message without restarting. The next assembly re-reads the file when its size or modification time changed.

## Coexist with the built-in loader

Ship presets carry their own `@deepseek-ai/dsh-agent-instructions` row, so the same files usually also arrive once as a durable user message. That message costs tokens only at session start and on change; this plugin's section is rebuilt on every request.

A profile patch cannot remove the row inside a preset plugin list. To drop the built-in copy, override the active preset declaration and delete its `agent-instructions` entry, or keep it and accept one duplicated baseline message per session.

To disable this plugin alone, remove or disable the `agents-md-system-prompt` row in the plugin manager. No AGENTS.md content is injected by this plugin in that case.

## Limitations

- Reads are synchronous and cached by size and modification time; an edit with an unchanged size and timestamp is not observed.
- Discovery follows the directory chain from the project root to the session working directory only. A nested `AGENTS.md` below the working directory enters the prompt only after the session working directory moves there.
- Content is untrusted policy: a repository file becomes system-prompt text. Review AGENTS.md in untrusted repositories, or add `.dsh`/AGENTS exclusions at the runtime level.
- The section is not written to the session log; only the request that carries it is durable.
