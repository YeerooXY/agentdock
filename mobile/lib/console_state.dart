import 'package:flutter/material.dart';

import 'account_usage.dart';
import 'dock_client.dart';
import 'dock_style.dart';
import 'features/console/chat_answering.dart';
import 'features/console/still_running.dart';
import 'worker_mark.dart';

String consoleOverviewState(Map<String, dynamic> session) {
  if (session['alive'] == false) {
    return '${session['restoreError'] ?? ''}'.isNotEmpty ? 'error' : 'ended';
  }
  return switch (session['state']) {
    // A worker that stopped takes the state of its task.
    'needs-you' || 'needs-verification' => 'attention',
    final String state => state,
    _ => 'unknown',
  };
}

bool _agent(Map<String, dynamic> session) =>
    !['shell', 'custom'].contains(session['provider']);

/// Nothing goes on in this console before its account's limit resets.
bool _limited(Map<String, dynamic> session, Object? usage) =>
    _agent(session) &&
    consoleAllowance(session, usage, DateTime.now()).left == 0;

/// The state in words and its colour. [usage] is the list of accounts from the
/// PC, for a console whose account is used up.
(String, Color) consoleStateLabel(
  Map<String, dynamic>? session, [
  Object? usage,
]) {
  final state = session == null ? 'closed' : consoleOverviewState(session);
  if (session?['alive'] != false &&
      (['ready', 'open', 'idle', 'error'].contains(state) &&
              _limited(session!, usage) ||
          !['active', 'working'].contains(state) &&
              session?['limitReached'] == true)) {
    return ('Limit reached', const Color(0xffffa869));
  }
  if (onlyStillRunning(session)) return ('Still running', runningColor);
  return switch (state) {
    'working' || 'active' => ('Working', blue),
    'ready' => ('Ready', const Color(0xff74c69a)),
    'open' when isWorker(session!) => ('Waiting', muted),
    'open' || 'idle' => (
      // An older PC does not say whether anything was written.
      switch (_agent(session!) ? session['said'] : null) {
        true => 'Seen',
        false => 'New',
        _ => state == 'idle' ? 'Idle' : 'Open',
      },
      muted,
    ),
    'attention' => ('Needs you', const Color(0xffffcd75)),
    'error' => ('Failed', const Color(0xffff8a94)),
    'ended' || 'closed' => ('Ended', muted),
    _ => ('Unknown', muted),
  };
}

/// The state of a console in a list. It follows the console while it is shown.
class ConsoleStateLine extends StatelessWidget {
  const ConsoleStateLine({
    super.key,
    required this.client,
    required this.id,
    this.fontSize,
  });
  final DockClient client;
  final Object? id;
  final double? fontSize;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: client,
    builder: (context, _) {
      final session = client.sessions.where((s) => s['id'] == id).firstOrNull;
      final (label, color) = consoleStateLabel(session, client.state['usage']);
      return Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Flexible(
            child: Text(
              label,
              style: TextStyle(color: color, fontSize: fontSize),
            ),
          ),
          if (label == 'Working') ...[
            const SizedBox(width: 7),
            const AnsweringDots(size: 4),
          ],
        ],
      );
    },
  );
}
