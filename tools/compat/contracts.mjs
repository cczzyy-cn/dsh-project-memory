/**
 * Runtime contract smoke test for the DSH APIs this plugin imports.
 *
 * The manifest compatibility evaluator proves the plugin's declared DSH range
 * accepts a runtime; this script proves that the runtime still exports the
 * package values the plugin actually calls. It runs in CI next to
 * `check.mjs`, using the same installed `@deepseek-ai/*` dependencies.
 */

import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

async function loadPackage(name) {
  const manifest = require.resolve(`${name}/package.json`)
  const entry = require.resolve(name)
  const namespace = await import(pathToFileURL(entry).href)
  return { manifest, namespace }
}

function expectFunction(namespace, name, packageName) {
  if (typeof namespace[name] !== 'function') {
    throw new Error(`${packageName} no longer exports function "${name}"`)
  }
}

const homePaths = await loadPackage('@deepseek-ai/dsh-home-paths')
expectFunction(homePaths.namespace, 'resolveDshHome', '@deepseek-ai/dsh-home-paths')

const llm = await loadPackage('@deepseek-ai/dsh-llm')
expectFunction(llm.namespace, 'createUserMessage', '@deepseek-ai/dsh-llm')
const probeMessage = llm.namespace.createUserMessage({
  content: [{ type: 'text', text: 'contract probe' }],
  source: { kind: 'dsh-project-memory-contract-probe', marker: 'kept' },
})
if (probeMessage.role !== 'user' || typeof probeMessage.id !== 'string'
  || probeMessage.content[0]?.text !== 'contract probe'
  || probeMessage.source?.kind !== 'dsh-project-memory-contract-probe'
  || probeMessage.source?.marker !== 'kept') {
  throw new Error('createUserMessage no longer accepts a custom source or preserve content')
}

const tools = await loadPackage('@deepseek-ai/dsh-tools')
expectFunction(tools.namespace, 'defineTool', '@deepseek-ai/dsh-tools')
const probeTool = tools.namespace.defineTool({
  name: 'contract_probe',
  description: 'Contract probe.',
  host: 'independent',
  parameters: { value: { type: 'string', required: true } },
  output: {
    schema: { type: 'string' },
    render: (_args, value) => [{ type: 'text', text: value }],
  },
  execute: async (args) => `echo:${args.value}`,
})
if (probeTool.host !== 'independent' || typeof probeTool.execute !== 'function'
  || await probeTool.execute({ value: 'ok' }, {}) !== 'echo:ok'
  || probeTool.output.render({ value: 'ok' }, 'echo:ok')[0]?.text !== 'echo:ok') {
  throw new Error('defineTool no longer supports the host/output/execute contract used by project-memory')
}

const fsExecHost = await loadPackage('@deepseek-ai/dsh-fs-exec-host')
expectFunction(fsExecHost.namespace, 'ExecHostFiles', '@deepseek-ai/dsh-fs-exec-host')
const sandbox = await loadPackage('@deepseek-ai/dsh-sandbox')
expectFunction(sandbox.namespace, 'remoteSandboxPolicy', '@deepseek-ai/dsh-sandbox')

const schemastery = await loadPackage('@deepseek-ai/schemastery')
const z = schemastery.namespace.default ?? schemastery.namespace
for (const method of ['object', 'boolean', 'string', 'number', 'union', 'const', 'array']) {
  expectFunction(z, method, '@deepseek-ai/schemastery')
}

console.log('ok: DSH imported APIs are present')
