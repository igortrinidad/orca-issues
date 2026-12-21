// Scans the focused workspace for `issues/` folders (Matt Pocock's `.scratch/<feature>/issues/`
// and any other `issues/`), parses each markdown issue and answers the panel.
import { readdir, readFile, stat } from 'node:fs/promises'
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

async function focusedWorkspace(orca: OrcaWorkerApi): Promise<Workspace | null> {
  const context = await orca.host.call('workspace.readContext', {})
  if (!context?.workspaceId) {
    return null
  }
  const { workspaces } = await orca.host.call('workspace.list', {})
  const row = workspaces.find((workspace) => workspace.id === context.workspaceId)
  return row ? { id: row.id, name: row.name, path: row.path, hostId: row.hostId } : null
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
  let specPath: string | null = null
  for (const candidate of ['spec.md', 'map.md', 'prd.md', 'PRD.md']) {
    if (await stat(join(parent, candidate)).then((s) => s.isFile(), () => false)) {
      specPath = toPosix(relative(root, join(parent, candidate)))
      break
    }
  }
  return {
    folder: toPosix(relative(root, parent)) || '.',
    specPath,
    issues: resolveGroup(parsed)
  }
}

async function scan(orca: OrcaWorkerApi) {
  const workspace = await focusedWorkspace(orca)
  if (!workspace) {
    return { workspace: null, groups: [], unsupported: null }
  }
  const summary = { id: workspace.id, name: workspace.name }
  // The worker always runs on this machine; an SSH or paired host's files are not on its disk.
  if (workspace.hostId && workspace.hostId !== 'local') {
    return { workspace: summary, groups: [], unsupported: 'remote' as const }
  }
  const budget = { files: MAX_ISSUE_FILES }
  const groups: IssueGroup[] = []
  for (const dir of await findIssueDirs(workspace.path)) {
    const group = await readGroup(workspace.path, dir, budget)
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
