import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../..')
const biome = path.join(root, 'node_modules/.bin/biome')
const dirs: string[] = []

afterAll(() => {
  dirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true }))
})

// Lints one file in a scratch repo that extends the shipped `perfekt/biome`, the
// way a consumer does, and returns the lines the house rules under test flag.
const lint = (file: string, content: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'perfekt-biome-'))
  dirs.push(dir)
  fs.mkdirSync(path.join(dir, 'node_modules'))
  fs.symlinkSync(root, path.join(dir, 'node_modules/perfekt'), 'dir')
  fs.writeFileSync(
    path.join(dir, 'biome.json'),
    JSON.stringify({ extends: ['perfekt/biome'], vcs: { enabled: false } }),
  )
  fs.writeFileSync(path.join(dir, file), content)
  const result = spawnSync(biome, ['lint', '--max-diagnostics=100', file], {
    cwd: dir,
    encoding: 'utf8',
  })
  const output = `${result.stdout}${result.stderr}`
  expect(output).not.toMatch(/Failed to load|configuration resulted in errors/i)
  return [
    ...output.matchAll(
      /:(\d+):\d+ (?:plugin|lint\/(?:style\/noRestricted(?:Globals|Imports)|suspicious\/noFocusedTests))/g,
    ),
  ].map((match) => Number(match[1]))
}

describe('perfekt/biome', () => {
  it.each([
    [
      'a one-letter variable, parameter and catch binding',
      'src.ts',
      'const p = 1\nexport const fn = (a: number) => a + p\ntry { fn(1) } catch (e) { fn(2) }\n',
      [1, 2, 3],
    ],
    [
      'type parameters, `_` and spelled-out names',
      'src.ts',
      'export const pick = <T,>(_: T, person: T) => person\n',
      [],
    ],
    [
      'one-letter imports',
      'src.ts',
      "import { z } from 'zod'\nimport * as R from 'remeda'\nexport const both = [z, R]\n",
      [],
    ],
    [
      'real waits in a test',
      'wait.test.ts',
      "import { setTimeout as wait } from 'node:timers/promises'\nsetTimeout(() => {}, 10)\nsetInterval(() => {}, 10)\nawait wait(1)\n",
      [1, 2, 3],
    ],
    ['setTimeout outside tests', 'src.ts', 'setTimeout(() => {}, 10)\n', []],
    [
      'an uppercase one-letter value',
      'src.ts',
      'const T = 1\nexport const pick = <U,>(value: U) => [value, T]\n',
      [1],
    ],
    [
      'a one-letter `import = require()`',
      'src.ts',
      "import z = require('zod')\nexport const schema = z\n",
      [],
    ],
    [
      'every timers import in a test',
      'timers.test.ts',
      "import 'timers/promises'\nimport { setTimeout as later } from 'node:timers'\nimport legacy = require('timers')\nexport const both = [later, legacy]\n",
      [1, 2, 3],
    ],
    [
      'a type-only `typeof setTimeout` in a test',
      'types.test.ts',
      'type Timer = typeof setTimeout\ntype Handle = typeof globalThis.setTimeout\nexport type Both = Timer | Handle\n',
      [1],
    ],
    [
      'the fetch global in a test',
      'net.test.ts',
      "await fetch('https://example.com')\nexport const real = { fetch }\ntype Fetch = typeof fetch\nexport const stub = globalThis.fetch\nconst local = (fetch: Fetch) => fetch('/x')\nexport type Typed = typeof globalThis.fetch\nexport const call = local\n",
      [1, 2, 3],
    ],
    [
      'fetch outside tests',
      'src.ts',
      "await fetch('https://example.com')\n",
      [],
    ],
    [
      'a doubled "should" in test titles',
      'title.test.ts',
      "it('should should reject', () => 1)\nit('should not not reject', () => 1)\ntest.each([1])(`should not should %s`, () => 1)\nit.skip('should should pass', () => 1)\nit('should not reject', () => 1)\nit('should shoulder the load', () => 1)\n",
      [1, 2, 3, 4],
    ],
    [
      'focused tests',
      'focus.test.ts',
      "it.only('should focus one test', () => 1)\ntest.only('should focus another', () => 1)\ndescribe.only('suite', () => 1)\nit.skip('should allow skipped tests', () => 1)\n",
      [1, 2, 3],
    ],
    [
      'exec and execSync imports in production code',
      'src.ts',
      "import { exec, execFileSync } from 'node:child_process'\nimport { execSync, spawnSync } from 'child_process'\nexport const tools = [exec, execFileSync, execSync, spawnSync]\n",
      [1, 2],
    ],
    [
      'exec and execSync imports in tests',
      'child.test.ts',
      "import { exec, execFileSync } from 'node:child_process'\nimport { execSync, spawnSync } from 'child_process'\nexport const tools = [exec, execFileSync, execSync, spawnSync]\n",
      [1, 2],
    ],
    [
      'double casts in production code',
      'src.ts',
      'export const one = value as unknown as string\nexport const two = (value as unknown) as number\nexport const ok = value as unknown\n',
      [1, 2],
    ],
    [
      'double casts allowed in tests',
      'stub.test.ts',
      'export const one = value as unknown as string\nexport const two = (value as unknown) as number\n',
      [],
    ],
    [
      'a temp folder a test never removes',
      'temp.test.ts',
      "import fs from 'node:fs'\nimport { mkdtemp } from 'node:fs/promises'\nexport const dirs = [fs.mkdtempSync('a'), await mkdtemp('b')]\n",
      [3, 3],
    ],
    [
      'a temp folder a test removes',
      'clean.test.ts',
      "import { mkdtempSync, rmSync } from 'node:fs'\nconst dir = mkdtempSync('a')\nafterAll(() => rmSync(dir, { recursive: true }))\n",
      [],
    ],
    [
      'a temp folder a test removes with the promise rmdir',
      'tidy.test.ts',
      "import { mkdtemp, rmdir } from 'node:fs/promises'\nconst dir = await mkdtemp('a')\nafterAll(() => rmdir(dir))\n",
      [],
    ],
    [
      'a temp folder a test removes through the fs promises namespace',
      'tidy.test.ts',
      "import fs from 'node:fs'\nconst dir = await fs.promises.mkdtemp('a')\nafterAll(() => fs.promises.rmdir(dir))\n",
      [],
    ],
    [
      "the default React import, which tests still can't use",
      'view.test.tsx',
      "import React from 'react'\nexport const view = React\n",
      [1],
    ],
  ])('should flag the expected lines for %s', (_, file, content, lines) => {
    expect(lint(file, content)).toEqual(lines)
  })
})
