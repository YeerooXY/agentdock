import 'package:flutter/material.dart';

import 'dock_client.dart';
import 'dock_style.dart';
import 'features/tasks/plan_view.dart';
import 'state_models.dart';

// Same rule as the desktop (src/project-activity.js): a task needs the owner
// while it is waiting on them, has not been seen, closed or replaced, and did
// not merely stop because Paddock closed.
const _attentionStates = {'needs-you', 'needs-verification', 'plan-ready', 'interrupted', 'failed'};
const _runningStates = {'planning', 'reviewing-plan', 'building', 'implementing', 'checking', 'reviewing', 'queued'};

bool taskRunning(Task task) => _runningStates.contains(task.state);

bool taskNeedsAttention(Task task) =>
    _attentionStates.contains(task.state) &&
    !(task.state == 'interrupted' && task.error.startsWith('Paddock closed before this task finished')) &&
    task.acknowledgedAt == null &&
    task.dismissedAt == null &&
    task.supersededBy == null;

String taskStateLabel(String state) => switch (state) {
  'needs-you' => 'Needs you',
  'needs-verification' => 'Needs verification',
  'plan-ready' => 'Waiting for approval',
  'passed' || 'accepted' => 'Passed',
  'failed' => 'Failed',
  'interrupted' => 'Interrupted',
  'stopped' || 'cancelled' => 'Stopped',
  _ when _runningStates.contains(state) => 'Running',
  _ => state.isEmpty ? 'Unknown' : state,
};

Color taskStateColor(Task task) => switch (task.state) {
  'failed' => const Color(0xffff8a94),
  _ when taskNeedsAttention(task) => const Color(0xffffcd75),
  'passed' || 'accepted' => const Color(0xff74c69a),
  _ when taskRunning(task) => blue,
  _ => muted,
};

// "1h 5m", "12m" or "less than a minute", no leading zeros or zero units.
String taskElapsed(Task task, DateTime now) {
  final start = task.startedAt;
  if (start == null) return '';
  final end = task.finishedAt ?? now.millisecondsSinceEpoch;
  final minutes = ((end - start) / 60000).floor();
  if (minutes < 1) return 'less than a minute';
  final h = minutes ~/ 60, m = minutes % 60;
  return h == 0 ? '${m}m' : (m == 0 ? '${h}h' : '${h}h ${m}m');
}

/// Tasks shown on the phone: not closed. Those that need the owner come first,
/// then the running ones, each newest first.
List<Task> visibleTasks(Object? raw) {
  final list = (raw is List ? raw : const [])
      .whereType<Map>()
      .map((item) => Task.fromJson(Map<String, dynamic>.from(item)))
      .where((task) => task.dismissedAt == null && task.parentId == null)
      .toList();
  int rank(Task task) => taskNeedsAttention(task) ? 0 : (taskRunning(task) ? 1 : 2);
  list.sort((a, b) {
    final order = rank(a).compareTo(rank(b));
    return order != 0 ? order : (b.startedAt ?? 0).compareTo(a.startedAt ?? 0);
  });
  return list;
}

int tasksNeedingAttention(Object? raw) => visibleTasks(raw).where(taskNeedsAttention).length;

class TasksPage extends StatefulWidget {
  final DockClient client;
  const TasksPage({super.key, required this.client});

  @override
  State<TasksPage> createState() => _TasksPageState();
}

class _TasksPageState extends State<TasksPage> {
  String error = '';
  final busy = <String>{};

  Future<void> run(String id, String method, [Map<String, dynamic> extra = const {}]) async {
    setState(() { busy.add(id); error = ''; });
    try {
      await widget.client.request(method, {'id': id, ...extra});
    } catch (e) {
      if (mounted) setState(() => error = e.toString().replaceFirst('Bad state: ', ''));
    } finally {
      if (mounted) setState(() => busy.remove(id));
    }
  }

