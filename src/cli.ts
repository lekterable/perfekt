import fs from 'node:fs'
import path from 'node:path'
import { isatty } from 'node:tty'
import { Command, CommanderError } from 'commander'
import type {
  ChangelogOptions,
  ChangelogResult,
  ReleaseOptions,
  ReleaseResult,
  SetupCiOptions,
  SetupCiResult,
  SetupCommitsOptions,
  SetupCommitsResult,
  SetupHooksOptions,
  SetupHooksResult,
  SetupLintResult,
  SetupScriptsOptions,
  SetupScriptsResult,
} from '~types'
import { Config, Perfekt } from './core'
import { type CiResult, type CiStep, ci } from './core/ci'
import { CI_WORKFLOW_PATH, SQUASH_MERGE_NOTE } from './core/commits'
import { loadConfig } from './core/config/load'
import initialize from './core/initialize'
import { cleanMessage, formatLint, lintMessage } from './core/lint'
import setupCi from './core/setup-ci'
import setupCommits from './core/setup-commits'
import setupHooks from './core/setup-hooks'
import setupLint from './core/setup-lint'
import setupScripts from './core/setup-scripts'

type ChangelogCommandOptions = ChangelogOptions & { json?: boolean }
type ReleaseCommandOptions = ReleaseOptions & { json?: boolean }

type PerfektCLI = {
  init: () => Promise<string>
  setupCi: (options: SetupCiOptions) => Promise<SetupCiResult>
  setupCommits: (options: SetupCommitsOptions) => Promise<SetupCommitsResult>
  setupHooks: (options: SetupHooksOptions) => SetupHooksResult
  setupLint: (options: { force?: boolean }) => SetupLintResult
  setupScripts: (options: SetupScriptsOptions) => SetupScriptsResult
  changelog: (
    version: string | undefined,
    options: Partial<ChangelogOptions>,
    output?: 'default' | 'silent',
  ) => Promise<ChangelogResult>
  release: (version: string, options: ReleaseOptions) => Promise<ReleaseResult>
}

type JsonResponse =
  | {
      success: true
      command: 'changelog'
      write: boolean
      version: string | undefined
      latestTag: string | undefined
      from: string | undefined
      root: boolean
      commitCount: number
      commits: ChangelogResult['commits']
      groups: ChangelogResult['groups']
      markdown: string
    }
  | {
      success: true
      command: 'setup'
      files: SetupCommitsResult['files']
      defaultBranch?: SetupCommitsResult['defaultBranch']
      editsOnly?: SetupCommitsResult['editsOnly']
      hooksPath?: SetupHooksResult['hooksPath']
      clonesNeed?: SetupHooksResult['clonesNeed']
      installCommand?: SetupLintResult['installCommand']
      scripts?: SetupScriptsResult['scripts']
    }
  | {
      success: true
      command: 'release'
      dryRun: boolean
      requestedVersion: string
      resolvedVersion: string
      resolvedBump: ReleaseResult['resolvedBump']
      packageManager: ReleaseResult['packageManager']
      currentVersion: string
      latestTag: string | undefined
      from: string | undefined
      files: string[]
      git: ReleaseResult['git']
      commitCount: number
      commits: ReleaseResult['commits']
      groups: ReleaseResult['groups']
      changelog: ReleaseResult['changelog']
    }
  | {
      success: boolean
      command: 'ci'
      dir: string
      steps: CiStep[]
      warnings: string[]
    }
  | {
      success: boolean
      command: 'lint'
      input: string
      ignored: boolean
      errors: string[]
      warnings: string[]
    }
  | {
      success: false
      command:
        | 'changelog'
        | 'release'
        | 'init'
        | 'setup'
        | 'ci'
        | 'lint'
        | 'unknown'
      error: {
        code: string
        message: string
      }
    }

const ownPackageJsonPath = path.resolve(__dirname, '../package.json')

export const readPackageVersion = (packageJsonPath = ownPackageJsonPath) =>
  (JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as { version: string })
    .version

// setup lint adds the Biome version perfekt itself is built and tested with.
const readLintVersions = () => {
  const packageJson = JSON.parse(fs.readFileSync(ownPackageJsonPath, 'utf8'))

  return {
    biome: packageJson.devDependencies['@biomejs/biome'],
    perfekt: packageJson.version,
  }
}

