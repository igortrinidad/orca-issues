// Scans the focused workspace for `issues/` folders (Matt Pocock's `.scratch/<feature>/issues/`
// and any other `issues/`), parses each markdown issue and answers the panel.
import { execFile } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import process from 'node:process'
import { join, relative, sep } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { parseIssue, resolveGroup, type IssueGroup } from './issues'

const MAX_DEPTH = 6
const MAX_DIRS = 5000
const MAX_ISSUE_FILES = 2000
const MAX_FILE_BYTES = 256 * 1024
// `.scratch` stays: it is where the Matt Pocock skills keep issues.
const SKIPPED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  'target',
  'vendor',
  '.next',
  '.turbo',
  '.venv',
  'venv',
  '__pycache__',
  '.orca'
])

type Workspace = { id: string; name: string; path: string; hostId: string | null }

function toPosix(path: string): string {
  return path.split(sep).join('/')
}

async function wslDistros(): Promise<string[]> {
  if (process.platform !== 'win32') {
    return []
  }
  return new Promise((resolve) => {
    execFile('wsl.exe', ['-l', '-q'], { encoding: 'buffer', timeout: 5000, windowsHide: true }, (error, stdout) => {
      if (error) {
        resolve([])
        return
      }
      // wsl.exe writes UTF-16LE.
      const names = stdout.toString('utf16le').split(/\r?\n/).map((name) => name.replace(/\0/g, '').trim())
      resolve(names.filter((name) => name && !name.startsWith('docker-desktop')))
    })
  })
}

async function isDirectory(path: string): Promise<boolean> {
  return stat(path).then((info) => info.isDirectory(), () => false)
}

/**
 * Where a workspace path lives on this machine. A WSL runtime workspace reports its Linux path
 * (`/home/...`), which Windows reaches through `\\wsl.localhost\<distro>`.
 */
async function localPath(path: string): Promise<string | null> {
  if (process.platform === 'win32' && path.startsWith('/')) {
    for (const distro of await wslDistros()) {
      const unc = `\\\\wsl.localhost\\${distro}${path.replace(/\//g, '\\')}`
      if (await isDirectory(unc)) {
        return unc
      }
    }
    return null
  }
  return (await isDirectory(path)) ? path : null
}

async function focusedWorkspace(orca: OrcaWorkerApi): Promise<Workspace | null> {
  const context = await orca.host.call('workspace.readContext', {})
  if (!context?.workspaceId) {
    return null
  }
  const { workspaces } = await orca.host.call('workspace.list', {})
  const row = workspaces.find((workspace) => workspace.id === context.workspaceId)
  if (row) {
    return { id: row.id, name: row.name, path: row.path, hostId: row.hostId }
  }
  // Workspaces of a runtime host (such as WSL) are not listed; their raw id is `<repo>::<path>`.
  const separator = context.workspaceId.indexOf('::')
  if (separator < 0) {
    return null
  }
  const rawPath = context.workspaceId.slice(separator + 2)
  const name = rawPath.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || context.displayName
  return { id: context.workspaceId, name, path: rawPath, hostId: null }
}

/** Directories named `issues`, breadth-first, skipping build and dependency folders. */
async function findIssueDirs(root: string): Promise<string[]> {
  const found: string[] = []
  let queue = [root]
  let visited = 0
  for (let depth = 0; depth <= MAX_DEPTH && queue.length > 0; depth++) {
    const next: string[] = []
    for (const dir of queue) {
      if (++visited > MAX_DIRS) {
        return found
      }
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
      for (const entry of entries) {
        if (!entry.isDirectory() || SKIPPED_DIRS.has(entry.name)) {
          continue
        }
        const child = join(dir, entry.name)
        if (entry.name.toLowerCase() === 'issues') {
          found.push(child)
        } else {
          next.push(child)
        }
      }
    }
    queue = next
  }
  return found
}

async function readGroup(root: string, issuesDir: string, budget: { files: number }): Promise<IssueGroup | null> {
  const entries = await readdir(issuesDir, { withFileTypes: true }).catch(() => [])
  const files = entries
    .filter((entry) => entry.isFile() && /\.md$/i.test(entry.name) && !/^readme\.md$/i.test(entry.name))
    .map((entry) => entry.name)
  if (files.length === 0) {
    return null
  }
  const parsed = []
  for (const name of files) {
    if (budget.files-- <= 0) {
      break
    }
    const full = join(issuesDir, name)
    const info = await stat(full).catch(() => null)
    if (!info || info.size > MAX_FILE_BYTES) {
      continue
    }
    const text = await readFile(full, 'utf8').catch(() => null)
    if (text !== null) {
      parsed.push(parseIssue(toPosix(relative(root, full)), text))
    }
  }
  const parent = join(issuesDir, '..')
  // A map issue (`labels: [map]`, `0000-mapa.md`) is the group's map, not a ticket.
  const mapIssue = parsed.find((issue) => issue.type === 'map')
  let specPath = mapIssue?.path ?? null
  for (const candidate of ['spec.md', 'map.md', 'prd.md', 'PRD.md']) {
    if (specPath) {
      break
    }
    if (await stat(join(parent, candidate)).then((s) => s.isFile(), () => false)) {
      specPath = toPosix(relative(root, join(parent, candidate)))
    }
  }
  return {
    folder: toPosix(relative(root, parent)) || '.',
    specPath,
    issues: resolveGroup(parsed.filter((issue) => issue !== mapIssue))
  }
}

async function scan(orca: OrcaWorkerApi) {
  const workspace = await focusedWorkspace(orca)
  if (!workspace) {
    return { workspace: null, groups: [], unsupported: null }
  }
  const summary = { id: workspace.id, name: workspace.name }
  // The worker always runs on this machine; an SSH or paired host's files are not on its disk.
  const root = workspace.hostId && workspace.hostId !== 'local' ? null : await localPath(workspace.path)
  if (!root) {
    return { workspace: summary, groups: [], unsupported: 'remote' as const }
  }
  const budget = { files: MAX_ISSUE_FILES }
  const groups: IssueGroup[] = []
  for (const dir of await findIssueDirs(root)) {
    const group = await readGroup(root, dir, budget)
    if (group) {
      groups.push(group)
    }
  }
  groups.sort((a, b) => a.folder.localeCompare(b.folder))
  return { workspace: summary, groups, unsupported: null }
}

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('issues.scan', () => scan(orca))

  orca.panels.handle('issues.open', async ({ workspaceId, path }) => {
    await orca.host.call('editor.open', { workspaceId, path })
    return { ok: true }
  })

  orca.panels.handle('issues.startAgent', async ({ workspaceId, path }) => {
    const agent = String((await orca.settings.get('agent')) ?? 'claude').trim() || 'claude'
    const template = String((await orca.settings.get('prompt')) ?? '').trim()
    const prompt = (template || 'Implement the issue in {path}.').replaceAll('{path}', path)
    const { terminalId } = await orca.host.call('agent.launch', { workspaceId, agent, prompt })
    return { terminalId }
  })
}
