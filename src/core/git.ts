import exec, { execFile } from '~utils/misc/exec'
import { getReleaseFiles } from '~utils/npm/get-package-manager'
import Commit from './commit'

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
    exec(`git add ${files.join(' ')}`)
  }

  commit(message: string) {
    exec(`git commit --no-verify -m '${message}'`)
  }

  tag(tag: string, message: string) {
    execFile('git', ['tag', '-a', tag, '-m', message])
  }

  get isClean() {
    const status = exec('git status --porcelain')?.toString().trim() ?? ''

    return status.length === 0
  }

  get latestTag() {
    try {
      return exec('git describe --tags --abbrev=0')
        ?.toString()
        .trimEnd()
        .replace('\n', '')
    } catch {
      return undefined
    }
  }

  get latestReleaseCommit() {
    const commit = exec(
      'git log --format="%H %s" --grep="^chore(release): " -n 1',
    )
      ?.toString()
      .trimEnd()

    if (!commit) return undefined

    const parsed = new Commit(commit)

    return parsed.scope?.toLowerCase() === 'release' ? parsed : undefined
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
    const tagCommit = exec(`git rev-list -n 1 ${tag}`)?.toString().trim()

    if (!tagCommit || tagCommit === hash) return false

    const isAncestor = exec(
      `if git merge-base --is-ancestor ${tagCommit} ${hash}; then echo true; else echo false; fi`,
    )
      ?.toString()
      .trim()

    return isAncestor === 'true'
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
    const format = '--format="%H %s%n%b%x1e"'
    const query = from ? `git log ${format} ${from}..` : `git log ${format}`
    const log = exec(query)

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
