/**
 * Harness-free logic for recalling what happened in a repository's past sessions.
 *
 * Session content and titles are not this plugin's to own: DSH mounts
 * `@deepseek-ai/dsh-session-query-sqlite`, so `ctx.sessionQuery` is the only
 * source for the session list, conversation bodies, and title snapshots.
 * This module shapes what that service returns; it reads no DSH files and
 * knows no on-disk storage layout.
 *
 * The shapes below were read from the shipped DSH 0.3 implementation and
 * rechecked against DSH 0.4.0-rc.1:
 * - `listSessions()` yields `{ header, live, persisted }`, newest first by
 *   `header.createdAt` (epoch ms), with `header.cwd` and `header.id`.
 * - `readTitleSnapshots(ids)` yields one ordered result per requested id. A
 *   fulfilled entry is `{ sessionId, status: 'fulfilled', value: { session:
 *   <header>, title?: <snapshot> } }`; older builds put `session` and `title`
 *   directly on the entry. Both shapes are accepted, and the folded snapshot is
 *   an object carrying `.title` as a string.
 * - `readSurface(id)` yields `{ session, events, ... }` where message events
 *   carry their message in `data` (user) or `data.message` (assistant).
 *
 * @module dsh-project-memory/sessions
 */

import { normalize, resolve } from 'node:path'

/** How many past sessions the resident list carries by default. */
export const DEFAULT_RECENT_SESSIONS = 5

/** Byte budget for the resident list, framing excluded. */
export const DEFAULT_RECENT_SESSION_BYTES = 600

