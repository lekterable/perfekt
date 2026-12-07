import { execFile } from '../misc/exec'
import { getVersionCommand } from './get-package-manager'

const updateVersion = (version: string) => {
  const [command, args] = getVersionCommand(version)

  return execFile(command, args)
}

export default updateVersion
