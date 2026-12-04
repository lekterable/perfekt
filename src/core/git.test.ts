import { execFile } from '../utils/misc/exec'
import Git from './git'

vi.mock('../utils/misc/exec')

const execFileMock = vi.mocked(execFile)

const releaseCommit = (version: string) =>
  `60a2d0a9b503d6c8bd0209ac4971dae463c67b34 chore(release): ${version}`

describe('Git', () => {
  let git: Git

  beforeEach(() => {
    git = new Git()
  })

  it('should return `undefined` as the latest tag when git cannot describe one', () => {
    execFileMock.mockImplementationOnce(() => {
      throw new Error('git failed')
    })

    expect(git.latestTag).toBe(undefined)
  })

  it('should ignore a release-scoped chore whose subject is not a semver version', () => {
    execFileMock.mockReturnValueOnce(
      '60a2d0a9b503d6c8bd0209ac4971dae463c67b34 chore(release): prepare next version',
    )

    expect(git.latestReleaseCommit).toBe(undefined)
  })

  it('should find an older release commit behind a newer non-version release chore', () => {
    execFileMock.mockReturnValueOnce(
      [
        '60a2d0a9b503d6c8bd0209ac4971dae463c67b34 chore(release): prepare next version',
        '6b83b6ab0f7d6e2bdf4f1794dc3d3e2df59a7d45 chore(release): 1.0.0',
      ].join('\n'),
    )

    expect(git.latestReleaseCommit?.hash).toBe(
      '6b83b6ab0f7d6e2bdf4f1794dc3d3e2df59a7d45',
    )
  })

  describe('get latestRelease', () => {
    it.each([
      [
        'the tag when there is no release commit',
        ['1.2.0', ''],
        { ref: '1.2.0', version: '1.2.0' },
      ],
      [
        'the release commit when there is no tag',
        ['', releaseCommit('1.1.0')],
        { ref: '60a2d0a9b503d6c8bd0209ac4971dae463c67b34', version: '1.1.0' },
      ],
      [
        'the release commit when it is ahead of the tag',
        [
          '1.0.0',
          releaseCommit('1.1.0'),
          '6b83b6ab0f7d6e2bdf4f1794dc3d3e2df59a7d45',
          '',
        ],
        { ref: '60a2d0a9b503d6c8bd0209ac4971dae463c67b34', version: '1.1.0' },
      ],
      [
        'the tag when it points at the latest release commit',
        [
          '1.1.0',
          releaseCommit('1.1.0'),
          '60a2d0a9b503d6c8bd0209ac4971dae463c67b34',
        ],
        { ref: '1.1.0', version: '1.1.0' },
      ],
      [
        'the tag when the release commit is not ahead of it',
        [
          '1.1.0',
          releaseCommit('1.0.0'),
          '6b83b6ab0f7d6e2bdf4f1794dc3d3e2df59a7d45',
          new Error('not an ancestor'),
        ],
        { ref: '1.1.0', version: '1.1.0' },
      ],
    ])('should return %s', (_label, outputs, expected) => {
      outputs.forEach((output) => {
        if (output instanceof Error) {
          execFileMock.mockImplementationOnce(() => {
            throw output
          })
        } else {
          execFileMock.mockReturnValueOnce(output)
        }
      })

      expect(git.latestRelease).toEqual(expected)
    })
  })

  describe('getCommits', () => {
    it.each([
      [
        undefined,
        ['log', '--format=%H %s%n%b%x1e'],
        "Couldn't find any commits.",
      ],
      [
        '0.1.0',
        ['log', '--format=%H %s%n%b%x1e', '0.1.0..'],
        "Couldn't find any commits since `0.1.0`.",
      ],
    ])('should read commits since %j', (from, args, error) => {
      execFileMock.mockReturnValueOnce(
        'd0e72481e9b9dc2bed8e495b8943d2d90399db32 fix: drop the legacy endpoint\n\nBREAKING CHANGE: /v1 is gone\n\x1e\n73f2ecbf494ed97fcf34fce833014241fe74a6b6 chore(release): 1.2.0\n\x1e\n',
      )

      expect(
        git
          .getCommits(from)
          .map(({ message, isBreaking }) => ({ message, isBreaking })),
      ).toEqual([
        { message: 'drop the legacy endpoint', isBreaking: true },
        { message: '1.2.0', isBreaking: false },
      ])
      expect(execFileMock).toHaveBeenCalledWith('git', args)

      execFileMock.mockReturnValueOnce('')
      expect(() => git.getCommits(from)).toThrow(error)
    })
  })

  it('should not get unreleased commits without a tag or release commit', () => {
    execFileMock.mockReturnValueOnce('').mockReturnValueOnce('')

    expect(() => git.getUnreleasedCommits()).toThrow(
      "Couldn't get unreleased commits without an existing tag or release commit.",
    )
  })
})
