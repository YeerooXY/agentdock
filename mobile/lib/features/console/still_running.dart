import 'package:flutter/material.dart';

import '../../dock_style.dart';

/// The color of a chat in which something goes on after its reply.
const runningColor = Color(0xff6cd5ef);

/// What goes on in a chat although its reply is finished: the names of its
/// commands, watchers and other agents. An older PC does not tell.
List<String> stillRunning(Map<dynamic, dynamic>? session) {
  final names = session?['background'];
  if (names is! List || session?['alive'] == false) return const [];
  return [
    for (final name in names)
      name is String && name.isNotEmpty ? name : 'A command in the background',
  ];
}

/// Whether that is all that goes on: no reply, no question and no failure.
bool onlyStillRunning(Map<dynamic, dynamic>? session) =>
    ['ready', 'open', 'idle'].contains(session?['state']) &&
    stillRunning(session).isNotEmpty;

/// Asks before a change that starts the program of a chat again and so ends
/// what still runs in it.
Future<bool> mayRestart(
  BuildContext context,
  Map<dynamic, dynamic> session, {
  required String title,
  required String action,
}) async {
  final names = stillRunning(session);
  if (names.isEmpty) return true;
  final go = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(title),
      scrollable: true,
      content: Text(
        'Still running in this chat: ${names.join(', ')}.\n\nThe chat starts again for this, and what runs in it stops.',
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(ctx),
          child: const Text('Keep running'),
        ),
        TextButton(
          onPressed: () => Navigator.pop(ctx, true),
          child: Text(action),
        ),
      ],
    ),
  );
  return go ?? false;
}

/// The end of a chat whose reply is finished while something goes on.
class ChatStillRunning extends StatelessWidget {
  const ChatStillRunning({super.key, required this.names});
  final List<String> names;

  @override
  Widget build(BuildContext context) => Semantics(
    container: true,
    liveRegion: true,
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Padding(
          padding: EdgeInsets.only(left: 3, top: 1),
          child: Icon(Icons.terminal, size: 20, color: runningColor),
        ),
        const SizedBox(width: 13),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Still running',
                style: TextStyle(color: runningColor, fontSize: 14, height: 1.5),
              ),
              for (final name in names)
                Text(
                  name,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(color: muted, fontSize: 14, height: 1.4),
                ),
            ],
          ),
        ),
      ],
    ),
  );
}
