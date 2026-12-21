// Parses issue files in Matt Pocock's local-markdown format: a `Status:` line near the top,
// optional `Type:` and `Blocked by:` lines, the title from the first `#` heading.

export type IssueStatus =
  | 'needs-triage'
  | 'needs-info'
  | 'ready-for-agent'
  | 'ready-for-human'
  | 'wontfix'
  | 'claimed'
  | 'resolved'

export type Issue = {
  /** Workspace-relative path with forward slashes. */
  path: string
  number: string | null
  title: string
  status: string | null
  type: string | null
  blockedBy: string[]
  /** True when a listed blocker is missing or not `resolved`. */
  blocked: boolean
}

export type IssueGroup = {
  /** Folder that holds the `issues/` directory, workspace-relative ('.' for the root). */
  folder: string
  /** `spec.md` or `map.md` beside `issues/`, when present. */
  specPath: string | null
  issues: Issue[]
}

const HEADER_SCAN_LINES = 30
const CLOSED_STATUSES = new Set(['resolved', 'wontfix', 'done', 'closed', 'completed', 'cancelled'])

/** `key: value` pairs of a leading `---` front-matter block, with `# comments` dropped. */
function frontMatter(lines: string[]): Map<string, string> {
  const fields = new Map<string, string>()
  if (lines[0]?.trim() !== '---') {
    return fields
  }
  for (const line of lines.slice(1)) {
    if (line.trim() === '---') {
      break
    }
    const match = /^([A-Za-z][\w -]*?)\s*:\s*(.*)$/.exec(line)
    if (match) {
      const value = match[2].replace(/\s+#.*$/, '').trim().replace(/^(["'])(.*)\1$/, '$2')
      fields.set(normalizeKey(match[1]), value)
    }
  }
  return fields
}

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[\s_-]+/g, '')
}

/** Front matter first, then a `Status: x` / `**Status:** x` line near the top of the body. */
function headerValue(lines: string[], fields: Map<string, string>, key: string): string | null {
  const fromFrontMatter = fields.get(normalizeKey(key))
  if (fromFrontMatter !== undefined) {
    return fromFrontMatter || null
  }
  const keyPattern = key.replace(/ /g, '[ _-]')
  const pattern = new RegExp(`^[\\s>*_-]*${keyPattern}[*_]*\\s*:[*_]*\\s*(.+?)\\s*$`, 'i')
  for (const line of lines.slice(0, HEADER_SCAN_LINES)) {
    const match = pattern.exec(line)
    if (match) {
      return match[1].replace(/[*_`]/g, '').trim() || null
    }
  }
  return null
}

/** Leading zeros dropped, so `0001`, `01` and `1` name the same issue. */
export function issueKey(number: string): string {
  return String(Number(number))
}

function listValues(value: string | null): string[] {
  return (value ?? '')
    .replace(/^\[|\]$/g, '')
    .split(',')
    .map((item) => item.trim().replace(/^(["'])(.*)\1$/, '$2'))
    .filter(Boolean)
}

export function parseIssue(path: string, text: string): Omit<Issue, 'blocked'> {
  const lines = text.split(/\r?\n/)
  const fields = frontMatter(lines)
  const fileName = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '')
  const number = /^(\d+)/.exec(fileName)?.[1] ?? fields.get('id')?.match(/^\d+$/)?.[0] ?? null
  const heading = lines.find((line) => /^#\s+\S/.test(line))
  const title =
    fields.get('title') ||
    heading?.replace(/^#\s+/, '').trim() ||
    fileName.replace(/^\d+[-_ ]*/, '').replace(/[-_]/g, ' ')
  // `done (not committed); notes` -> `done`: only the leading word is the state.
  const status = /^[a-z][a-z-]*/.exec(headerValue(lines, fields, 'status')?.toLowerCase() ?? '')?.[0] ?? null
  const blockedLine = headerValue(lines, fields, 'blocked by')
  const blockedBy =
    blockedLine && !/^(none|-|n\/a)\b/i.test(blockedLine) ? (blockedLine.match(/\d+/g) ?? []).map(issueKey) : []
  const type = headerValue(lines, fields, 'type') ?? listValues(headerValue(lines, fields, 'labels'))[0] ?? null
  return {
    path,
    number,
    title: title || fileName,
    status,
    type: type?.toLowerCase() ?? null,
    blockedBy
  }
}

export function isOpen(status: string | null): boolean {
  return !status || !CLOSED_STATUSES.has(status)
}

/** Marks blocked issues and sorts by number, then path. */
export function resolveGroup(parsed: Omit<Issue, 'blocked'>[]): Issue[] {
  const statusByNumber = new Map(
    parsed.filter((issue) => issue.number).map((issue) => [issueKey(issue.number!), issue.status])
  )
  return parsed
    .map((issue) => ({
      ...issue,
      blocked:
        isOpen(issue.status) &&
        issue.blockedBy.some((n) => !statusByNumber.has(n) || isOpen(statusByNumber.get(n) ?? null))
    }))
    .sort(
      (a, b) =>
        Number(a.number ?? Infinity) - Number(b.number ?? Infinity) || a.path.localeCompare(b.path)
    )
}

/** First open, unblocked, unclaimed issue: the Wayfinder "frontier". */
export function frontier(issues: Issue[]): Issue | null {
  return issues.find((issue) => isOpen(issue.status) && !issue.blocked && issue.status !== 'claimed') ?? null
}
