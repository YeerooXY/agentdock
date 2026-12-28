# Worker task coordination

## Permission profiles

Commit `.paddock/permissions.json` before starting a profiled task. Paddock reads the file at the commit used to create the worker's worktree.

```json
{
  "profile": "builder",
  "allowCommands": ["npm run build", "npm test"]
}
```

| Profile | Read workspace files | Edit workspace files | Run approved validation |
|---|---|---|---|
| `reviewer` | Yes | | |
| `editor` | Yes | Yes | |
| `tester` | Yes | | Yes |
| `builder` | Yes | Yes | Yes |

Pass `profile` and `allowCommands` to `dock/start_task` to override the default profile and select a subset of the committed commands. An empty array grants zero worker commands. Give `checks` one of the committed commands for coordinator and merge validation. The allowlist accepts up to 20 literal commands, each up to 300 characters. Put complex validation in a repository script and list its invocation.

The Pi adapter enforces the profiles through scoped file tools and a fixed validation tool. Other adapters reject profiled tasks until they can enforce equivalent boundaries. Profiled tasks use separate worktrees and currently support a single implementation worker, with an optional Pi reviewer on a different account. Their automated visual review is disabled. Start tasks without a profile or committed policy to use the existing provider controls.

Profiled commands use the installed Codex CLI's local sandbox command. It launches a subprocess without model inference or account credentials. The named sandbox profile grants minimal runtime reads and access to the exact worktree, denies access to its Git metadata and disables networking. Validation scripts can write local build outputs. Worker calls have a two-minute limit and retain at most 8,000 characters of output. Coordinator checks use the existing scheduler. Windows requires a backend that supports restricted reads. An unavailable or incompatible backend blocks validation. Builds that need packages must have their dependencies available in the worktree or permitted runtime environment.

## Starting, recovering and applying work

1. Use `dock/task_candidates` for available accounts and quota evidence. Paddock checks current readings at assignment and again at dispatch. A known exhausted account blocks dispatch. Unknown quota stays visible in the assignment.
2. Start with `workflow: "worktree"` for isolated work. Use `includeUncommitted` with repository-relative file paths to copy selected local edits, additions or deletions. The worker receives the working-tree version. The original index and checkout stay in place.
3. Use `dock/message_task` to queue a message for the next supported worker turn. Optional `files` are copied to the worker's ignored `.local/paddock-workers/<task-id>/shared` folder. File transfers accept up to 20 regular files and 4 MiB per file. Shared files stay out of integration.
4. Use `dock/stop_task` to stop the worker and keep files and reports. Quota exhaustion also preserves partial changes. Use `dock/resume_task` with an explicit replacement `implementer` to continue a single-worker task in its existing worktree. The next worker is told that an earlier one stopped, that its changes are still in the folder, and what was open. Prior attempts remain in the report. Split tasks retain their existing resume flow.
5. Use `dock/task_status` for the latest round, file count, progress and blockers. Use `detail: true` for saved logs and rounds or `includeReport: true` for the revisioned report. Use `dock/verify_task` or **Run checks** in Tasks to rerun saved checks without a provider turn. `needs-verification` marks blocked or missing evidence on eligible tasks. Test failures retain their own result.
6. After approval, call `dock/apply_task` or use **Accept** in Tasks. Paddock captures a source snapshot, checks declared ownership, performs a three-way merge in a detached worktree and validates the exact merged commit before advancing the target. Conflicts consisting solely of disjoint line insertions can be resolved automatically. Other conflicts, validation failures, unexpected files and a dirty or moved target leave the target in place.

Task controls belong to the coordinating console. `dock/list_tasks` paginates compact records. `dock/supersede_task` links an old task to a replacement. `dock/close_stale_tasks` previews eligible tasks by default. Pass `dryRun: false` to close up to 50 at a time. Closure hides records and preserves their files and history.

## Remaining constraints

- Current-checkout tasks edit the live repository. Use a worktree when you need to review changes before integration. Existing task modes without profiles still use the legacy host validation path.
- Provider quota responses differ. Paddock can block on fresh readings and recognized quota errors. A provider with an unknown allowance can still reject the first request.
- Steering uses serial turns. Undelivered messages are held in memory and aren't replayed after restart. Resuming a worktree starts a fresh provider turn with the task brief, existing files and prior findings. It doesn't transfer a provider's private conversation state.
- Git publication and checkout changes span separate operations. Interrupted merge intents still need inspection. An external Git process can race the app's leases.
- `TaskLoop` still coordinates scheduling, lifecycle, reports and workspace evidence. Permissions, coordinator verification and task management live in separate modules. Retained history still loads eagerly, so paginated tools reduce response size without reducing in-memory history.

The installed Pi SDK filters custom tools against the active tool names. That filtering can leave the legacy fixed checks tool unavailable. Profiled tasks select their scoped tools explicitly and check the active list before inference. The Windows unelevated sandbox permitted reading a fixture outside the worktree in a local probe. Profiled validation requires restricted reads and does not fall back to that backend.

## Verification

The Tasks renderer fixture passed Tab, Shift+Tab, Enter and Space in Windows Chromium and emulated desktop WebKit, Android Chromium and iPhone WebKit. It announced Needs verification, Checking and Passed. Focus moved to Stop and stayed on an available control after completion. The four layouts fit their viewports. [Renderer screenshots](../test-data/task-verification-renderer/)

Native Electron verification is pending because the Docker engine was unavailable. The phone state label has no native Flutter or physical-device verification.
