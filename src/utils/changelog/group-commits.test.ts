import {
  createCommit,
  createCommits,
  createConfig,
  summarizeGroupedCommits,
} from '~testing/fixtures'
import groupCommits from './group-commits'

const mockLog = [
  'bffc2f9e8da1c7ac133689bc9cd14494f3be08e3 refactor: extract line generating logic to function and promisify exec',
  'aa805ce71ee103965ce3db46d4f6ed2658efd08d feat: add option to write to local CHANGELOG file',
  'b2f5901922505efbfb6dd684252e8df0cdffeeb2 fix: support other conventions',
  'bffc2f9e8da1c7ac133689bc9cd14494f3be08e3 fix: a bug',
  '4e02179cae1234d7083036024080a3f25fcb52c2 feat: add execute release feature',
  'b2f5901922505efbfb6dd684252e8df0cdffeeb2 tests: add core tests',
  '2ea04355c1e81c5088eeabc6e242fb1ade978524 chore: update dependencies',
]

const defaultSummary = {
  feat: [
    'add option to write to local CHANGELOG file',
    'add execute release feature',
  ],
  fix: ['support other conventions', 'a bug'],
  misc: [
    'extract line generating logic to function and promisify exec',
    'add core tests',
    'update dependencies',
  ],
}

describe('groupCommits', () => {
  it.each([
    [
      'unconventional',
      [
        '8c56a8d694955eb02d665f9e78a95cd076e8fcf5 Add a new feature',
        'acaa27892bc96dd4d4a48f6a732d81a4d9e360fc Fix a bug',
      ],
      ['Add a new feature', 'Fix a bug'],
    ],
    [
      'unknown-type',
      [
        '8c56a8d694955eb02d665f9e78a95cd076e8fcf5 refactor: rewrite some code',
        'aea7f150d13aabaac487253bd26c809121333a17 ci: setup github actions workflow',
      ],
      ['rewrite some code', 'setup github actions workflow'],
    ],
  ])('should group %s commits as misc', (_label, log, misc) => {
    expect(
      summarizeGroupedCommits(groupCommits(createCommits(log), createConfig())),
    ).toEqual([{ misc }])
  })

  it('should group commits by type and skip changelog-scoped ones', () => {
    const grouped = groupCommits(
      [
        ...createCommits(mockLog),
        createCommit(
          '2ea04355c1e81c5088eeabc6e242fb1ade978524 chore(changelog): update CHANGELOG',
        ),
      ],
      createConfig(),
    )

    expect(summarizeGroupedCommits(grouped)).toEqual([defaultSummary])
  })

  it('should start a new group at each release commit', () => {
    const grouped = groupCommits(
      [
        createCommit(
          '73f2ecbf494ed97fcf34fce833014241fe74a6b6 chore(release): 1.2.0',
        ),
        createCommit(
          '86aa5dc18c363514e518b16b6eeb0bb2c5d94617 feat: add release `new` keyword',
        ),
        createCommit(
          'f2191200bf7b6e5eec3d61fcef9eb756e0129cfb chore(release): 0.1.0',
        ),
        ...createCommits(mockLog),
      ],
      createConfig(),
    )

    expect(summarizeGroupedCommits(grouped)).toEqual([
      { feat: ['add release `new` keyword'], release: '1.2.0' },
      { ...defaultSummary, release: '0.1.0' },
    ])
  })

  it('should group release-scoped fixes, features and non-semver chores instead of creating release headings', () => {
    const grouped = groupCommits(
      [
        createCommit(
          'd0d85051e1f3a5c7b9d1e3f5a7c9b1d3e5f7a9c1 fix(release): read breaking footers and any scope in commits',
        ),
        createCommit(
          'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0 feat(release): support dry-run summaries',
        ),
        createCommit(
          'b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1 chore(release): prepare next release notes',
        ),
        createCommit(
          '73f2ecbf494ed97fcf34fce833014241fe74a6b6 chore(release): 1.2.0',
        ),
      ],
      createConfig(),
    )

    expect(summarizeGroupedCommits(grouped)).toEqual([
      {
        fix: ['read breaking footers and any scope in commits'],
        feat: ['support dry-run summaries'],
        misc: ['prepare next release notes'],
      },
      { release: '1.2.0' },
    ])
  })

  it('should separate breaking changes from regular groups', () => {
    const grouped = groupCommits(
      [
        ...createCommits(mockLog),
        createCommit(
          '17feea4af5e339532d680a6ef6e9ec331f8abd2e feat!: add release version bumping',
        ),
      ],
      createConfig(),
    )

    expect(summarizeGroupedCommits(grouped)).toEqual([
      { breaking: ['add release version bumping'], ...defaultSummary },
    ])
  })

  it('should use custom groups and ignored scopes', () => {
    const grouped = groupCommits(
      [
        ...createCommits(mockLog),
        createCommit(
          'abfb3d86c05b3680a6aed505d0f9194f13912878 chore(ignored): update README badges',
        ),
      ],
      createConfig({
        groups: [
          { name: '## Refactors', change: 'patch', types: ['refactor'] },
        ],
        ignoredScopes: ['ignored'],
      }),
    )

    expect(summarizeGroupedCommits(grouped)).toEqual([
      {
        feat: defaultSummary.feat,
        fix: defaultSummary.fix,
        refactor: [
          'extract line generating logic to function and promisify exec',
        ],
        misc: ['add core tests', 'update dependencies'],
      },
    ])
  })
})
