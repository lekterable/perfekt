import semver from 'semver'
import { NOTE } from './lint'

class Commit {
  #commit: string
  #hash: string
  #message: string
  #isConventional: boolean
  #isBreaking?: boolean
  #type?: string
  #scope?: string

  // `body` is everything after the subject line; a breaking change footer there counts like `!`
  constructor(commit: string, body = '') {
    const match = commit.match(/(?<hash>.{40}) (?<title>.*)/)

    const hash = match?.groups?.hash
    const title = match?.groups?.title

    if (!hash || !title) throw new Error('Received commit is invalid.')

    this.#commit = commit

    const commitDetails = title.match(
      /^(?<type>[\w ]*)(?:\((?<scope>[^()]*)\))?(?<isBreaking>!)?: (?<message>.*)/,
    )

    if (!commitDetails) {
      this.#hash = hash
      this.#message = title
      this.#isConventional = false
      return
    }

    // A match always has the named groups; the optional ones are undefined when absent.
    const groups = commitDetails.groups as {
      type: string
      scope?: string
      isBreaking?: string
      message: string
    }

    this.#hash = hash
    this.#message = groups.message
    this.#isConventional = true
    this.#isBreaking =
      Boolean(groups.isBreaking) ||
      body.split('\n').some((line) => NOTE.test(line))
    this.#type = groups.type
    this.#scope = groups.scope ?? undefined
  }

  get commit() {
    return this.#commit
  }

  get hash() {
    return this.#hash
  }

  get message() {
    return this.#message
  }

  get isConventional() {
    return this.#isConventional
  }

  get isBreaking() {
    return this.#isBreaking
  }

  get type() {
    return this.#type
  }

  get scope() {
    return this.#scope
  }
}

export const isReleaseCommit = (commit: Commit) =>
  commit.type === 'chore' &&
  commit.scope?.toLowerCase() === 'release' &&
  Boolean(semver.valid(commit.message))

export default Commit