export const createPerfekt = (overrides = loadConfig()) => {
  const { config } = new Config(overrides)

  return new Perfekt(config)
}

// Only changelog and release read the config, so the other commands work with a broken one.
const createCommands = (): PerfektCLI => ({
  init: initialize,
  setupCi,
  setupCommits,
  setupHooks,
  setupLint: (options) =>
    setupLint({ ...options, versions: readLintVersions() }),
  setupScripts,
  changelog: (...args) => createPerfekt().changelog(...args),
  release: (...args) => createPerfekt().release(...args),
})

// JSON output keeps every key: a value perfekt leaves undefined prints as null.
const keepUndefinedKeys = (_key: string, value: unknown) => value ?? null

const writeJson = (response: JsonResponse) =>
  process.stdout.write(`${JSON.stringify(response, keepUndefinedKeys, 2)}\n`)

type DetailRow = [label: string, value: string]

const formatDetailBlock = (
  title: string,
  rows: DetailRow[],
  writer: typeof process.stdout.write = process.stdout.write.bind(
    process.stdout,
  ),
) => {
  const labels = rows.map(([label]) => `${label}:`)
  const width = Math.max(...labels.map((label) => label.length))
  const lines = [
    title,
    '',
    ...rows.map(([label, value]) => `  ${`${label}:`.padEnd(width)}  ${value}`),
  ]

  writer(`${lines.join('\n')}\n`)
}

const printSetupCiSummary = (result: SetupCiResult) => {
  formatDetailBlock('🚦 CI setup', [
    ...result.files.map(
      (file): DetailRow => [
        file.status === 'written' ? 'Written' : 'Skipped',
        file.path,
      ],
    ),
    ['Default branch', result.defaultBranch ?? 'not detected'],
  ])

  const kept = result.files
    .filter((file) => file.status === 'skipped')
    .map((file) => file.path)
  const keptCi = kept.includes(CI_WORKFLOW_PATH)
  const keptCaller = kept.some((file) => file !== CI_WORKFLOW_PATH)
  const wrote = result.files.some((file) => file.status === 'written')
  // Worded for one or more other callers, since every one is listed above
  const runsMoreThanOnce =
    'so CI then runs more than once: keep only one caller.'
  const note =
    kept.length === 0
      ? 'It runs on pull requests only and skips drafts: open them as drafts and mark them ready once.'
      : wrote
        ? `Wrote ${CI_WORKFLOW_PATH}, but the skipped workflows above already call the shared CI, ${runsMoreThanOnce}`
        : !keptCaller
          ? 'Kept the existing workflow: pass --force to overwrite it.'
          : keptCi
            ? `Kept them all, since the shared CI is already called. --force overwrites ${CI_WORKFLOW_PATH}, ${runsMoreThanOnce}`
            : `Kept the workflows above, since they already call the shared CI. --force writes ${CI_WORKFLOW_PATH} too, ${runsMoreThanOnce}`

  process.stdout.write(`\n  ${note}\n`)
}

const printSetupCommitsSummary = (result: SetupCommitsResult) => {
  const written = result.files
    .filter((file) => file.status === 'written')
    .map((file) => file.path)
  const skipped = result.files
    .filter((file) => file.status === 'skipped')
    .map((file) => file.path)

  formatDetailBlock('🌱 Commit linting setup', [
    ['Written', written.join(', ') || 'none'],
    ['Skipped', skipped.join(', ') || 'none'],
    ['Default branch', result.defaultBranch ?? 'not detected'],
  ])

  if (result.editsOnly) {
    process.stdout.write(
      '\n  It lints title edits only, since the shared CI lints the title on every run.\n',
    )
  }

  process.stdout.write(`\n  ${SQUASH_MERGE_NOTE}\n`)
}

const printSetupHooksSummary = (result: SetupHooksResult) => {
  formatDetailBlock('🪝 Commit hook setup', [
    ...result.files.map(
      (file): DetailRow => [
        file.status === 'written' ? 'Written' : 'Skipped',
        file.path,
      ],
    ),
    ['Hooks path', result.hooksPath ?? 'unchanged'],
  ])

  if (result.clonesNeed) {
    process.stdout.write(
      `\n  Other clones need \`${result.clonesNeed}\`; add it to your prepare script.\n`,
    )
  }
}

