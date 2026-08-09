export interface FfprobePostinstallFileStat {
  isFile(): boolean
  isSymbolicLink(): boolean
}

export interface FfprobePostinstallPathApi {
  readonly sep: string
  basename(path: string): string
  dirname(path: string): string
  isAbsolute(path: string): boolean
  normalize(path: string): string
  relative(from: string, to: string): string
}

export interface PrepareFfprobeBinaryInput {
  readonly binaryPath: string
  readonly platform: NodeJS.Platform
  readonly pathApi: FfprobePostinstallPathApi
  readonly lstat: (path: string) => Promise<FfprobePostinstallFileStat>
  readonly realpath: (path: string) => Promise<string>
  readonly chmod: (path: string, mode: number) => Promise<void>
  readonly access: (path: string, mode: number) => Promise<void>
  readonly executableMode: number
  readonly verifyOnly?: boolean
}

export function prepareFfprobeBinary(input: PrepareFfprobeBinaryInput): Promise<string>
