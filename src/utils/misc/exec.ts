import { execFileSync } from 'node:child_process'

// Node's 1 MiB default is too small for `git log` with commit bodies on a long range
const defaultOptions = { stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 } as const

export const execFile = (
  command: string,
  args: readonly string[],
): Buffer | string => execFileSync(command, [...args], defaultOptions)
