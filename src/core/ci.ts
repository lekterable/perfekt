import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { formatLint, lintMessage } from './lint'

// The same steps as the shared .github/workflows/ci.yml, run on this machine: install with the
// lockfile frozen (CI=true does that for pnpm and yarn, npm ci always does), lint the commits,
// then each of lint, typecheck, test and build the repo has.

const CI_SCRIPTS = ['lint', 'typecheck', 'test', 'build'] as const

export type CiStatus = 'passed' | 'failed' | 'skipped' | 'not run'

export type CiStep = {
  name: string
  status: CiStatus
  ms: number
  detail?: string
  output?: string
}

type CiOptions = {
  dirty?: boolean
  title?: string
  base?: string
}

export type CiResult = {
  success: boolean
  dir: string
  steps: CiStep[]
  /** Notes that don't fail CI: uncommitted changes left out, a leftover umbrella script. */
  warnings: string[]
}

export type Exec = (
  command: string,
  args: string[],
  cwd: string,
) => { status: number; output: string }

export const exec: Exec = (command, args, cwd) => {
  // CI=true is what makes pnpm and yarn refuse to touch the lockfile, as on GitHub Actions.
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, CI: 'true' },
    maxBuffer: 64 * 1024 * 1024,
  })

  return {
    status: result.status ?? 1,
    output: `${result.stdout ?? ''}${result.stderr ?? ''}${result.error?.message ?? ''}`,
  }
}

type PackageJson = {
  packageManager?: string
  scripts?: Record<string, string>
}

const readPackageJson = (dir: string): PackageJson =>
  JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))

/** The install command a CI runner would use: the packageManager field first, then the lockfile. */
export const getInstallCommand = (
  dir: string,
  packageJson: PackageJson,
): [string, string[]] => {
  const declared = packageJson.packageManager?.split('@')[0]
  const has = (file: string) => fs.existsSync(path.join(dir, file))
  const manager =
    declared ??
    (has('pnpm-lock.yaml')
      ? 'pnpm'
      : has('bun.lock') || has('bun.lockb')
        ? 'bun'
        : has('yarn.lock')
          ? 'yarn'
          : 'npm')

  if (manager === 'pnpm') return ['pnpm', ['install']]
  if (manager === 'bun') return ['bun', ['install', '--frozen-lockfile']]
  if (manager === 'yarn') {
    const classic =
      packageJson.packageManager?.startsWith('yarn@1') ?? !has('.yarnrc.yml')
    return ['yarn', ['install', classic ? '--frozen-lockfile' : '--immutable']]
  }

  return has('package-lock.json') ? ['npm', ['ci']] : ['npm', ['install']]
}

const UMBRELLA_SCRIPTS = ['check', 'validate', 'ci']

/** One warning naming the umbrella scripts `verify: perfekt ci` replaces, if any are left. */
export const getWarnings = (packageJson: PackageJson): string[] => {
  const leftover = UMBRELLA_SCRIPTS.filter(
    (name) => packageJson.scripts?.[name],
  )

  return leftover.length === 0
    ? []
    : [
        `package.json still has ${leftover.map((name) => `a \`${name}\``).join(' and ')} script: replace it with \`"verify": "perfekt ci"\` (perfekt setup scripts adds it)`,
      ]
}

const BASE_CANDIDATES = ['origin/main', 'origin/master', 'main', 'master']

/** The commits a pull request would add: everything since the base branch, if one is found. */
export const getBase = (
  dir: string,
  base?: string,
  run = exec,
): string | undefined => {
  if (base) return base

  const head = run(
    'git',
    ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'],
    dir,
  )
  if (head.status === 0) return head.output.trim()

  return BASE_CANDIDATES.find(
    (ref) =>
      run('git', ['rev-parse', '--verify', '--quiet', ref], dir).status === 0,
  )
}

const SEPARATOR = '\u0000'

const readCommitMessages = (dir: string, base: string, run = exec) => {
  const result = run(
    'git',
    ['log', '--no-merges', '--format=%B%x00', `${base}..HEAD`],
    dir,
  )

  if (result.status !== 0) {
    throw new Error(`Couldn't read the commits since ${base}`)
  }

  return result.output
    .split(SEPARATOR)
    .map((message) => message.trim())
    .filter(Boolean)
}

/** One report per message that breaks the shared rules. */
const lintMessages = (messages: string[]) =>
  messages.flatMap((message) => {
    const result = lintMessage(message)

    return result.valid ? [] : [formatLint(message, result)]
  })

const time = async <T>(work: () => T | Promise<T>) => {
  const start = Date.now()
  const value = await work()

  return { value, ms: Date.now() - start }
}

const tail = (output: string, lines = 60) =>
  output.trimEnd().split('\n').slice(-lines).join('\n')

type StepResult = Omit<CiStep, 'name'>
type Step = [name: string, work: () => Promise<StepResult>]

const failed = (step: CiStep) => step.status === 'failed'

