import type fs from 'node:fs'

// The mocks only call back; read-file and write-file treat a missing error as success.
type ReadFileCallback = (
  error: NodeJS.ErrnoException | undefined,
  data: string,
) => void
type WriteFileCallback = (error?: NodeJS.ErrnoException) => void

const toError = (error: unknown) =>
  (error instanceof Error
    ? error
    : new Error(String(error))) as NodeJS.ErrnoException

const asReadFile = (
  stub: (
    fileName: unknown,
    encoding: unknown,
    callback: ReadFileCallback,
  ) => void,
) =>
  // biome-ignore lint/plugin/double-cast: test stub matching overloaded node:fs.readFile signatures
  stub as unknown as typeof fs.readFile

const asWriteFile = (
  stub: (
    fileName: unknown,
    content: unknown,
    encoding: unknown,
    callback: WriteFileCallback,
  ) => void,
) =>
  // biome-ignore lint/plugin/double-cast: test stub matching overloaded node:fs.writeFile signatures
  stub as unknown as typeof fs.writeFile

export const rejectReadFile = (error: unknown) =>
  asReadFile((_fileName, _encoding, callback) => callback(toError(error), ''))

export const resolveReadFile = (content: string) =>
  asReadFile((_fileName, _encoding, callback) => callback(undefined, content))

export const rejectWriteFile = (error: unknown) =>
  asWriteFile((_fileName, _content, _encoding, callback) =>
    callback(toError(error)),
  )

export const resolveWriteFile = () =>
  asWriteFile((_fileName, _content, _encoding, callback) => callback())
