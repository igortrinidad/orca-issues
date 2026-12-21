# Issues for Orca

A right-sidebar panel that lists the markdown issues of the focused workspace, grouped by folder.

It finds every `issues/` folder in the workspace (skipping `node_modules`, `.git`, build output),
so it covers Matt Pocock's local tracker, `.scratch/<feature>/issues/NN-slug.md`, as well as a
plain `issues/` at the root. Each issue shows:

- its number and title (the first `#` heading, or the file name);
- its status, from YAML front matter (`status: open`) or a `Status:` line (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`,
  `wontfix`, `claimed`, `resolved`), plus `Type:`;
- whether it is blocked: a `Blocked by: 01, 02` issue stays blocked until each of those is
  `resolved`.

The highlighted row is the group's frontier: the first open, unblocked, unclaimed issue. Each row
opens the issue in Orca's editor, and open unblocked issues can start an agent on it (the agent and
prompt are in Settings, under the plugin). The folder's `spec.md` or `map.md` opens from the top of
the group. Closed issues are hidden until you toggle the filter.

Workspaces in WSL are read through `\\wsl.localhost`. Workspaces on an SSH or paired host are not
read: the plugin's worker runs on this computer.

## Install

```sh
orca plugin install igortrinidad/orca-issues
```

## Develop

```sh
orca plugin validate .
orca plugin test .         # parser tests
orca plugin check .        # renders the panel in each src/panel.check.ts scenario
orca plugin dev watch .    # loads this folder into Orca; Ctrl-C unloads it
```
