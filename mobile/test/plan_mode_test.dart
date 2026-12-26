import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/main.dart';
import 'package:agent_dock_mobile/tasks_page.dart';

import 'widget_test.dart' show FakeDock, enterChat;

void main() {
  testWidgets('Plan this sends the typed message from the open console', (
    tester,
  ) async {
    final c = FakeDock();
    addTearDown(c.dispose);
    c.state['capabilities'] = [
      ...(c.state['capabilities'] as List? ?? const []),
      'tasks.plan',
    ];
    await tester.pumpWidget(DockApp(client: c));
    await enterChat(tester);
    await tester.tap(find.byTooltip('More actions').last);
    await tester.pumpAndSettle();
    final empty = tester.widget<ListTile>(
      find.byKey(const ValueKey('composer-plan')),
    );
    expect(empty.enabled, isFalse, reason: 'nothing typed yet');
    expect(find.text('Type what you want done first'), findsOneWidget);
    await tester.tapAt(const Offset(10, 30));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField).last, 'Split the refactor');
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('More actions').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Plan this'));
    await tester.pumpAndSettle();
    final payload = c.payloads[c.calls.indexOf('tasks.plan')];
    expect(payload['text'], 'Split the refactor');
    expect(payload['consoleId'], isNotEmpty);
    expect(tester.widget<TextField>(find.byType(TextField).last).controller!.text, isEmpty);
    expect(find.text('Planning. Approve the plan in Tasks.'), findsOneWidget);
  });

  testWidgets('a ready plan lists its items and Approve sends the task id', (
    tester,
  ) async {
    final c = FakeDock();
    addTearDown(c.dispose);
    c.state['capabilities'] = ['tasks.actions'];
    c.state['tasks'] = [
      {
        'id': 'p1',
        'title': 'Download priority',
        'state': 'plan-ready',
        'kind': 'plan',
        'startedAt': 1700000000000,
        'plan': {
          'contracts': 'Keep worker limits.',
          'items': [
            {
              'id': 'queue',
              'title': 'Pause one background download',
              'kind': 'build',
              'size': 'medium',
              'criteria': 'Pause exactly one background song.',
              'worker': {'label': 'Codex', 'model': 'gpt-6.1-sol'},
            },
            {
              'id': 'why',
              'title': 'Can a paused song lose progress?',
              'kind': 'question',
              'answer': 'No, partial files are kept.',
            },
          ],
        },
      },
    ];
    await tester.pumpWidget(MaterialApp(home: TasksPage(client: c)));
    await tester.pumpAndSettle();
    expect(find.text('Plan: 1 task'), findsOneWidget, reason: 'questions are not tasks');
    expect(find.text('Pause one background download'), findsOneWidget);
    expect(find.text('Build, medium, Codex, gpt-6.1-sol'), findsOneWidget);
    await tester.tap(find.text('Can a paused song lose progress?'));
    await tester.pumpAndSettle();
    expect(find.text('No, partial files are kept.'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('approve-p1')));
    await tester.pumpAndSettle();
    expect(c.payloads[c.calls.indexOf('tasks.approve')], {'id': 'p1'});
  });

  testWidgets('a stopped plan shows its steps and goes on the way the owner chooses', (tester) async {
    final c = FakeDock();
    addTearDown(c.dispose);
    Map<String, dynamic> plan(Map<String, dynamic>? stopped, {String state = 'needs-you'}) => {
      'id': 'p2',
      'title': 'Add a currency switch',
      'state': state,
      'kind': 'plan',
      'startedAt': 1700000000000,
      'implementer': {'label': 'Claude', 'model': 'sonnet'},
      'error': 'Add the switch: Checks failed (exit 1). One more task waits.',
      'stopped': stopped,
      'plan': {
        'checks': 'npm test',
        'items': [
          {'id': 'store', 'title': 'Keep the currency', 'state': 'done', 'criteria': 'It is saved.', 'worker': {'accountId': 'opencode:strata', 'label': 'qwen3-coder (local)', 'model': 'strata/local'}},
          {'id': 'switch', 'title': 'Add the switch', 'state': 'stopped', 'criteria': 'It shows.', 'steps': ['Add a select.', 'Save the choice.'], 'files': ['src/header.js']},
          {'id': 'prices', 'title': 'Use the currency', 'state': 'waiting', 'criteria': 'Everywhere.'},
        ],
      },
    };
    c.state['capabilities'] = ['tasks.actions'];
    c.state['tasks'] = [plan({'kind': 'failed', 'task': 'Add the switch', 'other': 'Claude Work'})];
    await tester.pumpWidget(MaterialApp(home: TasksPage(client: c)));
    await tester.pumpAndSettle();
    expect(find.text('Try again'), findsNothing, reason: 'an older PC cannot continue plans from the phone');
    expect(find.text('Planned by Claude'), findsOneWidget);
    expect(find.textContaining('Took'), findsNothing, reason: 'the plan has not ended');
    c.state['capabilities'] = ['tasks.actions', 'tasks.continue'];
    c.notifyListeners();
    await tester.pumpAndSettle();
    expect(find.text('Plan: 1 of 3 tasks done'), findsOneWidget);
    await tester.tap(find.text('Plan: 1 of 3 tasks done'));
    await tester.pumpAndSettle();
    expect(find.text('Done, qwen3-coder (local)'), findsOneWidget, reason: 'the local model has one name');
    expect(find.text('Waiting'), findsOneWidget);
    expect(find.text('2. Save the choice.'), findsNothing, reason: 'the items start closed');
    await tester.ensureVisible(find.text('Add the switch'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Add the switch'));
    await tester.pumpAndSettle();
    expect(find.text('2. Save the choice.'), findsOneWidget);
    expect(find.text('Files: src/header.js'), findsOneWidget);
    await tester.ensureVisible(find.byKey(const ValueKey('other-p2')));
    await tester.pumpAndSettle();
    expect(tester.getSize(find.byKey(const ValueKey('other-p2'))).height, greaterThanOrEqualTo(44));
    await tester.tap(find.text('Give it to Claude Work'));
    await tester.pumpAndSettle();
    expect(c.payloads[c.calls.indexOf('tasks.continue')], {'id': 'p2', 'how': 'other'});
    // Nobody else is free: say so, and trying again is the main button.
    c.state['tasks'] = [plan({'kind': 'failed', 'task': 'Add the switch', 'other': null})];
    c.notifyListeners();
    await tester.pumpAndSettle();
    expect(find.text('No other account is free for this task.'), findsOneWidget);
    expect(find.widgetWithText(FilledButton, 'Try again'), findsOneWidget);
    await tester.tap(find.text('Leave it out'));
    await tester.pumpAndSettle();
    expect(c.payloads.last, {'id': 'p2', 'how': 'skip'});
    c.state['tasks'] = [plan({'kind': 'closed', 'task': 'Add the switch', 'other': null}, state: 'stopped')];
    c.notifyListeners();
    await tester.pumpAndSettle();
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();
    expect(c.payloads.last, {'id': 'p2', 'how': 'same'});
  });
}
