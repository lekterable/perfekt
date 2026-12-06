import fs from 'node:fs'
import type { PackageManagerName } from '~types'
import fileExists from '~utils/misc/file-exists'

const packageManagers = {
  npm: {
    lockfile: 'package-lock.json',
    versionCommand: (version: string): [string, string[]] => [
      'npm',
      ['version', version, '--no-git-tag-version'],
    ],
  },
  pnpm: {
    lockfile: 'pnpm-lock.yaml',
    versionCommand: (version: string): [string, string[]] => [
      'pnpm',
      ['version', version, '--no-git-tag-version', '--no-git-checks'],
    ],
  },
  yarn: {
    lockfile: 'yarn.lock',
    versionCommand: (version: string): [string, string[]] => [
      'yarn',
      ['version', '--new-version', version, '--no-git-tag-version'],
    ],
  },
} as const

const packageManagerOrder: PackageManagerName[] = ['npm', 'pnpm', 'yarn']

const isPackageManager = (value: string): value is PackageManagerName =>
  packageManagerOrder.includes(value as PackageManagerName)

const getPackageManagerFromPackageJson = () => {
  if (!fileExists('package.json')) return

  try {
    const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'))

    if (typeof packageJson.packageManager !== 'string') return

    const [packageManager] = packageJson.packageManager.split('@')

    if (isPackageManager(packageManager)) return packageManager
  } catch {
    // An unreadable package.json falls back to the lockfile check.
  }

  return undefined
}

export const getPackageManager = (): PackageManagerName => {
  const packageManager = getPackageManagerFromPackageJson()

  if (packageManager) return packageManager

  const detected = packageManagerOrder.find((manager) =>
    fileExists(packageManagers[manager].lockfile),
  )

  return detected ?? 'npm'
}

export const getReleaseFiles = () => {
  const packageManager = getPackageManager()
  const files = [
    'CHANGELOG.md',
    'package.json',
    packageManagers[packageManager].lockfile,
  ]

  return files.filter(fileExists)
}

export const getVersionCommand = (version: string) =>
  packageManagers[getPackageManager()].versionCommand(version)
