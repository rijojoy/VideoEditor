const { dirname, join } = require('node:path')
const { pathToFileURL } = require('node:url')

const electronRunAsNodeKey = 'ELECTRON_RUN_AS_NODE'

const createSanitizedEnvironment = (environment) => {
  return Object.fromEntries(
    Object.entries(environment).filter(([key]) => key.toUpperCase() !== electronRunAsNodeKey)
  )
}

const resolveElectronViteCli = (packagePath, packageMetadata) => {
  const cliPath =
    typeof packageMetadata.bin === 'string'
      ? packageMetadata.bin
      : packageMetadata.bin?.['electron-vite']

  if (typeof cliPath !== 'string') {
    throw new Error('electron-vite does not declare an electron-vite executable.')
  }

  return join(dirname(packagePath), cliPath)
}

const createCliArgv = (executable, cliPath, forwardedArguments) => {
  return [executable, cliPath, 'dev', ...forwardedArguments]
}

const run = async (options = {}) => {
  const processObject = options.processObject ?? process
  const packagePath = options.packagePath ?? require.resolve('electron-vite/package.json')
  const packageMetadata = options.packageMetadata ?? require(packagePath)
  const importCli = options.importCli ?? ((specifier) => import(specifier))
  const cliPath = resolveElectronViteCli(packagePath, packageMetadata)
  const forwardedArguments = processObject.argv.slice(2)
  const sanitizedEnvironment = createSanitizedEnvironment(processObject.env)

  for (const key of Object.keys(processObject.env)) {
    if (!(key in sanitizedEnvironment)) {
      delete processObject.env[key]
    }
  }

  processObject.argv = createCliArgv(processObject.execPath, cliPath, forwardedArguments)
  await importCli(pathToFileURL(cliPath).href)
}

const runMain = async (options = {}) => {
  const processObject = options.processObject ?? process
  const reportError = options.reportError ?? console.error
  const runLauncher = options.runLauncher ?? run

  try {
    await runLauncher()
  } catch (error) {
    reportError('Could not start electron-vite.', error)
    processObject.exitCode = 1
  }
}

module.exports = {
  createCliArgv,
  createSanitizedEnvironment,
  resolveElectronViteCli,
  run,
  runMain
}

if (require.main === module) {
  runMain()
}
