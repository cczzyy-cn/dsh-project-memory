/**
 * Tests for the harness-free host logic.
 *
 * These cover what `lib/index.js` used to hold inline and could only be verified
 * by booting a real profile: config normalization, the pre-step gate, touch
 * attribution through nested calls, and scoped-note selection. The waterfall
 * regression — a listener that failed to call `next()` and handed the loop an
 * undefined decision — is the class of bug this file exists to catch.
 */

import assert from 'node:assert/strict'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import {
  applyToolResult,
  createTouchState,
  indexBudgetFor,
  isInjectionStep,
  parentTokenOf,
  resolveConfig,
  resolvePanelCwd,
  selectScopeCandidates,
  takePendingTouches,
  targetsOf,
  visibleIndexSource,
} from '../lib/host-logic.js'
import { noteDigest } from '../lib/store.js'

/** A memory record shaped the way `store.js` produces them. */
function record(id, scope, body = 'body text', modified = '2026-10-10T00:00:00.000Z') {
  return {
    id,
    title: `Title ${id}`,
    kind: 'feedback',
    scope,
    tags: [],
    created: modified,
    modified,
    source: 'test',
    body,
    archived: false,
  }
}

describe('resolveConfig', () => {
  it('fills every default from an empty configuration', () => {
    const resolved = resolveConfig({}, '/home/dsh')
    assert.equal(resolved.enabled, true)
    assert.equal(resolved.storage, 'home')
    assert.equal(resolved.identity, 'repository')
    assert.equal(resolved.indexMaxBytes, 2048)
    assert.equal(resolved.noteMaxBytes, 4096)
    assert.equal(resolved.recallMaxBytes, 4096)
    assert.equal(resolved.recallLimit, 5)
    assert.equal(resolved.scopeMaxBytes, 8192)
    assert.equal(resolved.scopeNotesPerStep, 3)
    assert.deepEqual(resolved.projectRootMarkers, ['.git'])
    assert.equal(resolved.globalEnabled, true)
    assert.equal(resolved.globalIndexMaxBytes, 1024)
    assert.equal(resolved.dshHome, '/home/dsh')
  })

  it('honours overrides and treats enabled:false as off', () => {
    const resolved = resolveConfig({ enabled: false, storage: 'repo', indexMaxBytes: 512 }, '/home/dsh')
    assert.equal(resolved.enabled, false)
    assert.equal(resolved.storage, 'repo')
    assert.equal(resolved.indexMaxBytes, 512)
  })

  it('can turn the global tier off, and gives it its own budget', () => {
    assert.equal(resolveConfig({ globalEnabled: false }, '/home/dsh').globalEnabled, false)
    assert.equal(resolveConfig({ globalIndexMaxBytes: 2048 }, '/home/dsh').globalIndexMaxBytes, 2048)
  })

  it('rejects an unknown storage mode, naming the offending value', () => {
    assert.throws(
      () => resolveConfig({ storage: 'cloud' }, '/home/dsh'),
      /storage must be "home" or "repo", got "cloud"/,
    )
  })

  it('accepts a directory identity, in any casing', () => {
    assert.equal(resolveConfig({ identity: 'directory' }, '/home/dsh').identity, 'directory')
    assert.equal(resolveConfig({ identity: '  DIRECTORY ' }, '/home/dsh').identity, 'directory')
  })

  it('rejects an unknown identity, naming the offending value', () => {
    assert.throws(
      () => resolveConfig({ identity: 'workspace' }, '/home/dsh'),
      /identity must be "repository" or "directory", got "workspace"/,
    )
  })

  it('drops markers that could not be directory names', () => {
    const resolved = resolveConfig({ projectRootMarkers: ['.git', '', '  ', 'a/b', 'a\\b'] }, '/home/dsh')
    assert.deepEqual(resolved.projectRootMarkers, ['.git'])
  })

  it('falls back to .git when every marker is unusable', () => {
    const resolved = resolveConfig({ projectRootMarkers: ['', 'x/y'] }, '/home/dsh')
    assert.deepEqual(resolved.projectRootMarkers, ['.git'])
  })
})

