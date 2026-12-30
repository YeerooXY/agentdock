import 'dart:async';

import 'package:flutter/material.dart';

import '../../agent_identity.dart';
import '../../dock_style.dart';
import 'goal.dart';

/// One value of a goal in a row. A tap offers the others.
class GoalChoice<T> extends StatelessWidget {
  const GoalChoice({super.key, required this.icon, required this.label, required this.value, required this.options, required this.words, required this.onChosen, this.mark});
  final IconData icon;
  final String label;
  final T value;
  final List<T> options;
  final String Function(T) words;

  /// What stands before an option.
  final Widget Function(T)? mark;
  final ValueChanged<T> onChosen;

  Future<void> _choose(BuildContext context) async {
    final chosen = await showModalBottomSheet<T>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => SingleChildScrollView(
        padding: const EdgeInsets.only(bottom: 8),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final option in options)
              ListTile(
                minTileHeight: 52,
                leading: mark?.call(option),
                title: Text(words(option)),
                selected: option == value,
                trailing: option == value ? const Icon(Icons.check) : null,
                onTap: () => Navigator.pop(context, option),
              ),
          ],
        ),
      ),
    );
    if (chosen != null && chosen != value && context.mounted) onChosen(chosen);
  }

  @override
  Widget build(BuildContext context) => GoalRow(icon: icon, label: label, value: words(value), onTap: () => unawaited(_choose(context)));
}

/// A setting of a goal with its value.
class GoalRow extends StatelessWidget {
  const GoalRow({super.key, required this.icon, required this.label, required this.value, required this.onTap});
  final IconData icon;
  final String label, value;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => InkWell(
    borderRadius: BorderRadius.circular(DockRadius.control),
    onTap: onTap,
    child: ConstrainedBox(
      constraints: const BoxConstraints(minHeight: 48),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
        child: Row(
          spacing: 10,
          children: [
            ExcludeSemantics(child: Icon(icon, size: 20, color: muted)),
            // Large text goes below each other instead of being cut.
            Expanded(
              child: Wrap(
                alignment: WrapAlignment.spaceBetween,
                spacing: 12,
                children: [Text(label), Text(value, style: const TextStyle(fontWeight: FontWeight.w600))],
              ),
            ),
            const ExcludeSemantics(child: Icon(Icons.chevron_right, size: 20, color: muted)),
          ],
        ),
      ),
    ),
  );
}

/// Who checks the work. Without a wish it is whoever has something left of the
/// limit.
class GoalCheckerRow extends StatelessWidget {
  const GoalCheckerRow({super.key, required this.goal, required this.onChosen});
  final Goal goal;
  final ValueChanged<String> onChosen;

  @override
  Widget build(BuildContext context) => goal.checkers.length < 2 && goal.checker.isEmpty
      ? const SizedBox.shrink()
      : GoalChoice<String>(
          key: const ValueKey('goal-checker'),
          icon: Icons.fact_check_outlined,
          label: 'Checked by',
          value: goal.checker,
          options: ['', for (final item in goal.checkers) item.id],
          words: (id) => goal.checkers.where((item) => item.id == id).firstOrNull?.label ?? 'Any agent',
          mark: (id) => switch (goal.checkers.where((item) => item.id == id).firstOrNull) {
            final item? => AgentMark(item.provider, size: 28),
            _ => const SizedBox.square(dimension: 28, child: Icon(Icons.groups_outlined, color: muted)),
          },
          onChosen: onChosen,
        );
}
