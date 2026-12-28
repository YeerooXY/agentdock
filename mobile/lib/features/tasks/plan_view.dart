import 'package:flutter/material.dart';

import '../../action_row.dart';
import '../../dock_style.dart';
import '../../state_models.dart';

/// Account and model. The model on the PC is known by its own name.
String planWorker(TaskWorker? worker) => [
  if (worker?.label != null) worker!.label!,
  if (worker?.model != null && worker!.accountId != 'opencode:strata') worker.model!,
].join(', ');

String planItemState(String state) => switch (state) {
  'done' => 'Done',
  'waiting' || 'queued' => 'Waiting',
  'skipped' => 'Left out',
  'stopped' || 'needs-you' || 'failed' || 'interrupted' => 'Stopped',
  'checking' => 'Checks run',
  'reviewing' => 'In review',
  _ => 'Running',
};

/// A plan's items, readable before approval: each shows its kind, size and
/// worker, and expands to the acceptance criteria or a question's answer.
/// Once the plan runs, each says how far it is.
class PlanItems extends StatelessWidget {
  final String id;
  final TaskPlan plan;
  final bool open;
  const PlanItems({super.key, required this.id, required this.plan, required this.open});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant);
    final work = plan.items.where((item) => item.kind != 'question').toList();
    final done = work.where((item) => item.state == 'done').length;
    final started = work.any((item) => item.state != null);
    final count = work.length == 1 ? '1 task' : '${work.length} tasks';
    Widget line(String text) => Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Text(text, style: muted),
    );
    return Theme(
      data: theme.copyWith(dividerColor: Colors.transparent),
      child: ExpansionTile(
        key: PageStorageKey('plan-$id'),
        initiallyExpanded: open,
        tilePadding: EdgeInsets.zero,
        childrenPadding: EdgeInsets.zero,
        title: Text(started ? 'Plan: $done of $count done' : 'Plan: $count'),
        children: [
          // Without its own key every item would open and close with the plan.
          for (final (index, item) in plan.items.indexed) ExpansionTile(
            key: PageStorageKey('plan-$id-${item.id}'),
            tilePadding: const EdgeInsets.only(left: 4),
            childrenPadding: const EdgeInsets.fromLTRB(4, 0, 4, 12),
            expandedCrossAxisAlignment: CrossAxisAlignment.start,
            leading: CircleAvatar(radius: 14, child: Text('${index + 1}', style: const TextStyle(fontSize: 12))),
            title: Text(item.title.isEmpty ? item.id : item.title),
            subtitle: Text([
              if (item.kind == 'question') 'Question'
              else if (item.state != null) planItemState(item.state!)
              else ...[item.kind[0].toUpperCase() + item.kind.substring(1), if (item.size != null) item.size!],
              if (planWorker(item.worker).isNotEmpty) planWorker(item.worker),
            ].join(', '), style: muted),
            children: [
              Text(item.kind == 'question' && item.answer.isNotEmpty ? item.answer : item.criteria),
              for (final (step, text) in item.steps.indexed) Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text('${step + 1}. $text'),
              ),
              if (item.files.isNotEmpty) line('Files: ${item.files.join(', ')}'),
              if (item.reviewer?.label != null) line('Reviewed by ${planWorker(item.reviewer)}'),
            ],
          ),
          if (plan.checks.isNotEmpty) Align(
            alignment: Alignment.centerLeft,
            child: Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text('Checked with ${plan.checks}', style: muted),
            ),
          ),
          if (plan.contracts.isNotEmpty) Align(
            alignment: Alignment.centerLeft,
            child: Padding(
              padding: const EdgeInsets.only(top: 4, bottom: 8),
              child: Text(plan.contracts, style: muted, maxLines: 6, overflow: TextOverflow.ellipsis),
            ),
          ),
        ],
      ),
    );
  }
}

/// A plan that waits at one of its tasks: who takes the task over, or how the
/// plan goes on without it. [onChoose] is null while an answer is on its way.
class PlanContinue extends StatelessWidget {
  final Task task;
  final void Function(String how)? onChoose;
  const PlanContinue({super.key, required this.task, required this.onChoose});

  @override
  Widget build(BuildContext context) {
    final stopped = task.stopped!, other = stopped.other;
    Widget choice(String how, String label, {bool main = false}) {
      final press = onChoose == null ? null : () => onChoose!(how);
      final text = Text(label, semanticsLabel: '$label: ${stopped.task.isEmpty ? task.title : stopped.task}');
      final key = ValueKey('$how-${task.id}');
      return main ? FilledButton(key: key, onPressed: press, child: text) : TextButton(key: key, onPressed: press, child: text);
    }
    return Padding(
      padding: const EdgeInsets.only(top: 12, bottom: 4),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        ActionRow(children: switch (stopped.kind) {
          'failed' => [
            if (other != null) choice('other', 'Give it to $other', main: true),
            choice('same', 'Try again', main: other == null),
            choice('skip', 'Leave it out'),
          ],
          'design' => [choice('skip', 'Go on with the next task', main: true)],
          _ => [choice('same', 'Continue', main: true)],
        }),
        if (stopped.kind == 'failed' && other == null) const Padding(
          padding: EdgeInsets.only(top: 6),
          child: Text('No other account is free for this task.', style: TextStyle(color: muted)),
        ),
      ]),
    );
  }
}
