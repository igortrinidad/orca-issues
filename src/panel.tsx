// No build step: Orca strips the types and compiles the JSX when the panel loads.
import {
  atom,
  Badge,
  Button,
  Callout,
  Collapsible,
  EmptyState,
  IconButton,
  List,
  ListItem,
  on,
  plugin,
  read,
  Row,
  set,
  Spinner,
  Stack,
  Text,
  type IconName,
  type PanelContext,
  type Tone
} from 'orca'
import { frontier, isOpen, type Issue, type IssueGroup } from './issues'
import type { ScanResult } from './protocol'

const result = atom<ScanResult | null>(null)
const loading = atom(false)
const failure = atom<string | null>(null)
const showClosed = atom('showClosed', false, { persist: 'plugin' })

const STATUS_TONE: Record<string, Tone> = {
  'needs-triage': 'warning',
  'needs-info': 'warning',
  'ready-for-agent': 'accent',
  'ready-for-human': 'accent',
  claimed: 'accent',
  open: 'accent',
  resolved: 'success',
  done: 'success',
  closed: 'success',
  wontfix: 'neutral'
}

async function refresh(): Promise<void> {
  set(loading, true)
  try {
    set(result, await plugin.request('issues.scan'))
    set(failure, null)
  } catch (error) {
    set(failure, error instanceof Error ? error.message : String(error))
  } finally {
    set(loading, false)
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function openFile(path: string): Promise<void> {
  const workspace = read(result)?.workspace
  if (workspace) {
    await plugin.request('issues.open', { workspaceId: workspace.id, path }).catch((error) => set(failure, errorText(error)))
  }
}

async function startAgent(path: string): Promise<void> {
  const workspace = read(result)?.workspace
  if (workspace) {
    await plugin.request('issues.startAgent', { workspaceId: workspace.id, path }).catch((error) => set(failure, errorText(error)))
  }
}

export function setup(ctx: PanelContext): void {
  // Fires once on subscribe and again whenever the focused workspace changes.
  ctx.subscriptions.push(on('workspace.changed', () => void refresh()))
}

function issueIcon(issue: Issue): IconName {
  if (!isOpen(issue.status)) {
    return 'check'
  }
  return issue.blocked ? 'stop' : 'file-text'
}

function issueDescription(issue: Issue): string {
  const parts = [issue.status ?? 'no status']
  if (issue.type) {
    parts.push(issue.type)
  }
  if (issue.blocked) {
    parts.push(`blocked by ${issue.blockedBy.join(', ')}`)
  }
  return parts.join(' · ')
}

function IssueRow({ issue, isNext }: { issue: Issue; isNext: boolean }) {
  return (
    <ListItem
      icon={issueIcon(issue)}
      title={`${issue.number ? `${issue.number} ` : ''}${issue.title}`}
      description={issueDescription(issue)}
      current={isNext}
    >
      <Row gap="xs">
        {issue.status ? <Badge tone={STATUS_TONE[issue.status] ?? 'neutral'}>{issue.status}</Badge> : null}
        <IconButton icon="file" label="Open issue" size="sm" variant="ghost" onPress={() => openFile(issue.path)} />
        {isOpen(issue.status) && !issue.blocked ? (
          <IconButton icon="agent" label="Start agent on this issue" size="sm" variant="ghost" onPress={() => startAgent(issue.path)} />
        ) : null}
      </Row>
    </ListItem>
  )
}

function Group({ group }: { group: IssueGroup }) {
  const visible = read(showClosed) ? group.issues : group.issues.filter((issue) => isOpen(issue.status))
  const open = group.issues.filter((issue) => isOpen(issue.status)).length
  const next = frontier(group.issues)
  return (
    <Collapsible
      title={group.folder === '.' ? 'issues/' : group.folder}
      description={`${open} open of ${group.issues.length}`}
      defaultOpen={open > 0}
    >
      <Stack gap="xs">
        {group.specPath ? (
          <Button variant="ghost" size="sm" icon="book" onPress={() => openFile(group.specPath!)}>
            {group.specPath.slice(group.specPath.lastIndexOf('/') + 1)}
          </Button>
        ) : null}
        {visible.length === 0 ? (
          <Text muted size="sm">All issues closed.</Text>
        ) : (
          <List label={group.folder}>
            {visible.map((issue) => (
              <IssueRow key={issue.path} issue={issue} isNext={issue === next} />
            ))}
          </List>
        )}
      </Stack>
    </Collapsible>
  )
}

export default function Panel() {
  const scan = read(result)
  const error = read(failure)
  const total = scan?.groups.reduce((sum, group) => sum + group.issues.filter((issue) => isOpen(issue.status)).length, 0) ?? 0
  return (
    <Stack gap="md">
      <Row justify="between">
        <Text weight="semibold" truncate>{scan?.workspace?.name ?? 'Issues'}</Text>
        <Row gap="xs">
          {read(loading) ? <Spinner label="Scanning" labelHidden /> : <Badge tone="accent">{total} open</Badge>}
          <IconButton
            icon="filter"
            label={read(showClosed) ? 'Hide closed issues' : 'Show closed issues'}
            variant={read(showClosed) ? 'solid' : 'ghost'}
            size="sm"
            onPress={() => set(showClosed, !read(showClosed))}
          />
          <IconButton icon="refresh" label="Rescan" variant="ghost" size="sm" onPress={refresh} />
        </Row>
      </Row>
      {error ? <Callout tone="danger" title="Something failed">{error}</Callout> : null}
      {scan === null ? null : !scan.workspace ? (
        <EmptyState icon="folder" title="No workspace" description="Open a workspace to see its issues." />
      ) : scan.unsupported === 'remote' ? (
        <EmptyState icon="cloud" title="Remote workspace" description="This plugin reads files on this computer only." />
      ) : scan.groups.length === 0 ? (
        <EmptyState
          icon="file-text"
          title="No issues found"
          description="Looks for issues/ folders, such as .scratch/<feature>/issues/NN-slug.md."
        />
      ) : (
        scan.groups.map((group) => <Group key={group.folder} group={group} />)
      )}
    </Stack>
  )
}
