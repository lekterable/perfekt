import { execFile } from './exec'

describe('execFile', () => {
  it('should read output larger than the 1 MiB default buffer', () => {
    const size = 2 * 1024 * 1024
    const output = execFile(process.execPath, [
      '-e',
      `process.stdout.write('x'.repeat(${size}))`,
    ])

    expect(output.length).toBe(size)
  })
})
