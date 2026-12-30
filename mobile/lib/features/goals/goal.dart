import 'package:flutter/material.dart';

import '../../dock_client.dart';

/// How a point of the list is checked, with the icon that stands for it.
enum GoalCheck {
  tried('Paddock tries it', Icons.touch_app_outlined, Color(0xff8ab8ff)),
  looked('A second agent looks at pictures', Icons.visibility_outlined, Color(0xfff2bd77)),
  tested('', Icons.science_outlined, Color(0xff7bd3a3)),
  read('A second agent reads the code', Icons.description_outlined, Color(0xfff2bd77)),
  claimed('A second agent tries to disprove it', Icons.manage_search, Color(0xfff2bd77)),
  yours('You decide', Icons.person_outline, Color(0xffb9a8ff));

  const GoalCheck(this.label, this.icon, this.color);
  final String label;
  final IconData icon;
  final Color color;

  static GoalCheck of(Object? value) => switch (value) {
    'try' => tried,
    'look' => looked,
    'test' => tested,
    'claim' => claimed,
    'you' => yours,
    _ => read,
  };
}

/// One thing that has to be true at the end.
class GoalPoint {
  GoalPoint(Map value, {bool now = false})
    : id = '${value['id']}',
      text = '${value['text'] ?? ''}',
      check = GoalCheck.of(value['check']),
      command = '${value['command'] ?? ''}',
      status = '${value['status'] ?? 'wait'}',
      note = '${value['note'] ?? ''}',
      wrote = '${value['wrote'] ?? ''}',
      isNow = now && value['status'] != 'ok',
      pictures = [
        for (final item in (value['pictures'] as List? ?? []).whereType<Map>())
          (id: '${item['id']}', ratio: (item['ratio'] as num?)?.toDouble() ?? .46),
      ];
  final String id, text, command, status, note;

  /// What the agent left for the chats after this one.
  final String wrote;

  /// With one point at a time: the agent has this one now.
  final bool isNow;
  final GoalCheck check;
  final List<({String id, double ratio})> pictures;

  bool get isTrue => status == 'ok';
  bool get failed => status == 'bad';

  /// Who finds out, or the command that Paddock runs.
  String get how => check == GoalCheck.tested ? command : check.label;
}

/// What a console works on until all of it is true.
class Goal {
  Goal(Map value)
    : id = '${value['id']}',
      consoleKey = '${value['consoleKey']}',
      text = '${value['text'] ?? ''}',
      state = '${value['state']}',
      reason = '${value['reason'] ?? ''}',
      stage = '${value['stage'] ?? ''}',
      round = value['round'] as int? ?? 0,
      minutes = value['minutes'] as int? ?? 240,
      startCommand = value['app'] is Map ? '${value['app']['start'] ?? ''}' : '',
      startedAt = _time(value['startedAt']),
      endedAt = _time(value['endedAt']),
      waitUntil = _time(value['waitUntil']),
      helper = value['helper'] is Map ? '${value['helper']['provider']}' : null,
      checker = '${value['checker'] ?? ''}',
      checkers = [
        for (final item in (value['checkers'] as List? ?? []).whereType<Map>())
          (id: '${item['id']}', label: '${item['label']}', provider: '${item['provider']}'),
      ],
      questions = [
        for (final item in (value['questions'] as List? ?? []).whereType<Map>())
          (question: '${item['question']}', options: [for (final option in item['options'] as List? ?? []) '$option']),
      ],
      points = [for (final item in (value['points'] as List? ?? []).whereType<Map>()) GoalPoint(item, now: item['id'] == value['now'])];

  final String id, consoleKey, text, state, reason, stage, startCommand;
  final int round, minutes;
  final DateTime? startedAt, endedAt, waitUntil;
  final String? helper;

  /// Who was chosen to check, or nobody in particular, and who can.
  final String checker;
  final List<({String id, String label, String provider})> checkers;
  final List<({String question, List<String> options})> questions;
  final List<GoalPoint> points;

  static DateTime? _time(Object? value) => value is int ? DateTime.fromMillisecondsSinceEpoch(value) : null;

  /// The list is still being agreed on, and the agent has not been told yet.
  bool get settingUp => const {'planning', 'asking', 'draft', 'failed'}.contains(state);
  bool get running => const {'working', 'checking', 'waiting'}.contains(state);
  int get trueCount => points.where((point) => point.isTrue).length;

  /// The newest result with a picture: what does not work yet comes first.
  GoalPoint? get shown =>
      points.where((point) => point.failed && point.pictures.isNotEmpty).firstOrNull ??
      points.where((point) => point.pictures.isNotEmpty).lastOrNull;

  /// What happens now, in a few words.
  String headline(BuildContext context) => switch (state) {
    'checking' => switch (stage) {
      'tests' => 'Running the tests',
      'app' => 'Trying it in the app',
      'code' => 'Reading the code',
      'claims' => 'Looking for mistakes in the text',
      _ => 'Checking the work',
    },
    'waiting' => waitUntil == null
        ? 'Waiting for the limit'
        : 'Limit used up. Goes on at ${TimeOfDay.fromDateTime(waitUntil!).format(context)}',
    'paused' => reason.isEmpty ? 'Paused' : reason,
    'yours' => 'Ready for you to look at',
    'done' => 'Finished',
    _ => trueCount == 0 ? 'Working on it' : count,
  };

  String get count => '$trueCount of ${points.length} are true';

  /// The same for the bar above the chat, where nothing else says which point
  /// it is.
  String barLine(BuildContext context) =>
      (state == 'working' ? points.where((point) => point.isNow).firstOrNull?.text : null) ?? headline(context);

  static Goal? ofConsole(DockClient client, Object? consoleKey) {
    for (final value in (client.state['goals'] as List? ?? []).whereType<Map>()) {
      if (value['consoleKey'] == consoleKey) return Goal(value);
    }
    return null;
  }

  /// Whether this console can work until something is finished.
  static bool canAsk(DockClient client, Map<String, dynamic> session) =>
      session['keepGoing'] == true && (client.state['capabilities'] as List? ?? []).contains('console.goals');
}

/// "4 hours" and "30 minutes".
String goalTime(int minutes) => minutes < 60
    ? '$minutes minutes'
    : minutes == 60
    ? '1 hour'
    : '${minutes ~/ 60} hours';

/// "1 h 12 min".
String goalElapsed(Duration time) {
  final minutes = time.inMinutes;
  return minutes < 60 ? '$minutes min' : '${minutes ~/ 60} h ${minutes % 60} min';
}
