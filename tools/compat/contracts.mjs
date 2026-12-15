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

const tools = await loadPackage('@deepseek-ai/dsh-tools')
expectFunction(tools.namespace, 'defineTool', '@deepseek-ai/dsh-tools')

const schemastery = await loadPackage('@deepseek-ai/schemastery')
const z = schemastery.namespace.default ?? schemastery.namespace
for (const method of ['object', 'boolean', 'string', 'number', 'union', 'const', 'array']) {
  expectFunction(z, method, '@deepseek-ai/schemastery')
}

console.log('ok: DSH imported APIs are present')
