// `orca plugin check` renders the panel once per scenario, with the worker answers stubbed.
import { defineCheck } from 'orca/testing'

const workspace = { id: 'wt-1', name: 'my-app' }
// Orca sends the current context to each new subscriber.
const events = [{ event: 'workspace.changed' as const, payload: { context: { workspaceId: 'wt-1', branch: 'main', displayName: 'my-app', terminals: [] } } }]

export default defineCheck({
  empty: { events, requests: { 'issues.scan': { workspace, groups: [], unsupported: null } } },
  grouped: {
    events,
    requests: {
      'issues.scan': {
        workspace,
        unsupported: null,
        groups: [
          {
            folder: '.scratch/auth',
            specPath: '.scratch/auth/spec.md',
            issues: [
              { path: '.scratch/auth/issues/01-schema.md', number: '01', title: 'User schema', status: 'resolved', type: 'task', blockedBy: [], blocked: false },
              { path: '.scratch/auth/issues/02-login.md', number: '02', title: 'Login form', status: 'ready-for-agent', type: 'task', blockedBy: ['01'], blocked: false },
              { path: '.scratch/auth/issues/03-oauth.md', number: '03', title: 'OAuth providers', status: 'needs-triage', type: null, blockedBy: ['02'], blocked: true }
            ]
          },
          {
            folder: '.',
            specPath: null,
            issues: [
              { path: 'issues/07-flaky-ci.md', number: '07', title: 'Flaky CI job', status: 'needs-info', type: null, blockedBy: [], blocked: false }
            ]
          }
        ]
      }
    }
  }
})