/** Compare paths the way the platform does: case-folded, forward slashes. */
function normalizeForCompare(path) {
  return normalize(resolve(String(path))).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

/**
 * Whether a session's working directory belongs to this project.
 *
 * Sessions are filtered by their `cwd`, which may be a subdirectory of the
 * repository, so containment is a prefix test rather than equality. That is
 * right for `identity: repository`. Under `identity: directory` the workspace
 * itself is the whole project, so callers pass `exact: true` and a child
 * directory is a different project, not part of this one.
 *
 * @param repositoryRoot - the agent's resolved project root.
 * @param candidate - a session header's cwd, possibly undefined.
 * @param options - `exact` to require the same directory rather than containment.
 * @returns whether the session belongs to this project.
 */
export function withinRepository(repositoryRoot, candidate, { exact = false } = {}) {
  if (typeof candidate !== 'string' || candidate.trim().length === 0) return false
  const root = normalizeForCompare(repositoryRoot)
  const target = normalizeForCompare(candidate)
  if (target === root) return true
  return exact ? false : target.startsWith(`${root}/`)
}

/**
 * Extract the human title string from one `readTitleSnapshots` entry.
 *
 * The folded snapshot is an object, so the text lives at `.title`. A plain
 * string is accepted too: the snapshot's exact type is not part of the
 * documented contract, and reading a title should never be the thing that breaks.
 *
 * @param entry - one element of the `readTitleSnapshots` result.
 * @returns the title text, or undefined when the session has none.
 */
export function titleTextOf(entry) {
  // DSH 0.3.0 wraps a fulfilled observation in `value`; earlier builds put the
  // same fields directly on the entry.
  const container = entry?.value !== undefined ? entry.value : entry
  const snapshot = container?.title
  if (typeof snapshot === 'string' && snapshot.trim().length > 0) return snapshot.trim()
  if (typeof snapshot?.title === 'string' && snapshot.title.trim().length > 0) return snapshot.title.trim()
  return undefined
}

/**
 * Collect why `readTitleSnapshots` returned nothing for some sessions.
 *
 * The service isolates per-session failures instead of throwing: a failed entry
 * arrives as `{ sessionId, status: 'rejected', reason }` with no `session` and no
 * `title`. Skipping those silently renders every session as untitled with no
 * hint why.
 *
 * @param titleSnapshots - the `readTitleSnapshots` result.
 * @returns one human-readable line per rejected session.
 */
export function titleFailures(titleSnapshots) {
  const failures = []
  for (const entry of titleSnapshots ?? []) {
    if (entry?.status !== 'rejected') continue
    const reason = entry.reason?.message ?? entry.reason ?? 'rejected'
    failures.push(`${entry.sessionId ?? 'unknown'}: ${reason}`)
  }
  return failures
}

/**
 * Whether a session is a subagent child, which is rarely useful as "what we
 * were working on" in a human-facing recent-sessions list. Ordinary forks and
 * rewinds leave `origin` unset and stay visible.
 */
export function isSubagentSession(recordOrHeader) {
  const header = recordOrHeader?.header ?? recordOrHeader
  return header?.origin === 'subagent' || (Number.isFinite(header?.delegationDepth) && header.delegationDepth > 0)
}

/**
 * Reduce the session corpus to this repository's most recent sessions.
 *
 * @param options - corpus records, title snapshots, repository root, exclusions, subagent visibility and cap.
 * @returns entries newest first, each carrying a title only when one exists.
 */
export function selectRecentSessions({
  sessions = [],
  titleSnapshots = [],
  repositoryRoot,
  exact = false,
  excludeSessionId,
  limit = DEFAULT_RECENT_SESSIONS,
  includeSubagents = false,
}) {
  const titleById = new Map()
  for (const entry of titleSnapshots) {
    const id = entry?.value?.session?.id ?? entry?.session?.id
    if (typeof id !== 'string') continue
    const text = titleTextOf(entry)
    if (text !== undefined) titleById.set(id, text)
  }

  const matching = []
  for (const record of sessions) {
    const header = record?.header
    if (header === undefined || typeof header.id !== 'string') continue
    if (excludeSessionId !== undefined && header.id === excludeSessionId) continue
    if (!includeSubagents && isSubagentSession(header)) continue
    if (!withinRepository(repositoryRoot, header.cwd, { exact })) continue
    matching.push({
      id: header.id,
      createdAt: typeof header.createdAt === 'number' ? header.createdAt : 0,
      title: titleById.get(header.id),
    })
  }
  matching.sort((left, right) => right.createdAt - left.createdAt || left.id.localeCompare(right.id))
  return matching.slice(0, Math.max(0, limit))
}

/** Default stamp: the viewer's local `MM-DD HH:mm`, which is what a human reads. */
export function defaultStamp(epochMs) {
  const date = new Date(epochMs)
  const pad = (value) => String(value).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** One rendered line per session. */
export function sessionLine(entry, formatStamp = defaultStamp, { withId = false } = {}) {
  const stamp = entry.createdAt > 0 ? `${formatStamp(entry.createdAt)} · ` : ''
  const title = typeof entry.title === 'string' && entry.title.length > 0 ? entry.title : '（无标题）'
  // The resident block omits ids to save budget: it exists so the agent knows a
  // session happened, while the tool lists the same sessions with ids to act on.
  const id = withId && typeof entry.id === 'string' ? `${entry.id} · ` : ''
  return `- ${id}${stamp}${title}`
}

/**
 * Render the resident recent-sessions block within a byte budget.
 *
 * @param entries - entries from {@link selectRecentSessions}.
 * @param {object} [options] - budget and an injectable stamp formatter.
 * @param {number} [options.maxBytes] - byte budget.
 * @param {(epochMs: number) => string} [options.formatStamp] - stamp formatter.
 * @returns the block text, what fit, and how many were left out.
 */
export function renderRecentSessions(entries, { maxBytes = DEFAULT_RECENT_SESSION_BYTES, formatStamp } = {}) {
  const included = []
  const lines = []
  let used = 0
  for (const entry of entries) {
    const line = sessionLine(entry, formatStamp)
    const cost = Buffer.byteLength(`${line}\n`, 'utf8')
    if (used + cost > maxBytes && included.length > 0) break
    lines.push(line)
    included.push(entry)
    used += cost
  }
  const omitted = entries.length - included.length
  return { text: lines.join('\n'), included, omitted, bytes: used }
}

/**
 * Extract readable text from one raw event record.
 *
 * `listEvents` documents "lightweight raw-log event records" without pinning the
 * envelope, so both a bare event and a wrapped one are accepted.
 *
 * @param record - one element of the `listEvents` result.
 * @returns the event, or undefined when it cannot be recognised.
 */
function eventOf(record) {
  if (record === null || typeof record !== 'object') return undefined
  if (typeof record.type === 'string') return record
  if (record.event !== null && typeof record.event === 'object' && typeof record.event.type === 'string') {
    return record.event
  }
  return undefined
}

/**
 * The message carried by a user or assistant surface event.
 *
 * DSH 0.3.0 stores `user/message` data as the message itself, while
 * `assistant/message` data wraps it as `{ turn, step, message, ... }`. Accept
 * the older flat assistant payload too, because the shaping is also fed
 * hand-built fixtures and archived logs from before the wrap.
 *
 * @param event - one user or assistant message event.
 * @returns the message object, or undefined for any other event.
 */
function messageOf(event) {
  if (event?.type === 'user/message') return event.data
  if (event?.type === 'assistant/message') return event.data?.message ?? event.data
  return undefined
}

/** The source kind of a user or assistant surface event, across both message layouts. */
function sourceKindOf(event) {
  return messageOf(event)?.source?.kind
}

/** Concatenate the text blocks of a message-shaped event's content. */
function textOf(event) {
  const content = messageOf(event)?.content
  if (!Array.isArray(content)) return undefined
  const text = content
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n')
    .trim()
  return text.length > 0 ? text : undefined
}

/**
 * Turn one session's event records into a bounded outline of what happened.
 *
 * Only user and assistant text is surfaced: tool calls and their output are
 * where untrusted repository and web content lands, and an outline is meant to
 * be a map of the session, not a transcript of it.
 *
 * @param records - the `readSurface` result.
 * @param options - how many turns to keep and how many bytes to spend.
 * @returns the outline plus the counts it is derived from.
 */
export function outlineSession(input, { maxTurns = 12, maxBytes = 3000 } = {}) {
  // `readSurface` returns `{ session, events, … }`, not an array; a bare array is
  // accepted too so the shaping stays testable without the envelope.
  const records = Array.isArray(input) ? input : Array.isArray(input?.events) ? input.events : []
  const turns = []
  let total = 0
  for (const record of records) {
    const event = eventOf(record)
    if (event === undefined) continue
    if (event.type !== 'user/message' && event.type !== 'assistant/message') continue
    // Runtime context, skill catalogs and injected memory are not "what the user
    // asked"; including them would make every outline look the same.
    const kind = sourceKindOf(event)
    if (typeof kind === 'string' && kind !== 'user' && kind !== 'model') continue
    const text = textOf(event)
    if (text === undefined) continue
    total += 1
    turns.push({ role: event.type === 'user/message' ? 'user' : 'assistant', text })
  }

  const kept = turns.slice(-maxTurns)
  const lines = []
  let used = 0
  let dropped = turns.length - kept.length
  for (const turn of kept) {
    const block = `${turn.role === 'user' ? '用户' : '助手'}: ${oneLine(turn.text)}`
    const cost = Buffer.byteLength(`${block}\n`, 'utf8')
    if (used + cost > maxBytes && lines.length > 0) {
      dropped += 1
      continue
    }
    lines.push(block)
    used += cost
  }
  return { text: lines.join('\n'), turns: kept.length, total, dropped }
}

/** Collapse a message to one bounded line. */
function oneLine(text, maxChars = 400) {
  const flat = String(text).replace(/\s+/g, ' ').trim()
  return flat.length <= maxChars ? flat : `${flat.slice(0, maxChars - 1)}…`
}

/**
 * Derive a label for a session from its first user turn.
 *
 * `readTitleSnapshots` can return no title for a session with no `session/title`
 * event yet. Deriving the label from the first user message is the harness's
 * own fallback behaviour and `readSurface` is the public source for it.
 *
 * @param surface - a `readSurface` result, or a bare event array.
 * @param maxChars - bound for the derived label.
 * @returns the label, or undefined when the session has no readable first turn.
 */
export function labelFromSurface(surface, maxChars = 60) {
  const records = Array.isArray(surface) ? surface : Array.isArray(surface?.events) ? surface.events : []
  for (const record of records) {
    const event = eventOf(record)
    if (event?.type !== 'user/message') continue
    const kind = sourceKindOf(event)
    // Injected context arrives as a user-role message; a label must come from
    // what the person actually typed.
    if (typeof kind === 'string' && kind !== 'user') continue
    const text = textOf(event)
    if (text !== undefined) return oneLine(text, maxChars)
  }
  return undefined
}

/**
 * Fallback label for an automated / assistant-only session when the caller
 * explicitly asked to include such sessions: use its first assistant text.
 * The default session list hides them, so this is only a gentle fallback.
 *
 * @param surface - a `readSurface` result, or a bare event array.
 * @param maxChars - bound for the derived label.
 * @returns the label, or undefined when no assistant text exists.
 */
export function assistantLabelFromSurface(surface, maxChars = 60) {
  const records = Array.isArray(surface) ? surface : Array.isArray(surface?.events) ? surface.events : []
  for (const record of records) {
    const event = eventOf(record)
    if (event?.type !== 'assistant/message') continue
    const text = textOf(event)
    if (text !== undefined) return oneLine(text, maxChars)
  }
  return undefined
}
