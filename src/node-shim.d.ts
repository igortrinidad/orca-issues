// The few Node APIs the worker uses, so the plugin type-checks without installing @types/node.
declare module 'node:fs/promises' {
  export type Dirent = { name: string; isFile(): boolean; isDirectory(): boolean }
  export function readdir(path: string, options: { withFileTypes: true }): Promise<Dirent[]>
  export function readFile(path: string, encoding: 'utf8'): Promise<string>
  export function stat(path: string): Promise<{ size: number; isFile(): boolean }>
}

declare module 'node:path' {
  export const sep: string
  export function join(...parts: string[]): string
  export function relative(from: string, to: string): string
}
