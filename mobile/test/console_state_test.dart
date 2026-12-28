import 'package:agent_dock_mobile/console_state.dart';
import 'package:agent_dock_mobile/console_switcher.dart';
import 'package:agent_dock_mobile/features/console/chat_answering.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'widget_test.dart' show FakeDock;

Map<String, dynamic> account(num used, {String id = 'claude:default', int hours = 2}) => {
  'id': id,
  'provider': 'claude',
  'check': {'status': 'current', if (hours < 0) ...{'stale': true, 'staleReason': 'reset-passed'}},
  'windows': [
    {'key': 'five_hour', 'minutes': 300, 'usedPercent': used, 'resetsAt': DateTime.now().add(Duration(hours: hours)).millisecondsSinceEpoch},
  ],
};

String label(Map<String, dynamic>? session, [Object? usage]) => consoleStateLabel(session, usage).$1;

void main() {
  test('every state has its word', () {
    for (final (state, said, word) in [
      ('active', true, 'Working'),
      ('ready', true, 'Ready'),
      ('open', true, 'Seen'),
      ('open', false, 'New'),
      ('open', null, 'Open'), // An older PC does not say whether anything was written.
      ('attention', true, 'Needs you'),
      ('error', true, 'Failed'),
      ('ended', true, 'Ended'),
    ]) {
      expect(label({'provider': 'claude', 'state': state, 'said': ?said}), word);
    }
    for (final said in [true, false]) {
      expect(label({'provider': 'shell', 'state': 'open', 'said': said}), 'Open');
    }
    expect(label(null), 'Ended');
  });

  test('a used up account shows where the console has to wait for it', () {
    final full = [account(100)];
    expect(label({'provider': 'claude', 'state': 'ready', 'said': true}, full), 'Limit reached');
    expect(label({'provider': 'claude', 'state': 'open', 'said': true}, full), 'Limit reached');
    expect(label({'provider': 'claude', 'state': 'active'}, full), 'Working');
    expect(label({'provider': 'claude', 'state': 'attention'}, full), 'Needs you');
    expect(label({'provider': 'shell', 'state': 'open'}, full), 'Open');
    expect(label({'provider': 'claude', 'accountId': 'claude-work', 'state': 'ready'}, full), 'Ready');
    expect(label({'provider': 'claude', 'state': 'ready'}, [account(96)]), 'Ready');
    expect(label({'provider': 'claude', 'state': 'ready'}, [account(100, hours: -1)]), 'Ready');
  });

  test('a limit counts for the models that the console uses', () {
    Map<String, dynamic> window(String group, num used) => {
      'key': '$group-weekly',
      'modelGroup': group,
      'label': group,
      'usedPercent': used,
      'resetsAt': DateTime.now().add(const Duration(hours: 2)).millisecondsSinceEpoch,
    };
    final usage = [
      {'id': 'agy', 'provider': 'antigravity', 'check': {'status': 'current'}, 'windows': [window('gemini', 27), window('claude', 100)]},
    ];
    String word(String state, String group, {bool? reached}) =>
        label({'provider': 'antigravity', 'accountId': 'agy', 'state': state, 'limitGroup': group, 'limitReached': ?reached}, usage);
    expect(word('error', 'claude'), 'Limit reached');
    expect(word('error', 'gemini'), 'Failed');
    expect(word('ready', 'gemini'), 'Ready');
    // The agent's own menu about the limit is open.
    expect(word('attention', 'claude'), 'Needs you');
    expect(word('attention', 'claude', reached: true), 'Limit reached');
    expect(word('active', 'claude', reached: true), 'Working');
  });

  for (final scale in [1.0, 1.6]) {
    testWidgets('the menu shows the state of each console and follows it, text $scale', (tester) async {
      tester.view.physicalSize = const Size(360, 740);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final client = FakeDock();
      addTearDown(client.dispose);
      client.state['projects'] = [];
      client.state['usage'] = [account(100, id: 'claude-side')];
      client.state['sessions'] = [
        for (final (id, state, owner) in [('a', 'active', null), ('b', 'ready', null), ('c', 'attention', null), ('d', 'ready', 'claude-side'), ('e', 'open', null)])
          <String, dynamic>{'id': id, 'consoleKey': id, 'name': 'Projects', 'provider': 'claude', 'state': state, 'said': true, 'accountId': owner},
      ];
      await tester.pumpWidget(MaterialApp(
        builder: (context, child) => MediaQuery(data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(scale)), child: child!),
        home: Scaffold(body: ConsoleSwitcher(client: client, name: 'Projects', onOpened: () {}, onSelected: (_) {})),
      ));
      await tester.tap(find.byType(ConsoleSwitcher));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));
      for (final word in ['Working', 'Ready', 'Needs you', 'Limit reached', 'Seen']) {
        expect(find.text(word), findsOneWidget, reason: word);
      }
      expect(find.byType(AnsweringDots), findsOneWidget);
      (client.state['sessions'] as List)[0]['state'] = 'ready';
      client.notifyListeners();
      await tester.pumpAndSettle();
      expect(find.text('Working'), findsNothing);
      expect(find.text('Ready'), findsNWidgets(2));
      expect(find.byType(AnsweringDots), findsNothing);
      expect(tester.takeException(), isNull);
    });
  }
}
