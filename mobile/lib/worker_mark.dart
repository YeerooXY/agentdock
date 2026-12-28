import 'package:flutter/material.dart';

import 'agent_identity.dart';
import 'dock_client.dart';
import 'dock_style.dart';
import 'settings_rows.dart' show textOn;

/// An agent that Paddock started for a task, not a chat of the person.
bool isWorker(Map<String, dynamic> session) => session['taskId'] != null;

/// The console whose agent handed out the task of this worker. An older PC
/// does not name it, and it may be closed by now.
Map<String, dynamic>? workerLead(
  DockClient client,
  Map<String, dynamic> worker,
) {
  final task = (client.state['tasks'] as List? ?? [])
      .whereType<Map>()
      .where((task) => task['id'] == worker['taskId'])
      .firstOrNull;
  final key = task?['startedBy'];
  return key == null
      ? null
      : client.sessions
            .where((s) => !isWorker(s) && s['consoleKey'] == key)
            .firstOrNull;
}

/// The logo of a console's program. A worker carries a small robot on it.
class SessionMark extends StatelessWidget {
  const SessionMark(this.session, {super.key, this.size = 28});
  final Map<String, dynamic> session;
  final double size;

  @override
  Widget build(BuildContext context) {
    final mark = AgentMark(session['provider'] as String, size: size);
    if (!isWorker(session)) return mark;
    final badge = size * .62;
    // The title bar stretches what it shows. The robot stays on the logo.
    return Center(
      widthFactor: 1,
      heightFactor: 1,
      child: SizedBox.square(
        dimension: size,
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            mark,
            Positioned(
              right: -badge * .35,
              bottom: -badge * .3,
              child: Container(
                width: badge,
                height: badge,
                decoration: BoxDecoration(
                  color: blue,
                  borderRadius: BorderRadius.circular(badge * .32),
                  border: Border.all(color: ink, width: 1.5),
                ),
                child: Icon(
                  Icons.smart_toy,
                  size: badge * .68,
                  color: textOn(blue),
                  semanticLabel: 'Worker',
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