const printSetupLintSummary = (result: SetupLintResult) => {
  formatDetailBlock(
    '🧹 Code lint setup',
    result.files.map(
      (file): DetailRow => [
        file.status === 'written' ? 'Written' : 'Skipped',
        file.path,
      ],
    ),
  )

  if (result.installCommand) {
    process.stdout.write(
      `\n  Run \`${result.installCommand}\` to install Biome and perfekt.\n`,
    )
  }
}

const printSetupScriptsSummary = (result: SetupScriptsResult) => {
  formatDetailBlock('📜 Package scripts setup', [
    ...result.files.map(
      (file): DetailRow => [
        file.status === 'written' ? 'Written' : 'Skipped',
        file.path,
      ],
    ),
    ['Scripts', result.scripts.join(', ') || 'none added'],
  ])
}

const STEP_ICONS = { passed: '✓', failed: '✗', skipped: '–', 'not run': '·' }

const printCiSummary = (result: CiResult) => {
  const width = Math.max(...result.steps.map((step) => step.name.length))
  const lines = result.steps.map((step) => {
    const time = step.ms > 0 ? ` ${(step.ms / 1000).toFixed(1)}s` : ''
    const detail = step.detail ? `  ${step.detail}` : ''

    return `  ${STEP_ICONS[step.status]} ${step.name.padEnd(width)}${time}${detail}`
  })
  const failed = result.steps.find((step) => step.status === 'failed')

  process.stdout.write(
    `${result.success ? '✅ CI passed' : '❌ CI failed'}\n\n${lines.join('\n')}\n`,
  )
  if (failed?.output) process.stdout.write(`\n${failed.output}\n`)
  result.warnings.forEach((warning) =>
    process.stderr.write(`\n⚠️  ${warning}\n`),
  )
}

const printReleaseSummary = (result: ReleaseResult) => {
  const title = result.dryRun ? '🧭 Release plan' : '📦 Release summary'

  formatDetailBlock(title, [
    ['Version', `${result.currentVersion} -> ${result.resolvedVersion}`],
    ['Package manager', result.packageManager],
    ['From', result.from ?? 'root'],
    ['Files', result.files.join(', ')],
    ['Commit', result.git.commitMessage],
    ['Tag', result.git.tag],
    ['Commits included', String(result.commitCount)],
  ])
}

const capitalize = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1)

const printCliError = (
  command: ReturnType<typeof getCommandName>,
  error: unknown,
) => {
  const message = error instanceof Error ? error.message : String(error)
  const title =
    command === 'unknown'
      ? '⛔️ Command failed'
      : `⛔️ ${capitalize(command)} failed`

  formatDetailBlock(
    title,
    [['Reason', message]],
    process.stderr.write.bind(process.stderr),
  )
}

const createChangelogResponse = (result: ChangelogResult): JsonResponse => ({
  success: true,
  command: 'changelog',
  write: result.write,
  version: result.version,
  latestTag: result.latestTag,
  from: result.from,
  root: result.root,
  commitCount: result.commitCount,
  commits: result.commits,
  groups: result.groups,
  markdown: result.markdown,
})

const createSetupResponse = (
  result: Partial<
    SetupCommitsResult & SetupHooksResult & SetupLintResult & SetupScriptsResult
  > &
    Pick<SetupCommitsResult, 'files'>,
): JsonResponse => ({ success: true, command: 'setup', ...result })

const createReleaseResponse = (result: ReleaseResult): JsonResponse => ({
  success: true,
  command: 'release',
  dryRun: result.dryRun,
  requestedVersion: result.requestedVersion,
  resolvedVersion: result.resolvedVersion,
  resolvedBump: result.resolvedBump,
  packageManager: result.packageManager,
  currentVersion: result.currentVersion,
  latestTag: result.latestTag,
  from: result.from,
  files: result.files,
  git: result.git,
  commitCount: result.commitCount,
  commits: result.commits,
  groups: result.groups,
  changelog: result.changelog,
})

export const getCommandName = (
  argv = process.argv,
): 'changelog' | 'release' | 'init' | 'setup' | 'ci' | 'lint' | 'unknown' => {
  const command = argv[2]

  if (
    command === 'changelog' ||
    command === 'release' ||
    command === 'init' ||
    command === 'setup' ||
    command === 'ci' ||
    command === 'lint'
  ) {
    return command
  }

  return 'unknown'
}