/** A step runs only while no step before it failed; after a failure it is `not run`. */
const runStep = async (
  done: CiStep[],
  name: string,
  work: () => Promise<StepResult>,
): Promise<CiStep[]> => [
  ...done,
  done.some(failed)
    ? { name, status: 'not run', ms: 0 }
    : { name, ...(await work()) },
]

/**
 * Runs the steps in order and stops at the first failure, like a CI job. A step leaves out the
 * `detail` and `output` it doesn't have, because `--json` prints a key set to undefined as null.
 */
export const runSteps = async (
  dir: string,
  options: CiOptions,
  run = exec,
): Promise<CiStep[]> => {
  const packageJson = readPackageJson(dir)
  const [installCommand, installArgs] = getInstallCommand(dir, packageJson)

  const command = async (
    program: string,
    args: string[],
    detail?: string,
  ): Promise<StepResult> => {
    const result = await time(() => run(program, args, dir))
    return {
      status: result.value.status === 0 ? 'passed' : 'failed',
      ms: result.ms,
      ...(detail === undefined ? {} : { detail }),
      ...(result.value.status === 0
        ? {}
        : { output: tail(result.value.output) }),
    }
  }

  const commits = async (): Promise<StepResult> => {
    const base = options.title ? undefined : getBase(dir, options.base, run)
    if (!options.title && !base) {
      return { status: 'skipped', ms: 0, detail: 'no base branch, pass --base' }
    }
    const linted = await time(async () => {
      try {
        const messages = base
          ? readCommitMessages(dir, base, run)
          : [options.title ?? '']

        return {
          count: messages.length,
          problems: lintMessages(messages),
        }
      } catch (error) {
        return {
          count: undefined,
          problems: [error instanceof Error ? error.message : String(error)],
        }
      }
    })
    return {
      status: linted.value.problems.length === 0 ? 'passed' : 'failed',
      ms: linted.ms,
      ...(options.title
        ? { detail: 'pull request title' }
        : linted.value.count === undefined
          ? {}
          : {
              detail: `${linted.value.count} commit${linted.value.count === 1 ? '' : 's'}`,
            }),
      ...(linted.value.problems.length === 0
        ? {}
        : { output: linted.value.problems.join('\n') }),
    }
  }

  const steps: Step[] = [
    [
      'install',
      () =>
        command(
          installCommand,
          installArgs,
          [installCommand, ...installArgs].join(' '),
        ),
    ],
    ['commits', commits],
    ...CI_SCRIPTS.map(
      (name): Step => [
        name,
        async () =>
          packageJson.scripts?.[name]
            ? command(installCommand, ['run', name])
            : { status: 'skipped', ms: 0, detail: 'no script' },
      ],
    ),
  ]

  return steps.reduce<Promise<CiStep[]>>(
    async (previous, [name, work]) => runStep(await previous, name, work),
    Promise.resolve([]),
  )
}

/** The result of a run: it succeeds when no step failed. */
const finish = (
  dir: string,
  steps: CiStep[],
  warnings: string[] = [],
): CiResult => ({
  success: !steps.some(failed),
  dir,
  steps,
  warnings: [...warnings, ...getWarnings(readPackageJson(dir))],
})

/** One warning when the repo has changes a clean checkout of HEAD doesn't; also when git can't tell. */
const getLeftOut = (repo: string, run: Exec): string[] => {
  const changes = run(
    'git',
    ['status', '--porcelain', '--untracked-files=normal'],
    repo,
  )

  return changes.status === 0 && changes.output.trim() === ''
    ? []
    : [
        'Uncommitted changes were left out: this ran on a clean checkout of HEAD. Commit them first, or pass --dirty to include them',
      ]
}

/**
 * Runs the CI steps on a clean checkout of HEAD in a temporary git worktree, so uncommitted
 * files can't make it pass (a warning says when it left some out), or in place with `dirty`.
 */
export const ci = async (
  options: CiOptions,
  cwd = process.cwd(),
  run = exec,
): Promise<CiResult> => {
  const root = run('git', ['rev-parse', '--show-toplevel'], cwd)
  if (root.status !== 0) throw new Error('perfekt ci runs inside a git repo')
  const repo = root.output.trim()
  // git prints the real path, so a symlinked cwd would lead back out of the clean checkout.
  const relative = path.relative(repo, fs.realpathSync(cwd))

  if (options.dirty) {
    return finish(cwd, await runSteps(cwd, options, run))
  }

  // Read before the clean checkout exists: a TMPDIR inside the repo would count it as a change.
  const leftOut = getLeftOut(repo, run)
  const worktree = fs.mkdtempSync(path.join(os.tmpdir(), 'perfekt-ci-'))
  const added = run(
    'git',
    ['worktree', 'add', '--detach', worktree, 'HEAD'],
    repo,
  )
  if (added.status !== 0) {
    fs.rmSync(worktree, { recursive: true, force: true })
    throw new Error(`Couldn't create a clean checkout: ${added.output.trim()}`)
  }

  try {
    const dir = path.join(worktree, relative)
    return finish(dir, await runSteps(dir, options, run), leftOut)
  } finally {
    run('git', ['worktree', 'remove', '--force', worktree], repo)
  }
}