describe('isInjectionStep', () => {
  it('refuses a rejected step, which opens no step at all', () => {
    assert.equal(isInjectionStep({ decisionKind: 'reject', step: 1, messageCount: 3, hasAgent: true }), false)
  })

  it('refuses the first step when it has nothing to run', () => {
    assert.equal(isInjectionStep({ decisionKind: 'enter', step: 1, messageCount: 0, hasAgent: true }), false)
  })

  it('accepts the first step once it carries a message', () => {
    assert.equal(isInjectionStep({ decisionKind: 'enter', step: 1, messageCount: 1, hasAgent: true }), true)
  })

  it('accepts a later step even with no claimed message', () => {
    assert.equal(isInjectionStep({ decisionKind: 'enter', step: 2, messageCount: 0, hasAgent: true }), true)
  })

  it('refuses when there is no agent to attach to', () => {
    assert.equal(isInjectionStep({ decisionKind: 'enter', step: 2, messageCount: 1, hasAgent: false }), false)
  })
})

describe('touch attribution', () => {
  it('records a successful file touch for its agent', () => {
    const state = createTouchState()
    const agent = {}
    applyToolResult(state, { token: 't1', parent: undefined, agent, succeeded: true, path: 'C:/r/a.ts' })
    assert.deepEqual(takePendingTouches(state, agent), ['C:/r/a.ts'])
  })

  it('records nothing for a failed call', () => {
    const state = createTouchState()
    const agent = {}
    applyToolResult(state, { token: 't1', parent: undefined, agent, succeeded: false, path: 'C:/r/a.ts' })
    assert.deepEqual(takePendingTouches(state, agent), [])
  })

  it('records nothing for a call that is not a file tool', () => {
    const state = createTouchState()
    const agent = {}
    applyToolResult(state, { token: 't1', parent: undefined, agent, succeeded: true, path: undefined })
    assert.deepEqual(takePendingTouches(state, agent), [])
  })

  it('deduplicates a path touched twice in one step', () => {
    const state = createTouchState()
    const agent = {}
    applyToolResult(state, { token: 't1', parent: undefined, agent, succeeded: true, path: 'C:/r/a.ts' })
    applyToolResult(state, { token: 't2', parent: undefined, agent, succeeded: true, path: 'C:/r/a.ts' })
    assert.deepEqual(takePendingTouches(state, agent), ['C:/r/a.ts'])
  })

  it('consumes pending touches, so one touch informs exactly one step', () => {
    const state = createTouchState()
    const agent = {}
    applyToolResult(state, { token: 't1', parent: undefined, agent, succeeded: true, path: 'C:/r/a.ts' })
    assert.deepEqual(takePendingTouches(state, agent), ['C:/r/a.ts'])
    assert.deepEqual(takePendingTouches(state, agent), [], 'a second take finds nothing left')
  })

  it('keeps agents separate', () => {
    const state = createTouchState()
    const first = {}
    const second = {}
    applyToolResult(state, { token: 't1', parent: undefined, agent: first, succeeded: true, path: 'C:/r/a.ts' })
    applyToolResult(state, { token: 't2', parent: undefined, agent: second, succeeded: true, path: 'C:/r/b.ts' })
    assert.deepEqual(takePendingTouches(state, first), ['C:/r/a.ts'])
    assert.deepEqual(takePendingTouches(state, second), ['C:/r/b.ts'])
  })

  it('bubbles a nested call\'s touch up to the outer execution', () => {
    const state = createTouchState()
    const agent = {}
    // A nested leaf: it has an agent but a parent, so it must hand its touch to
    // the parent rather than attributing to the parent's agent directly.
    applyToolResult(state, { token: 'child', parent: 'outer', agent, succeeded: true, path: 'C:/r/nested.ts' })
    assert.deepEqual(takePendingTouches(state, agent), [], 'nothing delivered while the parent is in flight')

    // The outer call has no path of its own; it delivers what it inherited.
    applyToolResult(state, { token: 'outer', parent: undefined, agent, succeeded: true, path: undefined })
    assert.deepEqual(takePendingTouches(state, agent), ['C:/r/nested.ts'])
  })

  it('reads the enclosing token from the 0.3 ToolCallParent object', () => {
    assert.equal(parentTokenOf(undefined), undefined)
    assert.equal(parentTokenOf(null), undefined)
    assert.equal(parentTokenOf('bare-token'), 'bare-token')
    assert.equal(parentTokenOf({ token: 'outer', host: undefined }), 'outer')

    const state = createTouchState()
    const agent = {}
    applyToolResult(state, {
      token: 'child',
      parent: { token: 'outer', host: undefined },
      agent,
      succeeded: true,
      path: 'C:/r/nested.ts',
    })
    assert.deepEqual(takePendingTouches(state, agent), [], 'nothing delivered while the parent is in flight')
    applyToolResult(state, { token: 'outer', parent: undefined, agent, succeeded: true, path: undefined })
    assert.deepEqual(takePendingTouches(state, agent), ['C:/r/nested.ts'])
  })

  it('merges touches from several nested calls under one parent', () => {
    const state = createTouchState()
    const agent = {}
    applyToolResult(state, { token: 'c1', parent: 'outer', agent, succeeded: true, path: 'C:/r/one.ts' })
    applyToolResult(state, { token: 'c2', parent: 'outer', agent, succeeded: true, path: 'C:/r/two.ts' })
    applyToolResult(state, { token: 'outer', parent: undefined, agent, succeeded: true, path: 'C:/r/three.ts' })
    assert.deepEqual(takePendingTouches(state, agent).sort(), ['C:/r/one.ts', 'C:/r/three.ts', 'C:/r/two.ts'])
  })

  it('does not replay a carried entry that its own observation already consumed', () => {
    const state = createTouchState()
    const agent = {}
    applyToolResult(state, { token: 'c1', parent: 'outer', agent, succeeded: true, path: 'C:/r/one.ts' })
    applyToolResult(state, { token: 'outer', parent: undefined, agent, succeeded: true, path: undefined })
    assert.deepEqual(takePendingTouches(state, agent), ['C:/r/one.ts'])

    // Observing the same token again must start from empty rather than replaying
    // what the first observation already delivered.
    applyToolResult(state, { token: 'outer', parent: undefined, agent, succeeded: true, path: undefined })
    assert.deepEqual(takePendingTouches(state, agent), [])
  })
})

