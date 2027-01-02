import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/features/schedules/schedule.dart';
import 'package:agent_dock_mobile/features/schedules/schedule_form.dart';
import 'package:agent_dock_mobile/features/schedules/schedules_page.dart';
import 'package:agent_dock_mobile/main.dart';

import 'schedule_samples.dart';
import 'widget_test.dart' show FakeDock;

const _agents = {
  'defaultProvider': 'claude',
  'defaultFolder': r'C:\Projects\Test',
  'projects': [
    {'id': 'shop', 'name': 'Corner shop', 'openedAt': 2, 'folders': [{'path': r'C:\shop', 'label': ''}, {'path': r'C:\shop\site', 'label': 'Website'}]},
    {'id': 'notes', 'name': 'Lecture notes', 'openedAt': 1, 'folders': [{'path': r'C:\notes', 'label': ''}]},
  ],
  'agents': [
    {'id': 'claude', 'name': 'Claude Code', 'installed': true, 'accounts': [{'id': 'claude:default', 'label': 'Claude Code'}, {'id': 'claude-work', 'label': 'Work'}]},
    {'id': 'codex', 'name': 'Codex', 'installed': true},
    {'id': 'kiro', 'name': 'Kiro', 'installed': true},
    {'id': 'opencode', 'name': 'OpenCode', 'installed': false},
  ],
};

class SchedulesDock extends FakeDock {
  SchedulesDock([List<Map<String, dynamic>> schedules = const []]) {
    state['capabilities'] = ['schedules', 'projects.read'];
    state['projects'] = [{'id': 'shop', 'name': 'Corner shop', 'color': '#8bd6b0', 'status': 'active'}];
    state['usage'] = [{'id': 'claude-work', 'provider': 'claude', 'label': 'Work', 'windows': <dynamic>[]}];
    requestResults['console.agents'] = _agents;
    requestResults['projects.list'] = <dynamic>[];
    show(schedules);
    onRequest = (method, _) async {
      if (method == refuses) throw StateError(reason);
      await answer?.future;
    };
  }
  String refuses = '', reason = 'It is running already.';
  Completer<void>? answer;

  void show(List<Map<String, dynamic>> schedules) {
    state = {...state, 'schedules': schedules};
    notifyListeners();
  }

  /// What was sent to the PC for a method, the last time.
  Map<String, dynamic>? last(String method) => calls.contains(method) ? payloads[calls.lastIndexOf(method)] : null;
}