export const getErrorCode = (error: unknown) => {
  if (error instanceof CommanderError) return 'INVALID_COMMAND'

  const message = error instanceof Error ? error.message : String(error)

  if (message.startsWith('Invalid perfekt config')) return 'INVALID_CONFIG'
  if (message.includes("doesn't look right")) return 'INVALID_VERSION'
  if (message.includes("couldn't be bumped")) return 'INVALID_VERSION'
  if (message.includes('No unreleased commits')) return 'NO_UNRELEASED_COMMITS'
  if (message.includes("Couldn't determine a version bump")) {
    return 'INVALID_COMMIT_TYPES'
  }
  if (message.includes('Working tree must be clean')) {
    return 'DIRTY_WORKTREE'
  }

  if (message.includes("Couldn't get unreleased commits")) {
    return 'MISSING_RELEASE_TAG'
  }

  return 'UNKNOWN_ERROR'
}

export const createProgram = (
  perfekt: PerfektCLI,
  version: string,
  jsonOutput = false,
) => {
  const program = new Command()

  program.exitOverride()
  program.configureOutput(
    jsonOutput
      ? {
          writeErr: () => undefined,
          writeOut: () => undefined,
        }
      : {
          // printCliError reports errors; help for a missing subcommand still prints
          outputError: () => undefined,
        },
  )

  program
    .name('perfekt')
    .version(version, '-v, --version')
    // setup's own --force and --json must not swallow its subcommands' flags
    .enablePositionalOptions()

  program
    .command('init')
    .description('write an empty perfekt.json config')
    .action(async () => {
      const written = await perfekt.init()
      process.stdout.write(`🌱 Wrote ${written}\n`)
    })

  const [major = '0'] = version.split('.')

  const setup = program
    .command('setup')
    .description(
      'add the CI and PR title workflows, the commit hook, the shared Biome config and the standard scripts',
    )
    .option('--force', 'overwrite existing files')
    .option('--json', 'print the command result as JSON')
    .addHelpText(
      'after',
      `
Runs setup ci, commits, hooks, lint and scripts in that order, so the PR title
workflow sees the CI caller. Leaves existing files alone unless --force, which also writes ci.yml
next to another workflow that calls the shared CI (keep only one caller). Exits 0, or 1 on an error.

Examples:
  perfekt setup                       # in a new repo
  perfekt setup --force               # rewrite every file it owns
  perfekt setup --json                # { success, command, files, defaultBranch, editsOnly, hooksPath, clonesNeed, installCommand, scripts }`,
    )
    .action(async (options: { force?: boolean; json?: boolean }) => {
      const force = Boolean(options.force)
      // CI first, so the PR title workflow sees it and only lints later title edits
      const ciWorkflow = await perfekt.setupCi({ force })
      const commits = await perfekt.setupCommits({ force })
      const hooks = perfekt.setupHooks({ force, major })
      const lint = perfekt.setupLint({ force })
      const scripts = perfekt.setupScripts({ force })

      if (options.json) {
        writeJson(
          createSetupResponse({
            ...ciWorkflow,
            ...commits,
            ...hooks,
            ...lint,
            ...scripts,
            files: [
              ...ciWorkflow.files,
              ...commits.files,
              ...hooks.files,
              ...lint.files,
              ...scripts.files,
            ],
          }),
        )
        return
      }

      printSetupCiSummary(ciWorkflow)
      process.stdout.write('\n')
      printSetupCommitsSummary(commits)
      process.stdout.write('\n')
      printSetupHooksSummary(hooks)
      process.stdout.write('\n')
      printSetupLintSummary(lint)
      process.stdout.write('\n')
      printSetupScriptsSummary(scripts)
    })

  setup
    .command('ci')
    .description(
      "add a GitHub Action that runs perfekt's shared CI on pull requests that are ready for review",
    )
    .option(
      '--force',
      'write ci.yml even if it exists or another workflow calls the shared CI (then CI runs more than once)',
    )
    .option('--json', 'print the command result as JSON')
    .addHelpText(
      'after',
      `
Writes .github/workflows/ci.yml, calling lekterable/perfekt/.github/workflows/ci.yml@master,
which needs a packageManager field in package.json. Leaves an existing ci.yml, or any
workflow that already calls the shared CI, alone unless --force. Exits 0, or 1 on an error.
Run it before setup commits, so the PR title workflow lints title edits only. In the files
list, a skipped ci.yml is what --force overwrites, and any other skipped path already calls
the shared CI, so --force writes ci.yml beside it and CI then runs more than once.

Examples:
  perfekt setup ci
  perfekt setup ci --force            # write ci.yml even if a workflow is kept
  perfekt setup ci --json             # { success, command, files, defaultBranch }`,
    )
    .action(async (options: SetupCiOptions & { json?: boolean }) => {
      const result = await perfekt.setupCi({ force: Boolean(options.force) })

      if (options.json) {
        writeJson(createSetupResponse(result))
        return
      }

      printSetupCiSummary(result)
    })

  setup
    .command('commits')
    .description(
      'add a GitHub Action that lints pull request titles with perfekt lint',
    )
    .option('--force', 'overwrite an existing workflow')
    .option('--json', 'print the command result as JSON')
    .addHelpText(
      'after',
      `
Writes .github/workflows/commitlint.yml. It lints title edits only (types: [edited]) when a
workflow in .github/workflows calls perfekt's shared CI (a YAML comment doesn't count),
which lints the title on every run, and [opened, edited, reopened] otherwise. Leaves an
existing commitlint.yml alone unless --force. Exits 0, or 1 on an error.

Examples:
  perfekt setup commits
  perfekt setup commits --force       # narrow an existing workflow after setup ci
  perfekt setup commits --json        # { success, command, files, defaultBranch, editsOnly }`,
    )
    .action(async (options: SetupCommitsOptions & { json?: boolean }) => {
      const { json = false, ...setupOptions } = options
      const result = await perfekt.setupCommits({
        force: Boolean(setupOptions.force),
      })

      if (json) {
        writeJson(createSetupResponse(result))
        return
      }

      printSetupCommitsSummary(result)
    })

  setup
    .command('hooks')
    .description(
      'add a commit-msg hook that lints each commit with perfekt lint',
    )
    .option('--force', 'overwrite an existing hook')
    .option('--json', 'print the command result as JSON')
    .action((options: { force?: boolean; json?: boolean }) => {
      const result = perfekt.setupHooks({
        force: Boolean(options.force),
        major,
      })

      if (options.json) {
        writeJson(createSetupResponse(result))
        return
      }

      printSetupHooksSummary(result)
    })

  setup
    .command('lint')
    .description(
      'lint and format code with the shared Biome config: write biome.json and add Biome',
    )
    .option('--force', 'overwrite an existing Biome config')
    .option('--json', 'print the command result as JSON')
    .action((options: { force?: boolean; json?: boolean }) => {
      const result = perfekt.setupLint({ force: Boolean(options.force) })

      if (options.json) {
        writeJson(createSetupResponse(result))
        return
      }

      printSetupLintSummary(result)
    })

  setup
    .command('scripts')
    .description(
      'add the standard lint, format, typecheck and verify scripts to package.json where missing',
    )
    .option('--force', 'overwrite those scripts')
    .option('--json', 'print the command result as JSON')
    .action((options: { force?: boolean; json?: boolean }) => {
      const result = perfekt.setupScripts({ force: Boolean(options.force) })

      if (options.json) {
        writeJson(createSetupResponse(result))
        return
      }

      printSetupScriptsSummary(result)
    })

  program
    .command('changelog [version]')
    .description('generate package changelog')
    .option('--write', 'write output to the file')
    .option('--json', 'print the command result as JSON')
    .option('--root', 'generate changelog for the entire history')
    .option(
      '--from <commit>',
      'SHA of the last commit which will NOT be included in this changelog',
    )
    .action(async (nextVersion, options: ChangelogCommandOptions) => {
      const { json = false, ...changelogOptions } = options
      const result = await perfekt.changelog(
        nextVersion,
        changelogOptions,
        json ? 'silent' : 'default',
      )

      if (json) {
        writeJson(createChangelogResponse(result))
      }
    })

  program
    .command('release <version>')
    .description('execute a new release')
    .option('--dry-run', 'preview the release without changing files or git')
    .option('--json', 'print the command result as JSON')
    .option(
      '--from <commit>',
      'SHA of the last commit which will NOT be included in this release',
    )
    .action(async (nextVersion, options: ReleaseCommandOptions) => {
      const { json = false, ...releaseOptions } = options
      const result = await perfekt.release(nextVersion, releaseOptions)

      if (json) {
        writeJson(createReleaseResponse(result))
        return
      }

      printReleaseSummary(result)
    })

  program
    .command('ci')
    .description(
      'run the shared CI steps on a clean checkout of HEAD: install, commits, lint, typecheck, test, build',
    )
    .option('--dirty', 'run in this folder, uncommitted changes included')
    .option(
      '--title <title>',
      'lint this pull request title instead of the branch commits',
    )
    .option(
      '--base <ref>',
      'lint the commits since this ref (default: origin/HEAD, else origin/main, origin/master, main or master)',
    )
    .option('--json', 'print the command result as JSON')
    .addHelpText(
      'after',
      `
Stops at the first failing step, prints the end of its output and exits 1.
Warns when it left uncommitted changes out; commit them or pass --dirty.

Examples:
  perfekt ci                          # before opening a pull request
  perfekt ci --dirty                  # include uncommitted changes
  perfekt ci --title "feat: add x"    # lint the PR title, not the commits
  perfekt ci --json                   # steps, timings and failure output`,
    )
    .action(
      async (options: {
        dirty?: boolean
        title?: string
        base?: string
        json?: boolean
      }) => {
        const { json = false, ...ciOptions } = options
        const result = await ci(ciOptions)

        if (json) writeJson({ command: 'ci', ...result })
        else printCiSummary(result)

        if (!result.success) process.exitCode = 1
      },
    )

  program
    .command('lint [message]')
    .description(
      'lint a commit message or pull request title with the shared rules (reads stdin without a message)',
    )
    .option(
      '--edit <file>',
      'lint the message in this file, as a commit-msg hook passes it',
    )
    .option('--json', 'print the command result as JSON')
    .addHelpText(
      'after',
      `
Exits 1 when the message breaks a rule; warnings print but pass.

Examples:
  perfekt lint "feat(cli): add x"
  git log -1 --format=%B | perfekt lint
  perfekt lint --edit "$1"          # in a git commit-msg hook`,
    )
    .action(
      async (
        message: string | undefined,
        options: { edit?: string; json?: boolean },
      ) => {
        if (message !== undefined && options.edit) {
          throw new Error('Pass a message or --edit <file>, not both')
        }
        // isatty, not process.stdin.isTTY: touching process.stdin makes fd 0 non-blocking, so
        // reading a slow pipe would fail with EAGAIN.
        if (message === undefined && !options.edit && isatty(0)) {
          throw new Error(
            'Pass a message, --edit <file>, or pipe the message in',
          )
        }

        // Only a commit message file carries git's comments and the `git commit -v` diff.
        const input = options.edit
          ? cleanMessage(fs.readFileSync(options.edit, 'utf8'))
          : (message ?? fs.readFileSync(0, 'utf8')).replace(/\n+$/, '')
        const result = lintMessage(input)

        if (options.json) {
          writeJson({
            success: result.valid,
            command: 'lint',
            input,
            ignored: result.ignored,
            errors: result.errors,
            warnings: result.warnings,
          })
        } else if (result.errors.length + result.warnings.length > 0) {
          const report = formatLint(input, result)
          if (result.valid) process.stdout.write(`${report}\n`)
          else process.stderr.write(`${report}\n`)
        }

        if (!result.valid) process.exitCode = 1
      },
    )

  return program
}

const isCommanderDisplayExit = (error: unknown): error is CommanderError =>
  error instanceof CommanderError &&
  (error.exitCode === 0 || error.code === 'commander.help')

export const run = async (argv = process.argv) => {
  const version = readPackageVersion()
  const jsonOutput = argv.includes('--json')
  const warn = console.warn

  try {
    if (jsonOutput) {
      console.warn = () => undefined
    }

    await createProgram(createCommands(), version, jsonOutput).parseAsync(argv)
  } catch (error) {
    if (isCommanderDisplayExit(error)) {
      if (error.exitCode) process.exitCode = error.exitCode
      return
    }

    if (!jsonOutput) {
      printCliError(getCommandName(argv), error)
      process.exitCode = error instanceof CommanderError ? error.exitCode : 1
      return
    }

    writeJson({
      success: false,
      command: getCommandName(argv),
      error: {
        code: getErrorCode(error),
        message: error instanceof Error ? error.message : String(error),
      },
    })
    process.exitCode = error instanceof CommanderError ? error.exitCode : 1
  } finally {
    console.warn = warn
  }
}