describe('visibleIndexSource', () => {
  const kind = 'project-memory'
  const indexSource = { kind, memoryForm: 'index', digest: 'abc' }

  function agentWith(events, generation = 0) {
    const agent = {
      readCount: 0,
      session: {
        surface: { nodes: events.map((_, index) => index), replaceGeneration: generation },
        async readEvents(from = 0, to = events.length) {
          agent.readCount += 1
          return events.slice(from, to)
        },
      },
    }
    return agent
  }

  it('prefers a claimed message without reading the session surface', async () => {
    const agent = agentWith([])
    const found = await visibleIndexSource(agent, [{ source: indexSource }], {}, kind)
    assert.equal(found, indexSource)
    assert.equal(agent.readCount, 0)
  })

  it('scans the surface once per replacement generation and reuses the cache', async () => {
    const agent = agentWith([
      { type: 'user/message', data: { source: { kind: 'user' } } },
      { type: 'user/message', data: { source: indexSource } },
    ])
    const state = {}
    assert.equal(await visibleIndexSource(agent, [], state, kind), indexSource)
    assert.equal(await visibleIndexSource(agent, [], state, kind), indexSource)
    assert.equal(agent.readCount, 1, 'the second step reused the cached surface observation')

    agent.session.surface.replaceGeneration = 1
    assert.equal(await visibleIndexSource(agent, [], state, kind), indexSource)
    assert.equal(agent.readCount, 2, 'a replacement generation forces a fresh scan')
  })

  it('recognizes the legacy form-tagged index source', async () => {
    const legacy = { kind, form: 'index', digest: 'old' }
    const agent = agentWith([{ type: 'user/message', data: { source: legacy } }])
    assert.equal(await visibleIndexSource(agent, [], {}, kind), legacy)
  })

  it('returns undefined when the surface carries no index message', async () => {
    const agent = agentWith([{ type: 'user/message', data: { source: { kind: 'user' } } }])
    const state = {}
    assert.equal(await visibleIndexSource(agent, [], state, kind), undefined)
    assert.equal(await visibleIndexSource(agent, [], state, kind), undefined)
    assert.equal(agent.readCount, 1)
  })
})

