# TODO

## Next

<!-- Approved to build. Only Kornel's yes adds an item here, with an indented "Done when:" line; it covers building, never merging. -->

- [x] `perfekt ci` can say "passed" with a lint error in a workspace package: seen once with 4.5.0 in another repo. A committed error fails correctly in a test and an uncommitted one is left out by design, so find what happened there ^vgr9
  Done when: the case is reproduced on a named commit and its cause fixed; if the cause is uncommitted files, `perfekt ci` says it left them out
- [x] `noFocusedTests` (`perfekt/biome`) flags ordinary functions named `fit()` in source files; in one repo that is 19 false errors once the rule is released ^5f2g
  Done when: a test shows `fit()` passes in a source file and `it.only` still fails in a test file
- [x] `perfekt ci` checks the dirty tree when the working directory is reached through a symlink: `ci()` (`src/core/ci.ts`) takes `path.relative` of the real repo root and the unresolved `cwd`, so on macOS (`/var` → `/private/var`) the "clean" dir points back at the original folder; resolve `cwd` with `fs.realpathSync` first. Workaround: run `pnpm verify` with `TMPDIR` set to its real path ^t4wt
  Done when: a test through a symlinked folder passes, and fails without the fix

## Releases and publishing

- [ ] `perfekt publish`: publish the package version that isn't on the registry yet, so a release cut
  locally (`perfekt release`) reaches npm without the publish workflow. `--dry-run`, `--json`,
  `--tag <dist-tag>` and `--access public`; npm auth from the usual npm config; clear output when the
  version is already published. The publish workflow then calls it instead of `npm publish`.
- [ ] Release PR workflow: a reusable workflow that opens or updates a `chore(release)` PR with the
  version bump and changelog, then tags and publishes (through `perfekt publish`) when it merges. A
  release then needs no direct push to the default branch or a tag push from a local clone.
- [ ] Prerelease mode: `perfekt pre enter beta` / `perfekt pre exit`, versions like `5.0.0-beta.0`,
  published under the matching npm dist-tag.
- [ ] Snapshot versions: `perfekt release new --snapshot canary` gives a throwaway version with a date or
  sha (`4.5.0-canary.<sha>`) for trying a change in another repo, without a release commit or tag.
- [ ] `perfekt release` on Windows: `npm`, `pnpm` and `yarn version` now run through `execFile` with
  no shell, which can't start their `.cmd` shims; resolve the shim or say which command to run by hand.
- [ ] A `chore(release): 1.2.3 [skip ci]` commit's version is read as `1.2.3 [skip ci]` in
  `latestRelease` (`src/core/git.ts`) and the changelog heading (`generate-changelog.ts`); strip the
  skip marker once and use the clean version in both.

## Shared tooling

- [ ] Renovate preset: ship one from perfekt, so a repo's `renovate.json` is just
  `{ "extends": ["github>lekterable/perfekt"] }`, like `perfekt/biome` and `perfekt/tsconfig`. Rules:
  `config:recommended` with the Dependency Dashboard; semantic commits (`chore(deps): …`) so titles
  pass `perfekt lint`; weekly, before 6am on Monday, Europe/Warsaw; non-major updates in one PR, with
  Biome, Vitest, TypeScript and GitHub Actions in their own groups; automerge for patch, minor and
  devDependency updates once checks pass, majors wait for a human; monthly lockfile maintenance;
  `minimumReleaseAge` of 3 days; devDependencies pinned, runtime ranges kept. Open point: automerge
  needs green checks, so repos without Actions minutes turn it off (per-repo override). Done when the
  preset is in perfekt, `docs/tooling.md` documents it, and the Renovate app is installed with each
  repo extending the preset. (Was issue #30; the Mend app runs on Mend's servers, not Actions minutes,
  so check its pricing before installing.)
- [ ] Roll out the one-letter-name, real-wait, doubled-"should" (`4.5.0`) and leaked-temp-dir (`#57`,
  awaiting a release) rules across repos that extend `perfekt/biome`: rename one-letter names before
  taking the new version (the first count was 324 in 87 files across eight repos, fewer now that
  imports are allowed), and replace real waits in tests with fake timers or the awaited event. A
  poller for state another process owns gets a `biome-ignore` with its reason; add it with the version
  bump, since an earlier one is an unused suppression. With `biome/temp.grit`, add the cleanup (or a
  `biome-ignore` that names who removes the folder) to each test file it flags in that bump.
- [ ] Roll out the `noFocusedTests`, `exec`/`execSync` import and production double-cast rules once a
  perfekt release ships them: in each repo that extends `perfekt/biome`, move shell `exec` calls to
  `execFile` with an argument array and replace `as unknown as` casts outside tests before taking it.
- [ ] Catch default and namespace `child_process` imports (`import cp from 'node:child_process'`,
  then `cp.execSync(...)`) in `perfekt/biome`; `noRestrictedImports` only sees named imports.
- [ ] `perfekt ci` can replay a cached Turborepo pass after a root config such as `biome.json` changes,
  when the repo's `turbo.json` doesn't list that file in `globalDependencies`: warn about the missing
  entry or run the steps without the cache.
