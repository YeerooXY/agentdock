import 'package:flutter/material.dart';

import '../../dock_client.dart';
import '../../dock_style.dart';
import 'goal.dart';
import 'goal_parts.dart';

const _checked = 'Paddock checked the work. Not true yet:';
const _rules = '\n\nPaddock checks this list each time you stop';
const _task = 'Your task in this chat:', _timeUp = 'The time for this task is over.';

/// Whether Paddock sent this message after a check, in the person's name.
bool isGoalRound(Object? text) => '$text'.startsWith(_checked);

/// Whether Paddock gave the agent one point of the list, or told it that its
/// time for that is over.
bool isGoalTask(Object? text) => '$text'.startsWith(_task) || '$text'.startsWith(_timeUp);

/// One of these in the chat, without what only the agent needs.
class GoalTaskCard extends StatelessWidget {
  const GoalTaskCard(this.text, {super.key});
  final String text;

  @override
  Widget build(BuildContext context) {
    final over = text.startsWith(_timeUp);
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 11, 12, 12),
      decoration: BoxDecoration(color: goalCard, borderRadius: BorderRadius.circular(DockRadius.control)),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 10,
        children: [
          ExcludeSemantics(child: Icon(over ? Icons.schedule_rounded : Icons.all_inclusive, color: blue)),
          Expanded(
            child: Text(
              over ? _timeUp : text.substring(_task.length).trimLeft().split('\n').first,
              style: const TextStyle(color: consoleText, fontSize: 15, fontWeight: FontWeight.w600, height: 1.4),
            ),
          ),
        ],
      ),
    );
  }
}

/// The first message without the rules for the agent, which are the same each
/// time.
String goalMessage(String text) {
  final rules = text.indexOf(_rules);
  return rules < 0 ? text : text.substring(0, rules);
}

/// What a check found, in the chat. The newest one has the pictures.
class GoalRoundCard extends StatelessWidget {
  const GoalRoundCard({super.key, required this.client, required this.text, this.goal});
  final DockClient client;
  final String text;

  /// The goal, for the newest of these messages.
  final Goal? goal;

  @override
  Widget build(BuildContext context) {
    final body = text.substring(_checked.length).split('\n\nTrue so far:').first.trim();
    final found = [
      for (final part in body.split(RegExp(r'^- ', multiLine: true)))
        if (part.trim().isNotEmpty) part.trim(),
    ];
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 11, 12, 12),
      decoration: BoxDecoration(color: goalCard, borderRadius: BorderRadius.circular(DockRadius.control)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 12,
        children: [for (final item in found) _found(item)],
      ),
    );
  }

  Widget _found(String item) {
    final point = goal?.points.where((point) => point.failed && item.startsWith(point.text)).firstOrNull;
    final at = point != null ? point.text.length : item.indexOf(': ');
    final title = at < 0 ? item : item.substring(0, at);
    final note = at < 0 || at >= item.length ? '' : item.substring(at).replaceFirst(':', '').trim();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 10,
          children: [
            Container(
              width: 24,
              height: 24,
              decoration: const BoxDecoration(color: goalAmber, shape: BoxShape.circle),
              child: const Icon(Icons.close_rounded, size: 17, color: ink, semanticLabel: 'Not true yet'),
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: const TextStyle(color: consoleText, fontSize: 15, fontWeight: FontWeight.w600, height: 1.35)),
                  if (note.isNotEmpty)
                    Text(note, maxLines: 6, overflow: TextOverflow.ellipsis, style: const TextStyle(color: muted, fontSize: 14, height: 1.35)),
                ],
              ),
            ),
          ],
        ),
        if (point != null && point.pictures.isNotEmpty)
          Padding(padding: const EdgeInsets.only(top: 10), child: GoalPictures(client: client, point: point)),
      ],
    );
  }
}