  Future<void> stop(Task task) async {
    final confirmed = await showDialog<bool>(context: context, builder: (context) => AlertDialog(
      title: const Text('Stop task?'),
      content: Text('${task.title.isEmpty ? 'Untitled task' : task.title}\n\nIts worker stops now. The work done so far is kept.'),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Keep running')),
        FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('Stop task')),
      ],
    ));
    if (confirmed == true && mounted) await run(task.id, 'tasks.stop', {'confirm': true});
  }

  Future<void> close(Task task) async {
    final reason = await showDialog<String>(context: context, builder: (_) => _CloseTaskDialog(title: task.title));
    if (reason != null && reason.isNotEmpty && mounted) await run(task.id, 'tasks.close', {'reason': reason});
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Tasks')),
    body: ListenableBuilder(listenable: widget.client, builder: (context, _) {
      final tasks = visibleTasks(widget.client.state['tasks']);
      final actions = widget.client.supports('tasks.actions');
      final stops = widget.client.supports('tasks.stop');
      final now = DateTime.now();
      final theme = Theme.of(context);
      return ListView(padding: const EdgeInsets.all(16), children: [
        if (error.isNotEmpty) Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: Text(error, style: TextStyle(color: theme.colorScheme.error)),
        ),
        if (tasks.isEmpty) const Text(
          'No tasks yet. Ask an agent to hand work to another agent, or turn on Plan mode in a console\u2019s + menu.',
          style: TextStyle(color: muted, height: 1.5),
        ),
        for (final task in tasks) Card(child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(task.title.isEmpty ? 'Untitled task' : task.title, style: theme.textTheme.titleMedium),
            Padding(
              padding: const EdgeInsets.only(top: 2, bottom: 6),
              child: Text(taskStateLabel(task.state), style: TextStyle(color: taskStateColor(task), fontWeight: FontWeight.w600)),
            ),
            // A plan has a worker for each of its tasks. This one wrote the plan.
            if (task.implementer?.label != null) Text('${task.kind == 'plan' ? 'Planned by' : 'Worker:'} ${task.implementer!.label}'),
            if (task.reviewer?.label != null) Text('Reviewer: ${task.reviewer!.label}'),
            if (taskElapsed(task, now).isNotEmpty && (taskRunning(task) || task.finishedAt != null)) Text('${taskRunning(task) ? 'Running for' : 'Took'} ${taskElapsed(task, now)}'),
            if (task.error.isNotEmpty) Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(task.error, maxLines: 3, overflow: TextOverflow.ellipsis),
            ),
            if (task.stopped != null && widget.client.supports('tasks.continue')) PlanContinue(
              task: task,
              onChoose: busy.contains(task.id) || !widget.client.connected ? null : (how) => run(task.id, 'tasks.continue', {'how': how}),
            ),
            if (task.plan case final plan? when plan.items.isNotEmpty) PlanItems(id: task.id, plan: plan, open: task.state == 'plan-ready'),
            if (stops && taskRunning(task)) TextButton(
              onPressed: busy.contains(task.id) || !widget.client.connected ? null : () => stop(task),
              child: Text('Stop', semanticsLabel: 'Stop ${task.title}'),
            ),
            if (actions && !taskRunning(task)) Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
              if (task.state == 'plan-ready' && task.plan != null) FilledButton(
                key: ValueKey('approve-${task.id}'),
                onPressed: busy.contains(task.id) || !widget.client.connected ? null : () => run(task.id, 'tasks.approve'),
                child: Text('Approve and start', semanticsLabel: 'Approve and start ${task.title}'),
              ),
              if (taskNeedsAttention(task)) TextButton(
                onPressed: busy.contains(task.id) || !widget.client.connected ? null : () => run(task.id, 'tasks.seen'),
                child: Text('Mark as seen', semanticsLabel: 'Mark ${task.title} as seen'),
              ),
              TextButton(
                onPressed: busy.contains(task.id) || !widget.client.connected ? null : () => close(task),
                child: Text('Close', semanticsLabel: 'Close ${task.title}'),
              ),
            ]),
          ]),
        )),
      ]);
    }),
  );
}

/// Asks for the reason before a task is closed. It owns its text controller,
/// so the controller lives until the dialog has finished closing.
class _CloseTaskDialog extends StatefulWidget {
  final String title;
  const _CloseTaskDialog({required this.title});

  @override
  State<_CloseTaskDialog> createState() => _CloseTaskDialogState();
}

class _CloseTaskDialogState extends State<_CloseTaskDialog> {
  final reason = TextEditingController();

  @override
  void dispose() {
    reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Close task?'),
    scrollable: true,
    content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(widget.title, maxLines: 2, overflow: TextOverflow.ellipsis),
      const SizedBox(height: 12),
      TextField(
        controller: reason,
        autofocus: true,
        maxLength: 300,
        onChanged: (_) => setState(() {}),
        decoration: const InputDecoration(labelText: 'Reason', hintText: 'For example: replaced by a newer task'),
      ),
      const Text('The task leaves this list. Its report stays on the PC.'),
    ]),
    actions: [
      TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
      FilledButton(
        onPressed: reason.text.trim().isEmpty ? null : () => Navigator.pop(context, reason.text.trim()),
        child: const Text('Close task'),
      ),
    ],
  );
}
