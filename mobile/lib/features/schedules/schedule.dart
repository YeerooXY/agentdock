import 'package:flutter/material.dart';

import '../../account_usage.dart';
import '../../agent_identity.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import '../console/start_tiles.dart' show localAccount;

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const _months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

String clockTime(DateTime at) => '${'${at.hour}'.padLeft(2, '0')}:${'${at.minute}'.padLeft(2, '0')}';
String dayOf(DateTime at) => '${at.day} ${_months[at.month - 1]}';
String capital(String text) => text.isEmpty ? text : text[0].toUpperCase() + text.substring(1);

/// A time in the words of the PC (src/ui/format.js): "today at 09:00",
/// "Monday at 09:00" within a week and "3 January at 09:00" after that.
String nearTime(DateTime at, DateTime now) {
  final days = DateTime.utc(at.year, at.month, at.day).difference(DateTime.utc(now.year, now.month, now.day)).inDays;
  final day = switch (days) {
    -1 => 'yesterday',
    0 => 'today',
    1 => 'tomorrow',
    _ when days.abs() < 7 => weekdays[at.weekday - 1],
    _ => at.year == now.year ? dayOf(at) : '${dayOf(at)} ${at.year}',
  };
  return '$day at ${clockTime(at)}';
}

/// One run of a schedule, in the words of the PC (src/schedules-ui.js).
class ScheduleRun {
  ScheduleRun(Map value)
    : id = '${value['id']}',
      state = '${value['state']}',
      at = usageDate(value['at']) ?? DateTime.now(),
      until = usageDate(value['until']),
      times = value['times'] as int? ?? 1,
      hasChat = value['chat'] == true,
      stops = value['stops'] == true,
      _reason = '${value['reason'] ?? ''}',
      _summary = '${value['summary'] ?? ''}';
  final String id, state, _reason, _summary;
  final DateTime at;
  final DateTime? until;
  final int times;

  /// Its chat is open or can be opened again.
  final bool hasChat;

  /// It waits, or has not begun yet, so that it can still be stopped here.
  final bool stops;

  String get label => switch (state) {
    'waiting' => 'Waiting',
    'starting' => 'Starting',
    'working' => 'At work',
    'asking' => 'Needs you',
    'done' => 'Done',
    'failed' => 'Failed',
    'stopped' => 'Stopped',
    'skipped' => 'Left out',
    _ => capital(state),
  };

  Color get color => switch (state) {
    'starting' || 'working' => blue,
    'asking' => const Color(0xffffcd75),
    'done' => const Color(0xff74c69a),
    'failed' => const Color(0xffff8a94),
    _ => muted,
  };

  String words(DateTime now) {
    if (state == 'waiting') {
      final later = until == null ? 'later' : nearTime(until!, now);
      return _reason.isEmpty ? 'The limit of its account is used up. It goes on $later.' : '$_reason It tries again $later.';
    }
    if (state == 'asking') return _reason.isEmpty ? 'The agent waits for your answer.' : _reason;
    return '${_reason.isEmpty ? _summary : _reason}${times > 1 ? ' This happened $times times in a row.' : ''}';
  }
}

/// A message that the PC gives to an agent at a later time.
class Schedule {
  Schedule(Map value)
    : id = '${value['id']}',
      name = '${value['name'] ?? ''}',
      text = '${value['text'] ?? ''}',
      says = '${value['says'] ?? ''}',
      by = '${value['by'] ?? ''}',
      when = value['when'] as Map? ?? const {},
      launch = value['launch'] as Map? ?? const {},
      sameChat = value['chat'] == 'same',
      late = value['late'] != false,
      on = value['on'] == true,
      proposed = value['proposed'] == true,
      nextAt = usageDate(value['nextAt']),
      runs = [for (final run in (value['runs'] as List? ?? []).whereType<Map>()) ScheduleRun(run)];
  final String id, name, text, says, by;
  final Map when, launch;
  final bool sameChat, late, on;

  /// An agent suggested it, and the person has not answered yet.
  final bool proposed;
  final DateTime? nextAt;

  /// The newest first.
  final List<ScheduleRun> runs;

  bool get once => when['kind'] == 'once';
  String get rhythm => once ? 'Once on $says' : says;

  static List<Schedule> all(DockClient client) => [
    for (final value in (client.state['schedules'] as List? ?? []).whereType<Map>()) Schedule(value),
  ];
}

/// Runs that are at work, and the questions and suggestions that wait for the
/// person. The same count as on the PC (src/project-activity.js).
({int running, int attention}) scheduleCounts(DockClient client) {
  var running = 0, attention = 0;
  for (final item in Schedule.all(client)) {
    final state = item.runs.firstOrNull?.state;
    if (state == 'starting' || state == 'working') running++;
    if (state == 'asking') attention++;
    if (item.proposed) attention++;
  }
  return (running: running, attention: attention);
}

/// "1 running, 2 need you", or nothing.
String scheduleCountWords(({int running, int attention}) counts) => [
  if (counts.running > 0) '${counts.running} running',
  if (counts.attention > 0) attentionWords(counts.attention),
].join(', ');
String attentionWords(int count) => count == 1 ? '1 needs you' : '$count need you';

/// The account of a schedule as its console calls it.
String scheduleAccount(DockClient client, Map launch) {
  final provider = '${launch['provider'] ?? ''}', account = launch['accountId'] ?? '$provider:default';
  if (account == localAccount) return AgentIdentity.of('local').name;
  final known = (client.state['usage'] as List? ?? []).whereType<Map>().where((item) => item['id'] == account).firstOrNull;
  final label = '${known?['label'] ?? ''}';
  return label.isEmpty ? AgentIdentity.of(provider).name : label;
}

/// The picture that stands for the agent of a schedule.
String scheduleMark(Map launch) => launch['accountId'] == localAccount ? 'local' : '${launch['provider'] ?? ''}';
