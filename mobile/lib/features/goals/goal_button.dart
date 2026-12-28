import 'dart:async';

import 'package:flutter/material.dart';

import '../../dock_client.dart';
import '../../dock_style.dart';
import '../console/composer_controller.dart';
import 'goal.dart';
import 'goal_page.dart';

/// Keep going, in the message box: the next message says what should be
/// finished. While a console is at it, this opens the page with the pictures.
class GoalButton extends StatelessWidget {
  const GoalButton({super.key, required this.client, required this.session, required this.composer});
  final DockClient client;
  final Map<String, dynamic> session;
  final ComposerController composer;

  @override
  Widget build(BuildContext context) {
    final goal = Goal.ofConsole(client, session['consoleKey']);
    // The panel above has its own way out.
    if (goal?.settingUp ?? false) return const SizedBox.shrink();
    final busy = goal != null && goal.state != 'done';
    final lit = busy || composer.asksGoal;
    final still = MediaQuery.disableAnimationsOf(context);
    return AnimatedContainer(
      duration: Duration(milliseconds: still ? 0 : 180),
      decoration: BoxDecoration(
        color: lit ? blue : blue.withValues(alpha: 0),
        borderRadius: BorderRadius.circular(DockRadius.inset),
        boxShadow: [if (lit) BoxShadow(color: blue.withValues(alpha: .4), blurRadius: 18)],
      ),
      child: IconButton(
        key: const ValueKey('composer-goal'),
        tooltip: 'Keep going until finished',
        isSelected: lit,
        onPressed: () {
          if (busy) {
            unawaited(showGoalPage(context, client, goal.consoleKey, '${session['provider']}'));
          } else {
            composer.toggleGoal();
            if (composer.asksGoal) composer.focus.requestFocus();
          }
        },
        icon: Icon(Icons.all_inclusive, color: lit ? ink : blue),
      ),
    );
  }
}
