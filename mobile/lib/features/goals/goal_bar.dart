import 'dart:async';

import 'package:flutter/material.dart';

import '../../dock_client.dart';
import '../../dock_style.dart';
import '../console/composer_controller.dart' show RunAction;
import '../console/glow_tap.dart';
import 'goal.dart';
import 'goal_page.dart';
import 'goal_parts.dart';

/// Above the chat while a console keeps going: how far it is and what happens
/// now. It opens the page with the pictures.
class GoalBar extends StatelessWidget {
  const GoalBar({super.key, required this.client, required this.session, required this.run});
  final DockClient client;
  final Map<String, dynamic> session;
  final RunAction run;

  @override
  Widget build(BuildContext context) {
    final goal = Goal.ofConsole(client, session['consoleKey']);
    if (goal == null || goal.settingUp || !client.connected) return const SizedBox.shrink();
    final (label, icon, action) = switch (goal.state) {
      'paused' => ('Go on', Icons.play_arrow_rounded, 'resume'),
      'yours' => ('', Icons.chevron_right, ''),
      'done' => ('Close', Icons.close, 'close'),
      _ => ('Pause', Icons.pause_rounded, 'pause'),
    };
    final yours = goal.state == 'yours', silent = goal.pulse?.quiet == true;
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 0, 10, 6),
      child: GlowTap(
        key: const ValueKey('goal-bar'),
        radius: DockRadius.panel,
        glow: yours ? goalViolet.withValues(alpha: .35) : null,
        ground: const ColoredBox(color: goalCard),
        onTap: () => unawaited(showGoalPage(context, client, goal.consoleKey, '${session['provider']}')),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 4, 4, 11),
          child: Column(
            children: [
              Row(
                children: [
                  ExcludeSemantics(
                    child: Icon(
                      goal.state == 'done' ? Icons.check_circle_outline : Icons.all_inclusive,
                      color: goal.state == 'done' ? goalGreen : yours ? goalViolet : silent ? goalSilent : blue,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      goal.barLine(context),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontWeight: FontWeight.w600, height: 1.25),
                    ),
                  ),
                  if (action.isEmpty)
                    const SizedBox.square(dimension: 48, child: ExcludeSemantics(child: Icon(Icons.chevron_right)))
                  else
                    IconButton(
                      key: const ValueKey('goal-bar-action'),
                      tooltip: label,
                      onPressed: () => unawaited(run(() => client.request('goals.$action', {'id': goal.id}))),
                      icon: Icon(icon),
                    ),
                ],
              ),
              Padding(padding: const EdgeInsets.only(right: 10), child: GoalProgress(goal)),
            ],
          ),
        ),
      ),
    );
  }
}
