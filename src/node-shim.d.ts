// The few Node APIs the worker uses, so the plugin type-checks without installing @types/node.
declare module 'node:fs/promises' {
  export type Dirent = { name: string; isFile(): boolean; isDirectory(): boolean }
  export function readdir(path: string, options: { withFileTypes: true }): Promise<Dirent[]>
  export function readFile(path: string, encoding: 'utf8'): Promise<string>
  export function stat(path: string): Promise<{ size: number; isFile(): boolean; isDirectory(): boolean }>
}

declare module 'node:path' {
  export const sep: string
  export function join(...parts: string[]): string
  export function relative(from: string, to: string): string
}

declare module 'node:process' {
  const process: { platform: string }
  export default process
}

declare module 'node:child_process' {
  type Output = { toString(encoding: string): string }
  export function execFile(
    file: string,
    args: string[],
    options: { encoding: 'buffer'; timeout: number; windowsHide: boolean },
    callback: (error: Error | null, stdout: Output) => void
  ): void
}
