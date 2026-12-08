# Shared tooling

Besides the CLI, perfekt ships tooling other repos extend, so lint, format, type-check and CI rules change in one place.

## Biome

`perfekt/biome` is the house [Biome](https://biomejs.dev) config. It replaces Prettier and ESLint with one tool: single quotes, no semicolons, trailing commas, 80 columns, sorted imports and Tailwind classes, and an explicit rule list (types over interfaces, `import type`, no `console.log`). React and Next rules switch on by themselves when a repo depends on them. `perfekt setup lint` sets it up: it writes a `biome.json` that extends `perfekt/biome`, adds `@biomejs/biome` and `perfekt` as dev dependencies, and adds `biome check` as the `lint` script and `biome check --write` as `format` when those are missing. To do it by hand, install both packages and write:

```json
{ "extends": ["perfekt/biome"] }
```

Biome doesn't format Markdown or YAML.

The config also enforces the house code conventions:

| Rule | Enforces | How |
| --- | --- | --- |
| `complexity/useArrowFunction` | Function expressions become arrows: `const add = (left, right) => left + right`, not `function (left, right) {}`. Functions that use `this` are left alone. Auto-fixable. | Biome core rule |
| No function declarations | `function name() {}` and `export default function () {}` are errors. Generators (`function*`) are allowed, since arrows can't yield. | GritQL plugin `biome/arrow.grit` |
| No loops | `for`, `for…of`, `for…in`, `for await`, `while` and `do…while` are errors; `.forEach(...)` is allowed for side effects. Use `map`/`filter`/`reduce`/`flatMap`/`find`, `it.each` for test tables, and one named helper built on `reduce` or recursion for sequential async work. | GritQL plugin `biome/loop.grit` |
| No `null` in types | `string \| null`, `: null` and any other `null` type are errors: use `undefined`, as an optional field (`name?: string`) or `T \| undefined`. `null` values passed to APIs that want them (`JSON.stringify(value, null, 2)`, Node callbacks) are fine; convert `null` that arrives from JSON, databases or the DOM with `?? undefined`. | GritQL plugin `biome/null.grit` |
| No `as unknown as T` double casts | Outside `**/*.test.*` and `**/tests/**`, `value as unknown as T` and `(value as unknown) as T` are errors: validate outside data at the boundary or fix the types instead. | GritQL plugin `biome/double-cast.grit` in the non-test override |
| Test titles start with "should" | In `**/*.test.*` and `**/tests/**`, every `it(...)` and `test(...)` title (including `.only`, `.skip`, `.todo` and `.each`) must start with "should" or "should not": `it('should reject an expired token')`. `describe` blocks are exempt. | GritQL plugin `biome/should.grit` |
| Test titles say "should" once | In the same files, a title that doubles it, such as `'should should reject'`, `'should not not reject'` or `'should not should reject'`, is an error. | GritQL plugin `biome/twice.grit` |
| No one-letter names | Variables, parameters, destructured names and `catch` bindings need a real name, in either case: `person`, not `p`; `(left, right)`, not `(a, b)`; `index`, not `i`; `const T = 1` too. Type parameters (`T`), `_` and imports (`import { z } from 'zod'`, `import * as R from 'remeda'`, `import z = require('zod')`) are allowed. | GritQL plugin `biome/name.grit` |
| No real waits in tests | In `**/*.test.*` and `**/tests/**`, the `setTimeout` and `setInterval` globals and `timers` and `timers/promises` imports (with or without `node:`, including `import x = require(...)`) are errors: use your test runner's fake timers (`vi.useFakeTimers()` in Vitest, `mock.timers.enable()` in node:test) or await the event itself (`vi.waitFor()`, a process exit, a promise). A type-only `typeof setTimeout` is flagged too: write `typeof globalThis.setTimeout` instead, as the message says. There is no exemption; a rare real need gets a `// biome-ignore` comment with its reason. | Biome core rules `style/noRestrictedGlobals` and `style/noRestrictedImports` in the test override |
| No network in tests | In `**/*.test.*` and `**/tests/**`, the `fetch` global is an error: pass a fake `fetch` into the code under test, or stub the global (`vi.stubGlobal('fetch', ...)` in Vitest) and call the code that uses it. A local parameter or variable named `fetch` is fine. A type-only `typeof fetch` is flagged too: write `typeof globalThis.fetch`. A test that talks to a server it starts on localhost gets a `// biome-ignore` comment with its reason. It catches only the bare global: `globalThis.fetch`, `window.fetch`, `node:http`, `node:https`, `node:net` and other clients are left to review. | Biome core rule `style/noRestrictedGlobals` in the test override |
| No focused tests | `.only` on `it`, `test` or `describe` is an error, so a debugging focus never lands on a branch and skips the rest of the suite. | Biome core rule `suspicious/noFocusedTests` |
| No shell `exec` / `execSync` | A named import of `exec` or `execSync` from `node:child_process` or `child_process` is an error (default and namespace imports aren't caught): pass an argument array to `execFile`, `execFileSync`, `spawn` or `spawnSync` instead. | Biome core rule `style/noRestrictedImports` |
| Tests remove their temp folders | In the same files, a file that calls `mkdtemp` or `mkdtempSync` must also call `rm`, `rmSync`, `rmdir` or `rmdirSync` (in an `after` hook or a `finally`), or every run leaves folders behind. It checks the file, not each folder; a shared helper whose callers remove the folder says so in a `biome-ignore lint/plugin/temp` comment. | GritQL plugin `biome/temp.grit` |
| `style/useConsistentTypeDefinitions` | `type` instead of `interface`. | Biome core rule |

Every rule is an error, never a warning, so `biome check` either passes clean or fails CI. Non-null assertions (`value!`) are allowed only in tests. Besides Biome's usual correctness checks, it bans `any` (explicit, implicit and evolving), floating and misused promises, import cycles, undeclared dependencies, unused parameters and empty blocks (a block holding a comment that says why it's empty passes), and asks for `node:` imports and template literals.

When you adopt the config, expect `biome check` to flag existing function declarations, function expressions, loops, `null` types, production `as unknown as` double casts, `exec`/`execSync` imports, focused `.only` tests, one-letter names, real waits and `fetch` in tests, temp folders tests never remove and test titles. `biome check --write` fixes the function expressions; the rest need a rename or a rewrite (`const name = () => {}`, a loop turned into `map`/`reduce`, `T | null` turned into `T | undefined`, `execFile`/`execFileSync` with an arg array, or a wait swapped for fake timers or the awaited event).

The test-file rules sit in an `overrides` entry for `**/*.test.*` and `**/tests/**`, and Biome replaces a rule's options in an override instead of merging them. So if your own `biome.json` sets `noRestrictedImports` or `noRestrictedGlobals`, your entries stop applying in test files: repeat them in your own override for those paths, together with perfekt's (the `setTimeout`, `setInterval` and `fetch` globals, `timers`, `node:timers`, `timers/promises`, `node:timers/promises`, `exec`/`execSync` from `node:child_process` and `child_process`, and the default `react` import).

Biome resolves plugin paths from your project root, so the config points at `./node_modules/perfekt/biome/`. That works with pnpm, npm and Yarn's `node-modules` linker when `biome.json` sits next to the `node_modules` that has `perfekt`. Yarn Plug'n'Play has no `node_modules`, so the plugins can't load there.

## Code conventions and their checks

The code conventions block that repos carry in `AGENTS.md` (synced by [Synapse](https://github.com/lekterable/synapse-ai)) is the rule text; this table says what enforces each rule. A rule enforced only by review is a gap: when review keeps flagging the same thing, it is a candidate for a new plugin or test here. A rule a check holds in full, such as arrow functions only or "should" test titles, leaves the block and lives only in the table above. `src/core/rules.test.ts` fails when a rule in the block has no row, a row matches no rule, or a row names a plugin or rule that doesn't exist or isn't loaded in `biome.json`.

| Rule starts with | Enforced by |
| --- | --- |
| TypeScript first | `style/useConsistentTypeDefinitions`, `biome/double-cast.grit`, review |
| Write declarative code | `biome/loop.grit`, review |
| Spell names out | `biome/name.grit` (one-letter names), review |
| Use small direct exports | review |
| Use pnpm | review |
| Use a library where custom code is risky | review |
| Before writing a file | review |
| Validate outside data | review |
| Before matching text | review |
| A safety guard fails closed | review |
| Write our own config and data files as JSON | review |
| Give every CLI | review |
| Put tests next to the code | review |
| Test only what can realistically break | review |
| Write one test per behaviour | review |
| Keep the suite fast | `style/noRestrictedGlobals`, `style/noRestrictedImports`, review |
| A bug fix adds one regression test | review |
| Before adding a test | review |

## TypeScript

`perfekt/tsconfig` is the house compiler config: strict mode plus `noUncheckedIndexedAccess`, `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, ES2023, `verbatimModuleSyntax` so type-only imports stay `import type`, and `erasableSyntaxOnly`, which rules out enums, namespaces and parameter properties so Node and Bun can run the source by stripping types. It assumes a bundler or runtime that reads TypeScript (`"moduleResolution": "bundler"`). It leaves out `include`, `types`, `jsx` and output settings, which belong to each repo:

```json
{
  "extends": "perfekt/tsconfig",
  "include": ["src"],
  "compilerOptions": { "noEmit": true, "types": ["node"] }
}
```

It needs TypeScript 5.8 or newer for `erasableSyntaxOnly`. A repo that runs on Node without a bundler overrides `module` and `moduleResolution` with `nodenext`. It also fails on unused locals and parameters, unreachable code and unused labels, so editors without Biome still catch them.

## CI

Call the shared CI workflow. It installs with pnpm and runs `lint`, `typecheck`, `test` and `build`, skipping any script your `package.json` doesn't have. On a pull request it lints the title in the same job, and it starts no job for a draft:

```yaml
name: CI

on:
  pull_request:
    branches: [master]
    types: [opened, synchronize, reopened, ready_for_review]

concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  verify:
    name: Verify
    permissions:
      contents: read
    uses: lekterable/perfekt/.github/workflows/ci.yml@master
    # with:
    #   node-versions: '["24"]'
    #   bun: true
```

It needs a `packageManager` field in `package.json` for the pnpm version. Its checks read `CI / Verify / Node 26`, one per Node version (26 unless you pass `node-versions`).

`perfekt setup ci` writes this caller for you. The triggers stay in your caller, so each repo decides when CI runs. To keep Actions minutes low:

- Run on pull requests only. A merge to the default branch runs the same code the pull request already checked.
- Open pull requests as drafts and mark them ready once. Drafts start no job, and a new push cancels the run for the older one.
- Skip `paths-ignore`. A pull request it filters out gets no run, so its title goes unlinted next to a commitlint caller on `edited` only, and a required `Verify` check never reports.

`perfekt ci` runs the same steps on your machine, plus [`perfekt lint`](documentation.md#lint) on the branch's commits. See [`ci`](documentation.md#ci).

Add it as a `verify` script, so `pnpm verify` runs everything CI runs. Keep `lint`, `typecheck`, `test` and `build` as the step scripts, with no umbrella `check`, `validate` or `ci` script (`perfekt ci` warns about one). [`perfekt setup scripts`](documentation.md#setup-scripts) adds `lint`, `format`, `typecheck` and `verify` where they are missing:

```json
{
  "scripts": {
    "lint": "biome check",
    "format": "biome check --write",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "build": "tsdown",
    "verify": "perfekt ci"
  }
}
```

## Pull request titles

When you squash-merge, the pull request title becomes the commit, so lint titles with the shared workflow. The shared CI already lints the title on every run, so next to it the commitlint caller only needs to catch a title edited later:

```yaml
on:
  pull_request:
    branches: [master]
    types: [edited]

jobs:
  conventional-commits:
    name: Conventional Commits
    permissions:
      contents: read
    uses: lekterable/perfekt/.github/workflows/commitlint.yml@master
```

It skips drafts and edits that leave the title as it was. [`perfekt setup commits`](documentation.md#setup-commits) writes `types: [edited]` when a workflow in `.github/workflows` calls the shared CI, and `types: [opened, edited, reopened]` otherwise. Its check reads `Commitlint / Conventional Commits / PR title`. The workflow runs `perfekt lint`'s rules from the workflow's own commit SHA (`job.workflow_sha`, or the pull request head on `perfekt` itself) with Node 26, so it installs nothing and callers on `@master` pick up rule updates while pinned callers keep their pinned rules.

## Releases

To cut releases from CI instead of your machine, call the shared release workflow from a manually triggered one. It runs `perfekt release` on the branch you pick, pushes the release commit and tag, and publishes a GitHub release with the new changelog section as notes. Every run, dry or not, shows that section in the job summary.

```yaml
name: Release

on:
  workflow_dispatch:
    inputs:
      version:
        description: Version, or major, minor, patch or new
        default: new
      dry-run:
        description: Preview without committing or pushing
        type: boolean
        default: false

jobs:
  release:
    permissions:
      contents: write
    uses: lekterable/perfekt/.github/workflows/release.yml@master
    with:
      version: ${{ inputs.version }}
      dry-run: ${{ inputs.dry-run }}
```

Inputs:

`version` - passed to `perfekt release`, defaults to `new`

`dry-run` - preview the release in the job summary without committing, tagging or pushing, defaults to `false`

`github-release` - also publish a GitHub release for the tag, defaults to `true`

Outputs:

`released` - `'true'` when a release commit and tag were pushed

`version` - the released version, which is also the tag name (tags have no `v` prefix)

Tags pushed with the workflow's `GITHUB_TOKEN` don't start other workflows, so publish in a job of the same run instead of on `push: tags`:

```yaml
publish:
  needs: release
  if: needs.release.outputs.released == 'true'
  runs-on: ubuntu-latest
  steps:
    - uses: actions/checkout@v7
      with:
        ref: ${{ needs.release.outputs.version }}
    # set up your package manager, build and publish
```

The release needs at least one earlier tag or `chore(release): <version>` commit (such as `chore(release): 1.2.3`, optionally with `[skip ci]`) to know where the unreleased changes start, and the branch must accept pushes from `github-actions[bot]`.