void main() {
  Future<SchedulesDock> open(WidgetTester tester, [List<Map<String, dynamic>> schedules = const [], double height = 900]) async {
    tester.view.physicalSize = Size(400, height);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final client = SchedulesDock(schedules);
    addTearDown(client.dispose);
    await tester.pumpWidget(MaterialApp(home: SchedulesPage(client: client)));
    await tester.pumpAndSettle();
    return client;
  }

  Finder card(String id) => find.byKey(ValueKey('schedule-$id'));
  Finder within(String id, String text) => find.descendant(of: card(id), matching: find.text(text));
  Future<void> press(WidgetTester tester, Finder target) async {
    await tester.ensureVisible(target);
    await tester.pumpAndSettle();
    await tester.tap(target);
  }

  test('times read as on the PC', () {
    final now = DateTime(2027, 1, 1, 8);
    String near(int day, [int month = 1, int year = 2027]) => nearTime(DateTime(year, month, day, 9, 5), now);
    expect([near(1), near(2), near(31, 12, 2026), near(4), near(8), near(8, 3), near(20, 12, 2026)], [
      'today at 09:05', 'tomorrow at 09:05', 'yesterday at 09:05', 'Monday at 09:05', '8 January at 09:05', '8 March at 09:05', '20 December 2026 at 09:05',
    ]);
  });

  test('a run says what happened in one sentence', () {
    final now = DateTime.now();
    String words(String state, [Map<String, dynamic> more = const {}]) => ScheduleRun(run('r', 0, state, more: more)).words(now);
    final later = now.add(const Duration(hours: 1));
    expect(words('waiting', {'until': later.millisecondsSinceEpoch}), 'The limit of its account is used up. It goes on ${nearTime(later, now)}.');
    expect(words('asking'), 'The agent waits for your answer.');
    expect(words('done', {'summary': 'All tests pass.'}), 'All tests pass.');
    expect(words('skipped', {'reason': 'The run before it was still at work.', 'times': 3}), 'The run before it was still at work. This happened 3 times in a row.');
  });

  testWidgets('what an agent suggests is read before the yes', (tester) async {
    final client = await open(tester, scheduleSamples());
    expect(find.text('Suggested by your agents'), findsOneWidget);
    expect(within('s-links', 'From the console \u201cCheckout page\u201d'), findsOneWidget);
    expect(find.textContaining('Do not change any files.'), findsOneWidget);
    expect(find.descendant(of: card('s-links'), matching: find.byType(Switch)), findsNothing);

    await press(tester, within('s-links', 'Turn on'));
    await tester.pumpAndSettle();
    expect(client.last('schedules.turn'), {'id': 's-links', 'on': true});

    await press(tester, within('s-links', 'Delete'));
    await tester.pumpAndSettle();
    expect(client.last('schedules.remove'), {'id': 's-links'});
    client.show(scheduleSamples().skip(1).toList());
    await tester.pumpAndSettle();
    expect(find.text('Suggested by your agents'), findsNothing);
  });

  testWidgets('the switch moves at once, and goes back with a reason when the PC refuses', (tester) async {
    final client = await open(tester, [scheduleSamples().last]);
    final button = find.byKey(const ValueKey('turn-s-local'));
    client.answer = Completer();
    await press(tester, button);
    await tester.pump();
    expect(tester.widget<Switch>(button).value, isTrue);
    client.answer!.complete();
    client.answer = null;
    await tester.pumpAndSettle();
    expect(client.last('schedules.turn'), {'id': 's-local', 'on': true});

    client.refuses = 'schedules.turn';
    client.reason = 'This time is over. Change the schedule to a new one.';
    await press(tester, button);
    await tester.pumpAndSettle();
    expect(tester.widget<Switch>(button).value, isFalse);
    expect(within('s-local', 'This time is over. Change the schedule to a new one.'), findsOneWidget);
  });

  testWidgets('runs start, stop and open their chat', (tester) async {
    final client = await open(tester, scheduleSamples().skip(1).toList(), 2400);
    // One press is one run, also when the PC takes its time.
    client.answer = Completer();
    await press(tester, within('s-morning', 'Run now'));
    await tester.pump();
    await tester.tap(within('s-morning', 'Run now'));
    await tester.pump();
    client.answer!.complete();
    client.answer = null;
    await tester.pumpAndSettle();
    expect(client.calls.where((call) => call == 'schedules.run'), hasLength(1));

    client.refuses = 'schedules.run';
    await press(tester, within('s-tests', 'Run now'));
    await tester.pumpAndSettle();
    expect(within('s-tests', 'It is running already.'), findsOneWidget);
    expect(within('s-morning', 'It is running already.'), findsNothing);

    // What the agent does already is stopped in its chat.
    expect(within('s-tests', 'Stop'), findsNothing);
    await press(tester, within('s-notes', 'Stop waiting'));
    await tester.pumpAndSettle();
    expect(client.last('schedules.cancel')!['id'], 's-notes');

    client.requestResults['schedules.open'] = {'id': 'session-3'};
    await press(tester, within('s-tests', 'Open chat'));
    await tester.pumpAndSettle();
    expect(client.last('schedules.open'), {'id': 's-tests', 'runId': 'r-t1'});
    expect(client.selected, 'session-3');
  });

  testWidgets('earlier runs open on request', (tester) async {
    await open(tester, [scheduleSamples()[1]]);
    expect(find.text('You stopped it.'), findsNothing);
    await press(tester, find.text('3 earlier runs'));
    await tester.pumpAndSettle();
    expect(find.text('You stopped it.'), findsOneWidget);
    expect(find.textContaining('This happened 3 times in a row.'), findsOneWidget);
    await press(tester, find.text('3 earlier runs'));
    await tester.pumpAndSettle();
    expect(find.text('You stopped it.'), findsNothing);
  });

  testWidgets('a new schedule is written, and what was begun stays', (tester) async {
    final client = await open(tester);
    expect(find.byTooltip('New schedule'), findsNothing, reason: 'the button on the page does it');
    await tester.tap(find.text('New schedule'));
    await tester.pumpAndSettle();
    final text = find.byKey(const ValueKey('schedule-text')), save = find.byKey(const ValueKey('schedule-save'));

    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(find.text('Write what the agent should do.'), findsOneWidget);
    expect(client.last('schedules.put'), isNull);

    await tester.enterText(text, 'Check the orders');
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();
    await tester.tap(find.text('New schedule'));
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(text).controller!.text, 'Check the orders');

    // The agent that is used most, and the project that was opened last.
    await tester.drag(find.byType(ListView), const Offset(0, -400));
    await tester.pumpAndSettle();
    expect(find.text('Claude Code'), findsOneWidget);
    expect(find.text('Corner shop'), findsOneWidget);
    await press(tester, find.text('Agent'));
    await tester.pumpAndSettle();
    expect(find.text('Kiro'), findsNothing, reason: 'it does not say when it is done');
    expect(find.text('OpenCode'), findsNothing, reason: 'it is not installed');
    await tester.tap(find.text('Claude Code, Work'));
    await tester.pumpAndSettle();
    await press(tester, find.text('Model'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Test Model B'));
    await tester.pumpAndSettle();
    await press(tester, find.text('Project'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Corner shop').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Website'));
    await tester.pumpAndSettle();

    await press(tester, find.byKey(const ValueKey('day-3')));
    await tester.pumpAndSettle();
    await press(tester, find.text('Again'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Every 4 hours'));
    await tester.pumpAndSettle();
    expect(find.text('18:00'), findsOneWidget);

    client.refuses = 'schedules.put';
    client.reason = 'The day ends before the first run.';
    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(find.text('The day ends before the first run.'), findsOneWidget);
    client.refuses = '';
    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(client.last('schedules.put'), {
      'name': '', 'text': 'Check the orders', 'chat': 'new', 'late': true,
      'when': {'kind': 'days', 'days': [1, 2, 4, 5], 'time': '09:00', 'hours': 4, 'to': '18:00'},
      'launch': {'provider': 'claude', 'accountId': 'claude-work', 'model': 'test-model-b', 'projectId': 'shop', 'folderIndex': 1},
    });
    expect(find.byType(ScheduleForm), findsNothing);

    await tester.tap(find.text('New schedule'));
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(text).controller!.text, isEmpty);
  });

  testWidgets('a change sends only what was changed', (tester) async {
    final client = await open(tester, scheduleSamples().skip(1).toList());
    client.refuses = 'console.agents';
    await press(tester, within('s-morning', 'Edit'));
    await tester.pumpAndSettle();
    expect(find.text('Could not load your agents and projects.'), findsOneWidget);
    await tester.enterText(find.byKey(const ValueKey('schedule-name')), 'What is new');
    await tester.tap(find.byKey(const ValueKey('schedule-save')));
    await tester.pumpAndSettle();
    final sent = client.last('schedules.put')!;
    expect([sent['id'], sent['name'], sent['chat'], sent['launch'], sent.containsKey('on')], ['s-morning', 'What is new', 'same', isEmpty, isFalse]);

    // The same when the list is there, and another account keeps the model.
    client.refuses = '';
    await press(tester, within('s-morning', 'Edit'));
    await tester.pumpAndSettle();
    await press(tester, find.text('Agent'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Claude Code').last);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('schedule-save')));
    await tester.pumpAndSettle();
    expect(client.last('schedules.put')!['launch'], {'provider': 'claude', 'accountId': null, 'model': 'claude-opus-5-6'});

    // Another agent has other models.
    await press(tester, within('s-morning', 'Edit'));
    await tester.pumpAndSettle();
    await press(tester, find.text('Agent'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Codex').last);
    await tester.pumpAndSettle();
    await press(tester, find.text('Project'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('No project').last);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('schedule-save')));
    await tester.pumpAndSettle();
    expect(client.last('schedules.put')!['launch'], {'provider': 'codex', 'accountId': null, 'model': '', 'projectId': null, 'folderIndex': 0});
  });

  testWidgets('saving a suggestion turns it on, and a schedule goes after a question', (tester) async {
    final client = await open(tester, scheduleSamples());
    await press(tester, within('s-links', 'Edit'));
    await tester.pumpAndSettle();
    expect(find.text('Suggested schedule'), findsOneWidget);
    await tester.tap(find.text('Save and turn on'));
    await tester.pumpAndSettle();
    expect(client.last('schedules.put')!['on'], isTrue);

    await press(tester, within('s-morning', 'Edit'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Delete schedule'), 300, scrollable: find.byType(Scrollable).first);
    await press(tester, find.text('Delete schedule'));
    await tester.pumpAndSettle();
    expect(find.text('Delete \u201cMorning overview\u201d?'), findsOneWidget);
    await tester.tap(find.text('Keep'));
    await tester.pumpAndSettle();
    expect(client.last('schedules.remove'), isNull);
    await press(tester, find.text('Delete schedule'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Delete'));
    await tester.pumpAndSettle();
    expect(client.last('schedules.remove'), {'id': 's-morning'});
    expect(find.byType(ScheduleForm), findsNothing);
  });

  testWidgets('once has a date and a clock with 24 hours', (tester) async {
    final client = await open(tester, [scheduleSamples().last]);
    await press(tester, within('s-local', 'Edit'));
    await tester.pumpAndSettle();
    expect(find.text('Again'), findsNothing);
    expect(find.byKey(const ValueKey('day-1')), findsNothing);
    await press(tester, find.text('Time'));
    await tester.pumpAndSettle();
    expect(find.text('AM'), findsNothing);
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('schedule-save')));
    await tester.pumpAndSettle();
    final sent = client.last('schedules.put')!;
    expect([sent['when'], sent['late'], sent['launch'], sent.containsKey('on')], [{'kind': 'once', 'date': '2027-03-08', 'time': '07:15'}, isFalse, isEmpty, isFalse]);
  });

  testWidgets('Projects leads there, with what waits for the person', (tester) async {
    final client = SchedulesDock(scheduleSamples());
    addTearDown(client.dispose);
    await tester.pumpWidget(DockApp(client: client));
    await tester.pumpAndSettle();
    final bar = find.byType(NavigationBar);
    expect(find.descendant(of: bar, matching: find.text('1')), findsOneWidget);
    await tester.tap(find.descendant(of: bar, matching: find.byIcon(Icons.folder_outlined)));
    await tester.pumpAndSettle();
    expect(find.text('1 running, 1 needs you'), findsOneWidget);
    await tester.tap(find.text('Schedules'));
    await tester.pumpAndSettle();
    expect(find.byType(SchedulesPage), findsOneWidget);
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();

    // An older PC has none.
    client.state = {...client.state, 'capabilities': ['projects.read']}..remove('schedules');
    client.notifyListeners();
    await tester.pumpAndSettle();
    expect(find.descendant(of: bar, matching: find.text('1')), findsNothing);
  });

  testWidgets('the focus stays on the page when a pressed button goes', (tester) async {
    final client = await open(tester, scheduleSamples());
    final delete = find.ancestor(of: within('s-links', 'Delete'), matching: find.byWidgetPredicate((widget) => widget is ButtonStyleButton));
    Focus.of(tester.element(within('s-links', 'Delete'))).requestFocus();
    await tester.pumpAndSettle();
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.pumpAndSettle();
    expect(client.last('schedules.remove'), {'id': 's-links'});
    client.show(scheduleSamples().skip(1).toList());
    await tester.pumpAndSettle();
    expect(delete, findsNothing);
    expect(FocusManager.instance.primaryFocus?.context, isNotNull);
  });
}
