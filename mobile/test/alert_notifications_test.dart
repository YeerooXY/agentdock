import 'dart:convert';

import 'package:agent_dock_mobile/app/dock_home.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

import 'widget_test.dart' show FakeDock;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('agentdock/background');
  final calls = <MethodCall>[];

  /// The tapped notification, as Android gives it to the app.
  Object? opened;
  setUp(() {
    calls.clear();
    opened = null;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(channel, (call) async {
          calls.add(call);
          return call.method == 'opened' ? opened : null;
        });
  });
  tearDown(() => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
      .setMockMethodCallHandler(channel, null));

  String state(List<Map<String, Object?>> alerts) => jsonEncode({
    'type': 'state',
    'state': {'sessions': <Object>[], 'capabilities': <String>[], 'alerts': alerts},
  });

  test('alerts carry what the agent said and replace per console', () async {
    final c = FakeDock();
    addTearDown(c.dispose);
    c.stayConnected = true;
    c.foreground = false;
    c.handleMessage(state([
      {'id': 'a1', 'title': 'Robonslaught is ready', 'message': 'All 435 tests pass; merged.', 'sessionId': 's1'},
    ]));
    c.handleMessage(state([
      {'id': 'a1', 'title': 'Robonslaught is ready', 'message': 'All 435 tests pass; merged.', 'sessionId': 's1'},
      {'id': 'a2', 'title': 'Robonslaught needs you', 'message': 'Claude needs your permission to use Bash', 'sessionId': 's1'},
      {'id': 'a3', 'title': 'Old host alert', 'sessionId': null},
    ]));
    await Future<void>.delayed(Duration.zero);
    final posted = calls.where((x) => x.method == 'notify').map((x) => x.arguments as Map).toList();
    expect(posted.map((x) => x['title']), ['Robonslaught is ready', 'Robonslaught needs you', 'Old host alert']);
    expect(posted[0]['text'], 'All 435 tests pass; merged.');
    expect(posted[1]['text'], 'Claude needs your permission to use Bash');
    expect(posted[0]['key'], posted[1]['key'], reason: 'one notification per console');
    expect(posted[2]['key'], isNot(posted[0]['key']));
    expect(posted[2]['text'], '');
    expect(posted[0]['session'], 's1', reason: 'a tap opens this console');
    expect(posted[2].containsKey('session'), isFalse);
  });

  FakeDock bakery() => FakeDock()
    ..stayConnected = true
    ..state = {
      'sessions': [
        for (final (slot, id) in ['one', 'two', 'three'].indexed)
          {'id': id, 'name': 'Oven $id', 'provider': 'Claude', 'slot': slot + 1, 'state': 'ready'},
      ],
    };

  test('a tapped notification shows its console and leaves the others', () async {
    final c = bakery();
    addTearDown(c.dispose);
    opened = {'pc': '', 'session': 'two'};
    c.setForeground(true);
    await Future<void>.delayed(Duration.zero);
    expect(c.selected, 'two');
    expect(c.openedSignal.count, 1);
    expect(
      [for (final x in calls) if (x.method == 'clear') (x.arguments as Map?)?['key']],
      [':two'],
      reason: 'the notifications of the other consoles stay',
    );
  });

  test('a console that is gone or a PC that is not paired changes nothing', () async {
    final c = bakery();
    addTearDown(c.dispose);
    for (final target in [
      {'pc': '', 'session': 'closed'},
      {'pc': 'f' * 64, 'session': 'two'},
      {'pc': null, 'session': null},
    ]) {
      calls.clear();
      opened = target;
      c.setForeground(true);
      await Future<void>.delayed(Duration.zero);
      expect(c.selected, 'one');
      expect(calls.where((x) => x.method == 'clear').single.arguments, isNull);
    }
    expect(c.openedSignal.count, 0);
  });

  testWidgets('a tapped notification comes before an open page', (tester) async {
    final c = bakery();
    addTearDown(c.dispose);
    await tester.pumpWidget(MaterialApp(home: DockHome(client: c)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Settings').last);
    await tester.pumpAndSettle();
    expect(find.text('Oven three'), findsNothing);
    // The connection from before the phone was put away is often gone.
    c.onRequest = (method, _) async {
      if (method == 'subscribe') throw StateError('The connection was lost.');
    };
    opened = {'pc': '', 'session': 'three'};
    c.setForeground(true);
    await tester.pumpAndSettle();
    expect(c.selected, 'three');
    expect(find.text('Oven three'), findsWidgets);
  });

  testWidgets('a tap on several notifications together shows the list of consoles', (tester) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.625;
    addTearDown(tester.view.reset);
    final c = bakery();
    addTearDown(c.dispose);
    await tester.pumpWidget(MaterialApp(home: DockHome(client: c)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Settings').last);
    await tester.pumpAndSettle();
    opened = {'pc': '', 'session': ''};
    c.setForeground(true);
    await tester.pumpAndSettle();
    for (final id in ['one', 'two', 'three']) {
      expect(find.text('Oven $id'), findsOneWidget);
    }
    expect(c.selected, 'one');
    expect(calls.where((x) => x.method == 'clear').single.arguments, isNull);
  });

  test('opening the app clears posted alerts', () async {
    final c = FakeDock();
    addTearDown(c.dispose);
    c.setForeground(true);
    await Future<void>.delayed(Duration.zero);
    expect(calls.map((x) => x.method), contains('clear'));
  });
}
