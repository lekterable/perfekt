import { execFile } from '~utils/misc/exec'
import { getReleaseFiles } from '~utils/npm/get-package-manager'
import Commit, { isReleaseCommit } from './commit'

type ReleaseBoundary = {
  ref: string
  version: string
}

class Git {
  release(version: string, tagMessage: string) {
    this.add(getReleaseFiles())
    this.commit(`chore(release): ${version}`)
    this.tag(version, tagMessage)
  }

  add(files: string[]) {
    execFile('git', ['add', '--', ...files])
  }

  commit(message: string) {
    execFile('git', ['commit', '--no-verify', '-m', message])
  }

  tag(tag: string, message: string) {
    execFile('git', ['tag', '-a', tag, '-m', message])
  }

  get isClean() {
    const status = execFile('git', ['status', '--porcelain']).toString().trim()

    return status.length === 0
  }

  get latestTag() {
    try {
      return (
        execFile('git', ['describe', '--tags', '--abbrev=0'])
          .toString()
          .trimEnd()
          .replace('\n', '') || undefined
      )
    } catch {
      return undefined
    }
  }

  /** The newest `chore(release): <version>` commit; release-scoped chores with another subject are skipped. */
  get latestReleaseCommit() {
    return execFile('git', [
      'log',
      '--format=%H %s',
      '--grep=^chore(release): ',
    ])
      .toString()
      .split('\n')
      .filter(Boolean)
      .map((line) => new Commit(line))
      .find(isReleaseCommit)
  }

  /** The newer of the latest tag and the latest release commit: the commit wins only when the tag is behind it. */
  get latestRelease(): ReleaseBoundary | undefined {
    const tag = this.latestTag
    const commit = this.latestReleaseCommit
    const fromTag = tag ? { ref: tag, version: tag } : undefined
    const fromCommit = commit
      ? { ref: commit.hash, version: commit.message }
      : undefined

    if (!tag || !commit) return fromTag ?? fromCommit

    return this.#isBehind(tag, commit.hash) ? fromCommit : fromTag
  }

  #isBehind(tag: string, hash: string) {
    const tagCommit = execFile('git', ['rev-list', '-n', '1', tag])
      .toString()
      .trim()

    if (!tagCommit || tagCommit === hash) return false

    try {
      execFile('git', ['merge-base', '--is-ancestor', tagCommit, hash])
      return true
    } catch {
      return false
    }
  }

  getUnreleasedCommits() {
    const latestRelease = this.latestRelease

    if (!latestRelease) {
      throw new Error(
        "Couldn't get unreleased commits without an existing tag or release commit.",
      )
    }

    return this.getCommits(latestRelease.ref)
  }

  getCommits(from?: string) {
    // %x1e ends each commit, so a body can span lines
    const args = [
      'log',
      '--format=%H %s%n%b%x1e',
      ...(from ? [`${from}..`] : []),
    ]
    const log = execFile('git', args)

    if (!log) {
      const detail = from ? ` since \`${from}\`` : ''
      const message = `Couldn't find any commits${detail}.`

      throw new Error(message)
    }

    const records = log
      .toString()
      .split('\x1e')
      .map((record) => record.trim())
      .filter(Boolean)

    return records.map((record) => {
      const [subject = '', ...body] = record.split('\n')

      return new Commit(subject, body.join('\n'))
    })
  }
}

export default Git
