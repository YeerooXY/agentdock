import 'package:agent_dock_mobile/app/dock_app.dart';
import 'package:agent_dock_mobile/core/protocol/request_tracker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'widget_test.dart' show FakeDock, enterChat;

FakeDock switchable({Map<String, dynamic> extra = const {}}) {
  final c = FakeDock();
  c.pairing = {'name': 'Test PC', 'pin': 'pc-cert'};
  c.state['sessions'] = [
    {
      'id': 'one',
      'name': 'Trader',
      'provider': 'codex',
      'slot': 1,
      'state': 'ready',
      'alive': true,
      'consoleKey': 'stable-console',
      'launchId': 'launch-a',
      'accountId': 'codex:alpha',
      'accountLabel': 'Alpha',
      'draftSupported': true,
      'switchTargets': [
        {'id': 'codex:beta', 'label': 'Beta', 'ready': true},
      ],
      ...extra,
    },
  ];
  c.screens['one'] = c.makeScreen('one')..terminal.write('Ready');
  return c;
}

void update(FakeDock c, Map<String, dynamic> fields) {
  c.state['sessions'] = [
    {...c.sessions.single, ...fields},
  ];
  c.notifyListeners();
}

Future<void> openMenu(WidgetTester tester) async {
  await tester.tap(find.byTooltip('More options'));
  await tester.pumpAndSettle();
}

void main() {
  test('a switch may take as long as the PC needs', () {
    for (final method in ['console.switch', 'console.settings']) {
      expect(RequestTracker.timeout(method), const Duration(minutes: 5));
    }
    expect(RequestTracker.timeout('input'), const Duration(seconds: 20));
  });

  testWidgets('the console names the step of a running switch', (tester) async {
    final c = switchable();
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await enterChat(tester);
    await tester.enterText(find.byType(TextField).last, 'my next message');
    await tester.pump();
    Finder send() => find.byTooltip('Send to console');
    IconButton sendButton() => tester.widget<IconButton>(
      find.ancestor(of: send(), matching: find.byType(IconButton)).first,
    );
    expect(sendButton().onPressed, isNotNull);

    update(c, {
      'switching': true,
      'switchTitle': 'Switching to Beta',
      'switchStep': 'Checking your draft',
    });
    await tester.pump();
    expect(find.text('Switching to Beta'), findsOneWidget);
    expect(find.text('Checking your draft'), findsOneWidget);
    expect(sendButton().onPressed, isNull);
    expect(find.text('my next message'), findsOneWidget);

    update(c, {'switchStep': 'Opening the conversation'});
    await tester.pump();
    expect(find.text('Opening the conversation'), findsOneWidget);

    update(c, {
      'switching': false,
      'switchTitle': null,
      'switchStep': null,
      'launchId': 'launch-b',
      'accountId': 'codex:beta',
    });
    await tester.pumpAndSettle();
    expect(find.text('Switching to Beta'), findsNothing);
    expect(sendButton().onPressed, isNotNull);
  });

  testWidgets('the result is told before the new state arrives', (
    tester,
  ) async {
    final c = switchable();
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await openMenu(tester);
    await tester.tap(find.text('Switch to Beta'));
    await tester.pumpAndSettle();
    expect(c.calls, contains('console.switch'));
    expect(find.text('Switched to Beta.'), findsOneWidget);
    // The message leaves the box free in which the next message is typed.
    final message = tester.getRect(find.text('Switched to Beta.'));
    final box = tester.getRect(find.byKey(const ValueKey('reply-box')));
    expect(message.bottom, lessThan(box.top));
    expect(box.top - message.bottom, lessThan(40));
  });

  testWidgets('a failed switch says what to do, without a code word', (
    tester,
  ) async {
    final c = switchable();
    c.onRequest = (method, _) async {
      if (method == 'console.switch') {
        throw StateError('Beta does not trust this project folder yet.');
      }
    };
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await openMenu(tester);
    await tester.tap(find.text('Switch to Beta'));
    await tester.pumpAndSettle();
    expect(
      find.text('Beta does not trust this project folder yet.'),
      findsOneWidget,
    );
  });

  testWidgets('a console that cannot switch says why', (tester) async {
    final c = switchable(
      extra: {'switchBlock': 'Wait until the current reply is finished.'},
    );
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await openMenu(tester);
    expect(
      find.text('Wait until the current reply is finished.'),
      findsOneWidget,
    );
    await tester.tap(find.text('Switch to Beta'));
    await tester.pumpAndSettle();
    expect(c.calls, isNot(contains('console.switch')));
  });

  testWidgets('an account that asks something first is set up from the notice', (
    tester,
  ) async {
    final c = switchable();
    c.onRequest = (method, _) async {
      if (method == 'console.switch') {
        throw StateError(
          'Beta does not trust this folder yet. Select "Set up Beta" in this console\'s account menu and answer the question there. This console is still running.',
        );
      }
    };
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await openMenu(tester);
    expect(find.text('Set up Beta'), findsNothing);
    await tester.tap(find.text('Switch to Beta'));
    await tester.pumpAndSettle();
    expect(
      find.text('Beta does not trust this folder yet. This console is still running.'),
      findsOneWidget,
    );
    await tester.tap(find.text('Set up Beta'));
    await tester.pumpAndSettle();
    expect(c.calls, contains('console.setup'));
  });
}