describe('selectScopeCandidates', () => {
  // Absolute on the platform running the suite. Hardcoding `C:/repo` failed on
  // Linux, where it is a relative path and every touch was reported as outside.
  const repositoryRoot = process.platform === 'win32' ? 'C:\\repo' : '/repo'
  const repoPath = (...segments) => join(repositoryRoot, ...segments)
  const outside = process.platform === 'win32' ? 'C:\\elsewhere\\file.ts' : '/elsewhere/file.ts'

  it('converts an absolute touch into a repository-relative path and matches', () => {
    const { paths, candidates } = selectScopeCandidates({
      records: [record('api-style', 'src/api/**')],
      touchedPaths: [repoPath('src', 'api', 'route.ts')],
      injected: new Map(),
      repositoryRoot,
    })
    assert.deepEqual(paths, ['src/api/route.ts'])
    assert.deepEqual(candidates.map((entry) => entry.record.id), ['api-style'])
  })

  it('ignores touches outside the repository', () => {
    const { paths, candidates } = selectScopeCandidates({
      records: [record('api-style', 'src/api/**')],
      touchedPaths: [outside],
      injected: new Map(),
      repositoryRoot,
    })
    assert.deepEqual(paths, [])
    assert.deepEqual(candidates, [])
  })

  it('never auto-loads a global note: it is already in the index', () => {
    const { candidates } = selectScopeCandidates({
      records: [record('global-note', ''), record('api-style', 'src/api/**')],
      touchedPaths: [repoPath('src', 'api', 'route.ts')],
      injected: new Map(),
      repositoryRoot,
    })
    assert.deepEqual(candidates.map((entry) => entry.record.id), ['api-style'])
  })

  it('skips a note whose body was already delivered', () => {
    const already = record('api-style', 'src/api/**')
    const { candidates } = selectScopeCandidates({
      records: [already],
      touchedPaths: [repoPath('src', 'api', 'route.ts')],
      injected: new Map([[already.id, noteDigest(already)]]),
      repositoryRoot,
    })
    assert.deepEqual(candidates, [])
  })

  it('re-delivers a note whose body changed since it was delivered', () => {
    const before = record('api-style', 'src/api/**', 'old body')
    const after = record('api-style', 'src/api/**', 'new body')
    const { candidates } = selectScopeCandidates({
      records: [after],
      touchedPaths: [repoPath('src', 'api', 'route.ts')],
      injected: new Map([[after.id, noteDigest(before)]]),
      repositoryRoot,
    })
    assert.deepEqual(candidates.map((entry) => entry.record.id), ['api-style'])
  })

  it('does not match a note scoped to an unrelated directory', () => {
    const { candidates } = selectScopeCandidates({
      records: [record('ui-style', 'src/ui/**')],
      touchedPaths: [repoPath('src', 'api', 'route.ts')],
      injected: new Map(),
      repositoryRoot,
    })
    assert.deepEqual(candidates, [])
  })

  it('caps candidates at three times the per-step note budget', () => {
    const records = Array.from({ length: 20 }, (_, index) => record(`note-${index}`, 'src/**'))
    const { candidates } = selectScopeCandidates({
      records,
      touchedPaths: [repoPath('src', 'a.ts')],
      injected: new Map(),
      repositoryRoot,
      notesPerStep: 2,
    })
    assert.equal(candidates.length, 6, '2 notes per step leaves room to pick the best 2 of 6')
  })
})

