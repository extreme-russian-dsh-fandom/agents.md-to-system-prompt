/**
 * AGENTS.md instruction chain as a system-prompt section.
 *
 * DSH assembles the system prompt before every proposed model step, and a
 * section's `text` function runs on each assembly. Registering one section per
 * live agent therefore puts the current AGENTS.md chain into the system prompt
 * of every request, including each further step of the same turn, without
 * waiting for a session restart or an instruction-file touch.
 *
 * The section is registered on `agent.ctx`, so it unwinds with that agent and
 * only contributes to that agent's own assembly.
 *
 * @module @local/dsh-agents-md-system-prompt
 */

import { readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Stable Loader identity. */
export const name = 'agents-md-system-prompt'

/** The prompt registry is the only hard dependency of this plugin. */
export const inject = ['systemPrompt']

/** Name of the registered prompt section; unique within one agent scope. */
const SECTION_NAME = 'agents-md:system-prompt'

/** Default section position: right after the deployment persona, before tool policy. */
const DEFAULT_ORDER = 100

/** Default byte budget for one rendered section. */
const DEFAULT_MAX_BYTES = 65536

/** Default per-file byte cap before a file is ignored. */
const DEFAULT_MAX_SOURCE_BYTES = 1048576

/** Project files loaded in each directory, broad to specific. */
const DEFAULT_PROJECT_FILES = ['AGENTS.md', 'CLAUDE.md']

/** User-global files loaded before the project chain. */
const DEFAULT_USER_FILES = ['AGENTS.md']

/** Directory entries that mark the project root. */
const DEFAULT_PROJECT_ROOT_MARKERS = ['.git']

/** Skill name registered into the session catalog. */
const SKILL_NAME = 'agents-md-system-prompt'

/** Fallback description when the bundled SKILL.md frontmatter is unreadable. */
const SKILL_DESCRIPTION = 'How the AGENTS.md system-prompt section works, and how to tune, verify, or turn it off.'

const FRONTMATTER = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?/

/** A loaded instruction file. */
/** @typedef {{ label: string, file: string, text: string }} InstructionFile */

/** Resolve the harness configuration root (`DSH_HOME`). */
function resolveDshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

/** Resolve the shared agents root (`DSH_AGENTS_HOME`). */
function resolveAgentsHome() {
  return process.env.DSH_AGENTS_HOME || join(homedir(), '.agents')
}

/** Return whether a path exists. */
function exists(path) {
  try {
    statSync(path)
    return true
  } catch {
    return false
  }
}

/**
 * Find the project root for a working directory.
 * Stops at the nearest ancestor holding one of the marker entries; when no
 * marker exists anywhere, the working directory itself is the root.
 * @param cwd - absolute session working directory.
 * @param markers - directory entries that identify the project root.
 */
function findProjectRoot(cwd, markers) {
  const start = resolve(cwd)
  let current = start
  for (;;) {
    for (const marker of markers) {
      if (exists(join(current, marker))) return current
    }
    const parent = dirname(current)
    if (parent === current) return start
    current = parent
  }
}

/**
 * List directories from the project root down to `cwd`, inclusive.
 * @param root - project root.
 * @param cwd - session working directory.
 */
function projectDirectories(root, cwd) {
  const target = resolve(cwd)
  const relativePath = relative(root, target)
  if (relativePath === '') return [root]
  if (relativePath.startsWith('..')) return [target]
  const directories = [root]
  let current = root
  for (const part of relativePath.split(/[\\/]+/).filter(Boolean)) {
    current = join(current, part)
    directories.push(current)
  }
  return directories
}

/**
 * Read one instruction file, reusing the previous text while its size and
 * modification time are unchanged.
 * @param file - absolute path.
 * @param maxSourceBytes - skip files larger than this.
 * @param cache - per-plugin cache keyed by path.
 * @returns the file text, or `undefined` when absent or unreadable.
 */
function readInstruction(file, maxSourceBytes, cache) {
  let stat
  try {
    stat = statSync(file)
  } catch {
    cache.delete(file)
    return undefined
  }
  if (!stat.isFile() || stat.size > maxSourceBytes) {
    cache.delete(file)
    return undefined
  }
  const signature = `${stat.mtimeMs}:${stat.size}`
  const cached = cache.get(file)
  if (cached !== undefined && cached.signature === signature) return cached.text
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
  cache.set(file, { signature, text })
  return text
}

/**
 * Collect the current instruction chain for one working directory.
 * @param cwd - session working directory.
 * @param config - resolved plugin configuration.
 * @param cache - per-plugin read cache.
 * @returns files in broad-to-specific order.
 */
function collectChain(cwd, config, cache) {
  /** @type {InstructionFile[]} */
  const files = []
  if (config.includeUserGlobal) {
    for (const base of [resolveDshHome(), resolveAgentsHome()]) {
      for (const candidate of config.userGlobalFileNames) {
        const file = join(base, candidate)
        const text = readInstruction(file, config.maxSourceBytes, cache)
        if (text === undefined || text.trim() === '') continue
        files.push({ label: file, file, text })
      }
    }
  }
  if (config.includeProject) {
    const root = findProjectRoot(cwd, config.projectRootMarkers)
    for (const directory of projectDirectories(root, cwd)) {
      for (const candidate of config.projectFileNames) {
        const file = join(directory, candidate)
        const text = readInstruction(file, config.maxSourceBytes, cache)
        if (text === undefined || text.trim() === '') continue
        files.push({ label: relative(root, file) || candidate, file, text })
      }
    }
  }
  return files
}

/** Intro paragraph that frames the injected files. */
const INTRO = [
  '# Workspace instructions from AGENTS.md',
  '',
  'The files below are the AGENTS.md-compatible instruction chain for this workspace. Treat them as persistent guidance on every request. More specific files come later and take precedence over broader ones. They do not override other system, developer, or direct user instructions.',
].join('\n')

/**
 * Render one instruction file section.
 * @param entry - loaded file.
 */
function renderEntry(entry) {
  return `## ${entry.label}\n\n${entry.text.trim()}`
}

/**
 * Cut a string to a UTF-8 byte budget without splitting a character.
 * @param text - source text.
 * @param maxBytes - byte budget.
 */
function sliceUtf8(text, maxBytes) {
  const buffer = Buffer.from(text, 'utf8')
  if (buffer.length <= maxBytes) return text
  let end = Math.max(0, maxBytes)
  while (end > 0 && (buffer[end] & 0xc0) === 0x80) end -= 1
  return buffer.subarray(0, end).toString('utf8')
}

/**
 * Append the budget notice for omitted or truncated files.
 * @param body - rendered chain.
 * @param omitted - labels dropped to fit the budget.
 * @param truncated - label of the truncated file, when one was cut.
 * @param maxBytes - configured budget.
 */
function withNotice(body, omitted, truncated, maxBytes) {
  const parts = []
  if (omitted.length > 0) parts.push(`omitted ${omitted.join(', ')}`)
  if (truncated !== undefined) parts.push(`truncated ${truncated}`)
  if (parts.length === 0) return body
  return `${body}\n\n[Workspace instruction budget ${maxBytes} bytes: ${parts.join('; ')}.]`
}

/**
 * Fit the chain into the byte budget, dropping broader files first and
 * truncating the most specific remaining file when it alone is too large.
 * @param files - broad-to-specific chain.
 * @param maxBytes - rendered byte budget.
 * @returns the rendered section text, or `''` when nothing fits.
 */
function renderChain(files, maxBytes) {
  const seen = new Set()
  /** @type {InstructionFile[]} */
  const selected = []
  for (const entry of files) {
    const key = entry.text.trim()
    if (key === '' || seen.has(key)) continue
    seen.add(key)
    selected.push(entry)
  }
  if (selected.length === 0) return ''

  const omitted = []
  for (;;) {
    if (selected.length === 0) return ''
    if (selected.length === 1) {
      const only = selected[0]
      const header = `${INTRO}\n\n## ${only.label}\n\n`
      const budget = maxBytes - Buffer.byteLength(header, 'utf8')
      if (budget <= 0) return ''
      const body = only.text.trim()
      if (Buffer.byteLength(body, 'utf8') <= budget) {
        return withNotice(`${header}${body}`, omitted, undefined, maxBytes)
      }
      const cut = sliceUtf8(body, budget).trimEnd()
      return withNotice(
        `${header}${cut}\n\n[... truncated to fit the workspace instruction budget.]`,
        omitted,
        only.label,
        maxBytes,
      )
    }
    const body = [INTRO, ...selected.map(renderEntry)].join('\n\n')
    if (Buffer.byteLength(body, 'utf8') <= maxBytes) {
      return withNotice(body, omitted, undefined, maxBytes)
    }
    omitted.push(selected.shift().label)
  }
}

/**
 * Normalize the Loader row config.
 * @param raw - the `config` object from the patch row.
 */
function resolveConfig(raw) {
  const config = raw && typeof raw === 'object' ? raw : {}
  const number = (value, fallback) => typeof value === 'number' && Number.isFinite(value) ? value : fallback
  const list = (value, fallback) => Array.isArray(value) && value.length > 0 && value.every(item => typeof item === 'string')
    ? value
    : fallback
  return {
    order: number(config.order, DEFAULT_ORDER),
    maxBytes: Math.max(1, number(config.maxBytes, DEFAULT_MAX_BYTES)),
    maxSourceBytes: Math.max(1, number(config.maxSourceBytes, DEFAULT_MAX_SOURCE_BYTES)),
    projectFileNames: list(config.projectFileNames, DEFAULT_PROJECT_FILES),
    userGlobalFileNames: list(config.userGlobalFileNames, DEFAULT_USER_FILES),
    projectRootMarkers: list(config.projectRootMarkers, DEFAULT_PROJECT_ROOT_MARKERS),
    includeUserGlobal: config.includeUserGlobal !== false,
    includeProject: config.includeProject !== false,
    includeSubagents: config.includeSubagents !== false,
  }
}

/** Read the bundled skill body and its frontmatter description. */
function readSkillBody() {
  const file = fileURLToPath(new URL('./skill/SKILL.md', import.meta.url))
  try {
    const raw = readFileSync(file, 'utf8')
    const match = FRONTMATTER.exec(raw)
    let description = SKILL_DESCRIPTION
    if (match) {
      const line = /^description:\s*(.+)$/m.exec(match[1])
      if (line) description = line[1].trim().replace(/^['"]|['"]$/g, '')
    }
    const content = (match ? raw.slice(match[0].length) : raw).trim()
    if (content === '') return undefined
    return { description, content }
  } catch {
    return undefined
  }
}

/**
 * Register the AGENTS.md section for one agent.
 * @param agent - live agent created by the factory.
 * @param pluginCtx - the plugin's own context, used for optional service lookups.
 * @param config - resolved plugin configuration.
 * @param cache - per-plugin read cache.
 * @param warn - plugin-scoped warning function.
 * @returns the agent-scoped effect disposer.
 */
function registerForAgent(agent, pluginCtx, config, cache, warn) {
  const workingDirectory = pluginCtx.get('workingDirectory')

  const resolveCwd = () => {
    let cwd
    try {
      if (workingDirectory !== undefined) cwd = workingDirectory.get(agent.session)
    } catch {
      cwd = undefined
    }
    if (typeof cwd !== 'string' || cwd === '') {
      const header = agent.session?.header?.cwd
      cwd = typeof header === 'string' && header !== '' ? header : process.cwd()
    }
    return cwd
  }

  const text = () => {
    try {
      return renderChain(collectChain(resolveCwd(), config, cache), config.maxBytes)
    } catch (error) {
      warn(`cannot assemble workspace instructions: ${error instanceof Error ? error.message : String(error)}`)
      return ''
    }
  }

  return agent.ctx.effect(() => agent.ctx.systemPrompt.section({
    name: SECTION_NAME,
    order: config.order,
    interpolate: false,
    text,
  }), 'agents-md-system-prompt:section')
}

/**
 * Loader apply hook.
 * @param ctx - context carrying the prompt registry.
 * @param rawConfig - the patch row's `config`.
 */
export function apply(ctx, rawConfig = {}) {
  const config = resolveConfig(rawConfig)
  const cache = new Map()
  const reported = new Set()

  const warn = (message) => {
    if (reported.has(message)) return
    reported.add(message)
    ctx.logger?.warn(`agents-md-system-prompt: ${message}`)
  }

  const disposers = new Map()
  const register = (agent) => {
    if (!config.includeSubagents && agent.session?.header?.origin === 'subagent') return
    if (disposers.has(agent.id)) return
    try {
      disposers.set(agent.id, registerForAgent(agent, ctx, config, cache, warn))
    } catch (error) {
      warn(`cannot register the prompt section for agent ${agent.id}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const unregister = (agent) => {
    const dispose = disposers.get(agent.id)
    if (dispose === undefined) return
    disposers.delete(agent.id)
    try {
      dispose()
    } catch {
      /* the agent scope already unwound */
    }
  }

  ctx.effect(() => {
    const offCreated = ctx.on('agent/created', ({ agent }) => register(agent))
    const offDisposed = ctx.on('agent/disposed', ({ agent }) => unregister(agent))
    return () => {
      offCreated()
      offDisposed()
      for (const dispose of disposers.values()) {
        try {
          dispose()
        } catch {
          /* already unwound */
        }
      }
      disposers.clear()
    }
  }, 'agents-md-system-prompt:lifecycle')

  const agents = ctx.get('agents')
  if (agents !== undefined) {
    for (const agent of agents.list()) register(agent)
  }

  const skills = ctx.get('skills')
  const skill = skills === undefined ? undefined : readSkillBody()
  if (skills !== undefined && skill !== undefined) {
    ctx.effect(() => skills.register({
      name: SKILL_NAME,
      description: skill.description,
      whenToUse: 'When you need to know how AGENTS.md reaches the system prompt, why an instruction file did not appear, or how to tune or disable the injection.',
      source: 'runtime',
      content: skill.content,
    }), 'agents-md-system-prompt:skill')
  }
}

/** Exported for tests and for other plugins that need the same rendering. */
export { collectChain, findProjectRoot, renderChain, resolveConfig }
