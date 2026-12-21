// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
import type { IssueGroup } from './issues'

export type ScanResult = {
  workspace: { id: string; name: string } | null
  groups: IssueGroup[]
  /** Set when the workspace's files are not on this machine. */
  unsupported: 'remote' | null
}

declare module 'orca' {
  interface PluginRequests {
    'issues.scan': { output: ScanResult }
    'issues.open': { input: { workspaceId: string; path: string }; output: { ok: boolean } }
    'issues.startAgent': {
      input: { workspaceId: string; path: string }
      output: { terminalId: string }
    }
  }
}
