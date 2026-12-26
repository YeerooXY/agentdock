import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/console_actions.dart';

import 'widget_test.dart' show FakeDock;

class AccountsDock extends FakeDock {
  AccountsDock() {
    state['capabilities'] = ['console.agents'];
  }

  int usageChecks = 0;

  @override
  Future<dynamic> request(
    String method, [
    Map<String, dynamic> payload = const {},
  ]) async {
    if (method == 'usage' && payload['refresh'] == true) usageChecks++;
    if (method == 'console.agents') {
      return {
        'defaultProvider': 'claude',
        'defaultFolder': r'C:\repo',
        'agents': [
          {
            'id': 'claude', 'name': 'Claude Code', 'installed': true,
            'accounts': [
              {'id': 'claude:default', 'label': 'Main'},
              {'id': 'work', 'label': 'Work'},
            ],
          },
          {
            'id': 'codex', 'name': 'Codex', 'installed': true,
            'accounts': [{'id': 'codex:default', 'label': 'Codex main'}],
          },
        ],
      };
    }
    return super.request(method, payload);
  }
}

void main() {
  testWidgets('new console starts with the chosen account', (tester) async {
    final client = AccountsDock();
    addTearDown(client.dispose);
    Map<String, dynamic>? result;
    await tester.pumpWidget(MaterialApp(home: Builder(
      builder: (context) => Scaffold(body: Center(child: FilledButton(
        onPressed: () async => result = await showModalBottomSheet(
          context: context,
          isScrollControlled: true,
          builder: (_) => NewConsoleSheet(client: client),
        ),
        child: const Text('New'),
      ))),
    )));
    await tester.tap(find.text('New'));
    await tester.pumpAndSettle();
    // The PC default agent has two signed-in accounts; the default is shown.
    expect(find.text('Account'), findsOneWidget);
    expect(tester.widget<ListTile>(find.widgetWithText(ListTile, 'Main')).selected, isTrue);
    await tester.tap(find.text('Work'));
    await tester.pumpAndSettle();
    expect(tester.widget<ListTile>(find.widgetWithText(ListTile, 'Work')).selected, isTrue);
    await tester.tap(find.text('Open'));
    await tester.pumpAndSettle();
    expect(result?['accountId'], 'work');
  });

  testWidgets('opens in the given project and shows what each account has left', (
    tester,
  ) async {
    final client = AccountsDock();
    addTearDown(client.dispose);
    client.state['usage'] = [
      {
        'id': 'work',
        'provider': 'claude',
        'check': {'status': 'current'},
        'windows': [
          {'label': 'Weekly', 'usedPercent': 20},
        ],
      },
    ];
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: NewConsoleSheet(client: client, projectId: 'gone'),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull, reason: 'an archived project is ignored');
    // Visible without opening a list, and the unknown one is checked now.
    expect(find.text('80% left (Weekly)'), findsOneWidget);
    expect(find.text('Limits not checked yet'), findsOneWidget);
    expect(client.usageChecks, 1);
  });

  testWidgets('an agent with one account shows no account choice', (
    tester,
  ) async {
    final client = AccountsDock();
    addTearDown(client.dispose);
    await tester.pumpWidget(
      MaterialApp(home: Scaffold(body: NewConsoleSheet(client: client))),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Claude Code'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Codex').last);
    await tester.pumpAndSettle();
    expect(find.text('Account'), findsNothing);
    expect(find.text('Limits not checked yet'), findsNothing);
    client.state['usage'] = [
      {
        'id': 'codex:default',
        'provider': 'codex',
        'check': {'status': 'current'},
        'windows': [
          {'minutes': 300, 'usedPercent': 35},
        ],
      },
    ];
    client.notifyListeners();
    await tester.pumpAndSettle();
    expect(find.text('65% left (5 hours)'), findsOneWidget);
  });
}