describe('resolvePanelCwd', () => {
  const REPO = 'C:\\Users\\me\\repo'
  const PROFILE = 'C:\\Users\\me\\.dsh\\profiles\\desktop'

  it('prefers the cwd of a session this process has seen run', () => {
    const choice = resolvePanelCwd({
      sessionId: 's1', liveCwd: REPO, storedCwd: 'C:\\stale', recentCwd: 'C:\\other', processCwd: PROFILE,
    })
    assert.deepEqual(choice, { cwd: REPO, bound: true, source: 'live' })
  })

  it('asks the session store for a session that has not run a step yet', () => {
    // The regression: after a restart the live map is empty, so the panel used to
    // slide past this session entirely and land on the app's profile directory.
    const choice = resolvePanelCwd({
      sessionId: 's1', liveCwd: undefined, storedCwd: REPO, recentCwd: 'C:\\other', processCwd: PROFILE,
    })
    assert.deepEqual(choice, { cwd: REPO, bound: true, source: 'store' })
  })

  it('marks a guess as unbound rather than calling it this repository', () => {
    const recent = resolvePanelCwd({ sessionId: 'unknown', liveCwd: undefined, storedCwd: undefined, recentCwd: REPO, processCwd: PROFILE })
    assert.deepEqual(recent, { cwd: REPO, bound: false, source: 'recent' })
    const none = resolvePanelCwd({ sessionId: 'unknown', liveCwd: undefined, storedCwd: undefined, recentCwd: undefined, processCwd: PROFILE })
    assert.deepEqual(none, { cwd: PROFILE, bound: false, source: 'process' })
  })

  it('treats a missing, blank or non-string session id as no session at all', () => {
    for (const sessionId of [undefined, null, '', '   ', 42, { id: 's1' }]) {
      const choice = resolvePanelCwd({ sessionId, liveCwd: REPO, storedCwd: REPO, recentCwd: undefined, processCwd: PROFILE })
      assert.equal(choice.bound, false, `sessionId ${JSON.stringify(sessionId)} must not bind`)
      assert.equal(choice.cwd, PROFILE)
    }
  })

  it('ignores an empty cwd from either source, since it resolves nowhere', () => {
    const choice = resolvePanelCwd({ sessionId: 's1', liveCwd: '', storedCwd: '', recentCwd: REPO, processCwd: PROFILE })
    assert.deepEqual(choice, { cwd: REPO, bound: false, source: 'recent' })
  })
})

describe('indexBudgetFor', () => {
  it('holds each tier to its own index budget', () => {
    const budgets = { indexMaxBytes: 2048, globalIndexMaxBytes: 1024 }
    assert.equal(indexBudgetFor({ tier: 'repo', ...budgets }), 2048)
    assert.equal(indexBudgetFor({ tier: 'global', ...budgets }), 1024)
  })

  it('treats an unknown or missing tier as the repository, which is the default write', () => {
    const budgets = { indexMaxBytes: 2048, globalIndexMaxBytes: 1024 }
    assert.equal(indexBudgetFor({ tier: undefined, ...budgets }), 2048)
    assert.equal(indexBudgetFor({ tier: 'nonsense', ...budgets }), 2048)
    assert.equal(indexBudgetFor({ ...budgets }), 2048)
  })
})

describe('targetsOf', () => {
  it('writes to the repository unless global was spelled out', () => {
    assert.deepEqual(targetsOf(undefined), ['repo'])
    assert.deepEqual(targetsOf(''), ['repo'])
    assert.deepEqual(targetsOf('repo'), ['repo'])
    assert.deepEqual(targetsOf('global'), ['global'])
    assert.deepEqual(targetsOf('GLOBAL'), ['global'], 'the argument is not case-sensitive')
  })

  it('refuses "all" for a write, because a write has to land somewhere', () => {
    assert.deepEqual(targetsOf('all'), ['repo'])
    assert.deepEqual(targetsOf('all', { fallback: 'global' }), ['global'])
  })

  it('searches both tiers for recall, and falls back to both on nonsense', () => {
    assert.deepEqual(targetsOf(undefined, { allowAll: true, fallback: 'all' }), ['repo', 'global'])
    assert.deepEqual(targetsOf('all', { allowAll: true, fallback: 'all' }), ['repo', 'global'])
    assert.deepEqual(targetsOf(' nonsense ', { allowAll: true, fallback: 'all' }), ['repo', 'global'])
    assert.deepEqual(targetsOf('global', { allowAll: true, fallback: 'all' }), ['global'])
    assert.deepEqual(targetsOf(42, { allowAll: true, fallback: 'all' }), ['repo', 'global'], 'a non-string is not a tier')
  })
})
