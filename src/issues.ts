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
const CLOSED_STATUSES = new Set(['resolved', 'wontfix', 'done', 'closed'])

function headerValue(lines: string[], key: string): string | null {
  // Accepts `Status: x`, `**Status:** x`, `- Status: x` and front-matter `status: x`.
  const pattern = new RegExp(`^[\\s>*_-]*${key}[*_]*\\s*:[*_]*\\s*(.+?)\\s*$`, 'i')
  for (const line of lines.slice(0, HEADER_SCAN_LINES)) {
    const match = pattern.exec(line)
    if (match) {
      return match[1].replace(/[*_`]/g, '').trim() || null
    }
  }
  return null
}

export function parseIssue(path: string, text: string): Omit<Issue, 'blocked'> {
  const lines = text.split(/\r?\n/)
  const fileName = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '')
  const number = /^(\d+)/.exec(fileName)?.[1] ?? null
  const heading = lines.find((line) => /^#\s+\S/.test(line))
  const title =
    heading?.replace(/^#\s+/, '').trim() ?? fileName.replace(/^\d+[-_ ]*/, '').replace(/[-_]/g, ' ')
  const status = headerValue(lines, 'status')?.toLowerCase() ?? null
  const blockedLine = headerValue(lines, 'blocked[ -]by')
  const blockedBy =
    blockedLine && !/^(none|-|n\/a)$/i.test(blockedLine)
      ? (blockedLine.match(/\d+/g) ?? []).map((n) => n.padStart(2, '0'))
      : []
  return {
    path,
    number,
    title: title || fileName,
    status,
    type: headerValue(lines, 'type')?.toLowerCase() ?? null,
    blockedBy
  }
}

export function isOpen(status: string | null): boolean {
  return !status || !CLOSED_STATUSES.has(status)
}

/** Marks blocked issues and sorts by number, then path. */
export function resolveGroup(parsed: Omit<Issue, 'blocked'>[]): Issue[] {
  const statusByNumber = new Map(
    parsed.filter((issue) => issue.number).map((issue) => [issue.number!.padStart(2, '0'), issue.status])
  )
  return parsed
    .map((issue) => ({
      ...issue,
      blocked:
        isOpen(issue.status) &&
        issue.blockedBy.some((n) => statusByNumber.get(n) !== 'resolved')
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
