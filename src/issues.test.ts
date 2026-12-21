import { assert, test } from 'orca/testing'
import { frontier, parseIssue, resolveGroup } from './issues'

test('reads Matt Pocock header lines in their common spellings', () => {
  const issue = parseIssue(
    '.scratch/auth/issues/03-login-form.md',
    '# Login form\n\n**Status:** ready-for-agent\nType: task\nBlocked by: 1, 02\n\nBody\nStatus: ignored'
  )
  assert.deepEqual(issue, {
    path: '.scratch/auth/issues/03-login-form.md',
    number: '03',
    title: 'Login form',
    status: 'ready-for-agent',
    type: 'task',
    blockedBy: ['1', '2']
  })
  assert.equal(parseIssue('issues/x.md', '**Status:** done (not committed); notes').status, 'done')
  assert.deepEqual(parseIssue('issues/04-a.md', 'Blocked by: none').blockedBy, [])
  assert.equal(parseIssue('issues/05-fix_the-bug.md', 'no heading').title, 'fix the bug')
})

test('an issue is blocked until every blocker is resolved, and the frontier skips it', () => {
  const issues = resolveGroup([
    parseIssue('i/03-c.md', 'Status: needs-triage\nBlocked by: 01'),
    parseIssue('i/02-b.md', 'Status: claimed'),
    parseIssue('i/01-a.md', 'Status: ready-for-agent'),
    parseIssue('i/04-d.md', 'Status: resolved\nBlocked by: 09')
  ])
  assert.deepEqual(issues.map((i) => [i.number, i.blocked]), [
    ['01', false],
    ['02', false],
    ['03', true],
    ['04', false]
  ])
  assert.equal(frontier(issues)?.number, '01')
})

test('reads front-matter issues and matches blockers across zero padding', () => {
  const blocker = parseIssue('issues/0001-a.md', '---\nid: 1\ntitle: First\nlabels: [research]\nstatus: closed   # open | closed\n---\n# Ignored')
  const issue = parseIssue('issues/0003-c.md', '---\nid: 3\nlabels: [task]\nstatus: open\nblocked_by: [1, 2]\n---\n# Third')
  assert.deepEqual([blocker.title, blocker.status, blocker.type], ['First', 'closed', 'research'])
  assert.deepEqual([issue.title, issue.status, issue.type, issue.blockedBy], ['Third', 'open', 'task', ['1', '2']])
  const [, third] = resolveGroup([blocker, issue, parseIssue('issues/0002-b.md', '---\nstatus: closed\n---')])
  assert.equal(third.blocked, false)
})
