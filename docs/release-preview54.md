# Paddock 0.6.0-preview.54

- Worker tasks can check account quota, keep partial work, resume in the same worktree, and receive messages and selected files.
- Worktree changes require explicit application. Paddock checks ownership and validates the merged result before updating the target branch.
- Task status starts with a compact summary. Coordinators can rerun checks, mark replacements, and preview stale tasks before closing them.
- Projects can use custom pictures. Command search and Vim help restore keyboard focus when closed.
- Screen checks can compare UI Catalogue references. Interface checks now report more code, copy, and interaction problems.

Pi supports the new worker permission profiles. Approved validation commands require a local sandbox that can restrict reads to the workspace and runtime. [Worker task coordination](worker-task-coordination.md)
