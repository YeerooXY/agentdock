import 'dart:async';

import 'package:agent_dock_mobile/app/dock_app.dart';
import 'package:agent_dock_mobile/core/protocol/request_tracker.dart';
import 'package:agent_dock_mobile/features/schedules/schedule.dart' show nearTime;
import 'package:agent_dock_mobile/live_agent_controls.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'account_switch_test.dart' show openMenu, switchable, update;
import 'widget_test.dart' show FakeDock;

Map<String, dynamic> account(
  String id,
  num? used, {
  String status = 'current',
}) => {
  'id': id,
  'provider': id.split(':').first,
  'check': {'status': status},
  'windows': [
    if (used != null) {'label': 'Weekly', 'usedPercent': used},
  ],
};

/// A Codex console whose PC offers other agents: Claude Code with two accounts,
/// Kiro, Grok without readable limits, and one that is not installed.
FakeDock elsewhere({num used = 40, Map<String, dynamic> extra = const {}}) {
  final c = switchable(extra: {'switchMethod': 'resume', ...extra});
  c.state['capabilities'] = ['console.continue', 'console.manage'];
  c.state['usage'] = [
    account('codex:alpha', used),
    account('codex:beta', 30),
    account('claude:default', 100),
    account('claude:work', 25),
    account('kiro:default', 55),
    account('grok:default', null, status: 'unsupported'),
    account('cursor:default', null, status: 'sign-in'),
  ];
  Map<String, dynamic> agent(
    String id,
    String name,
    Map<String, String> accounts, {
    bool installed = true,
  }) => {
    'id': id,
    'name': name,
    'installed': installed,
    'accounts': [
      for (final entry in accounts.entries)
        {'id': entry.key, 'label': entry.value},
    ],
  };
  c.requestResults['console.agents'] = {
    'agents': [
      agent('codex', 'Codex', {'codex:alpha': 'Alpha', 'codex:beta': 'Beta'}),
      agent('claude', 'Claude Code', {
        'claude:default': 'Default',
        'claude:work': 'Work',
      }),
      agent('cursor', 'Cursor', {'cursor:default': 'Cursor'}),
      agent('grok', 'Grok CLI', {}),
      agent('kiro', 'Kiro', {'kiro:default': 'Kiro'}),
      agent('qwen', 'Qwen Code', {}, installed: false),
    ],
  };
  return c;
}

const title = 'Continue in another agent';

Future<void> openSheet(WidgetTester tester, FakeDock c) async {
  addTearDown(c.dispose);
  await tester.pumpWidget(DockApp(client: c));
  await openMenu(tester);
  await tester.tap(find.text(title));
  await tester.pumpAndSettle();
}

List<String> rows(WidgetTester tester) => [
  for (final tile in tester.widgetList<ListTile>(find.byType(ListTile)))
    '${(tile.title! as Text).data}: ${((tile.subtitle! as Semantics).child! as Text).data}',
];

void main() {
  test('opening an agent may take a while on the PC', () {
    expect(
      RequestTracker.timeout('console.continue'),
      const Duration(minutes: 2),
    );
  });

  testWidgets('the chat goes on in the agent that is tapped', (tester) async {
    final c = elsewhere();
    await openSheet(tester, c);
    // The most left first, a used-up account last. Beta is in the menu, where switching keeps the chat itself.
    expect(rows(tester), [
      'Claude Code, Work: 75% left (Weekly)',
      'Kiro: 45% left (Weekly)',
      'Grok CLI: Limits unknown',
      'Cursor: Sign in needed',
      'Claude Code, Default: Used up (Weekly)',
    ]);
    final answer = Completer<void>();
    c.onRequest = (method, _) async {
      if (method == 'console.continue') await answer.future;
    };
    await tester.tap(find.text('Kiro'));
    await tester.pump();
    expect(find.text('Opening…'), findsOneWidget);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);
    await tester.tap(find.text('Grok CLI'));
    await tester.pump();
    expect(c.calls.where((call) => call == 'console.continue'), hasLength(1));
    expect(c.payloads[c.calls.indexOf('console.continue')], {
      'id': 'one',
      'consoleKey': 'stable-console',
      'launchId': 'launch-a',
      'agent': 'kiro',
      'accountId': 'kiro:default',
    });
    // Refused: the reason stands in the list, and another agent can be chosen.
    answer.completeError(StateError('Nothing was said in this chat yet.'));
    await tester.pumpAndSettle();
    expect(find.text('Nothing was said in this chat yet.'), findsOneWidget);
    expect(find.text('Opening…'), findsNothing);
    c.onRequest = null;
    c.requestResults['console.continue'] = <String, dynamic>{
      'id': 'next',
      'waits': false,
    };
    await tester.tap(find.text('Grok CLI'));
    await tester.pumpAndSettle();
    expect(c.payloads[c.calls.lastIndexOf('console.continue')]['agent'], 'grok');
    expect(find.text(title), findsNothing);
    expect(c.selected, 'next');
    expect(find.byType(SnackBar), findsNothing);
  });

  testWidgets('the local model is an agent of its own, although it runs in OpenCode', (
    tester,
  ) async {
    Future<List<String>> offered(Map<String, dynamic> extra) async {
      final c = elsewhere(extra: extra);
      final others = (c.requestResults['console.agents']! as Map)['agents'];
      c.requestResults['console.agents'] = <String, dynamic>{
        'agents': [
          ...others as List,
          <String, dynamic>{
            'id': 'opencode',
            'name': 'OpenCode',
            'installed': true,
            'accounts': [
              {'id': 'opencode:default', 'label': 'OpenCode'},
            ],
          },
        ],
        'local': {'name': 'Strata', 'readiness': 'ready', 'busy': false},
      };
      c.requestResults['console.continue'] = <String, dynamic>{
        'id': 'next',
        'waits': false,
      };
      await tester.pumpWidget(const SizedBox());
      await openSheet(tester, c);
      final found = rows(tester)
          .where((row) => RegExp('OpenCode|Local').hasMatch(row))
          .toList();
      if (extra.isEmpty) {
        await tester.ensureVisible(find.text('Local model'));
        await tester.tap(find.text('Local model'));
        await tester.pumpAndSettle();
        final sent = c.payloads[c.calls.lastIndexOf('console.continue')];
        expect([sent['agent'], sent['accountId']], ['opencode', 'opencode:strata']);
        expect(c.selected, 'next');
      }
      return found;
    }

    const opencode = {
      'provider': 'opencode',
      'accountId': 'opencode:default',
      'switchMethod': 'none',
    };
    expect(await offered({}), [
      'OpenCode: Limits not checked yet',
      'Local model: Strata, ready',
    ]);
    expect(await offered(opencode), ['Local model: Strata, ready']);
    expect(await offered({...opencode, 'local': true}), [
      'OpenCode: Limits not checked yet',
    ]);
  });

  testWidgets('a first message that waits is named, and a working console warns', (
    tester,
  ) async {
    final c = elsewhere(extra: {'state': 'active', 'draftSupported': false});
    c.requestResults['console.continue'] = <String, dynamic>{
      'id': 'next',
      'waits': true,
    };
    await openSheet(tester, c);
    expect(find.textContaining('This console is still working.'), findsOneWidget);
    // Without switching, another account of the same agent is a way to go on.
    expect(rows(tester).take(2), [
      'Claude Code, Work: 75% left (Weekly)',
      'Codex, Beta: 70% left (Weekly)',
    ]);
    await tester.tap(find.text('Codex, Beta'));
    await tester.pumpAndSettle();
    expect(
      find.text(
        'When Codex, Beta is ready, the first message stands in its box. Press Enter to send it.',
      ),
      findsOneWidget,
    );
  });

  testWidgets('a list that cannot load offers another try', (tester) async {
    final c = elsewhere();
    c.onRequest = (method, _) async {
      if (method == 'console.agents') throw StateError('Timed out');
    };
    await openSheet(tester, c);
    expect(find.text('Could not load the agents.'), findsOneWidget);
    c.onRequest = null;
    c.requestResults['console.agents'] = {'agents': <Object>[]};
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.textContaining('No other agent is installed on your PC.'), findsOneWidget);
  });

  testWidgets('a sheet closed while it opens still tells the result', (
    tester,
  ) async {
    final c = elsewhere(), answer = Completer<void>();
    c.requestResults['console.continue'] = <String, dynamic>{
      'id': 'next',
      'waits': false,
    };
    await openSheet(tester, c);
    c.onRequest = (method, _) async {
      if (method == 'console.continue') await answer.future;
    };
    await tester.tap(find.text('Kiro'));
    await tester.pump();
    await tester.tapAt(const Offset(10, 10));
    for (var i = 0; i < 3; i++) {
      await tester.pump(const Duration(seconds: 1));
    }
    expect(find.text('Opening…'), findsNothing);
    answer.complete();
    await tester.pumpAndSettle();
    expect(find.text('Kiro opened in a new console.'), findsOneWidget);
    expect(c.selected, 'one');
  });

  testWidgets('only agent chats on a PC that offers it can go on elsewhere', (
    tester,
  ) async {
    final c = elsewhere();
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    Future<int> offered(Map<String, dynamic> fields) async {
      update(c, fields);
      await tester.pump();
      await openMenu(tester);
      final found = find.text(title).evaluate().length;
      await tester.tapAt(const Offset(4, 4));
      await tester.pumpAndSettle();
      return found;
    }

    expect(await offered({}), 1);
    expect(await offered({'provider': 'shell'}), 0);
    expect(await offered({'provider': 'kiro', 'remote': {'host': 'x'}}), 0);
    expect(await offered({'remote': null, 'purpose': 'setup'}), 0);
    c.state['capabilities'] = ['console.manage'];
    expect(await offered({'purpose': 'agent'}), 0);
  });

  testWidgets('used-up models lead to the other models of the account', (
    tester,
  ) async {
    Map<String, dynamic> usage(num gemini) => {
      'id': 'agy',
      'provider': 'antigravity',
      'check': {'status': 'current'},
      'windows': [
        for (final (group, label, used) in [
          ('gemini', 'Gemini weekly', gemini),
          ('claude', 'Claude / GPT weekly', 100),
        ])
          {'modelGroup': group, 'label': label, 'usedPercent': used},
      ],
    };
    final c = elsewhere(
          extra: {
            'provider': 'antigravity',
            'accountId': 'agy',
            'purpose': 'agent',
            'switchMethod': 'model',
            'switchTargets': null,
            'state': 'error',
            'limitGroup': 'claude',
            'limitReached': true,
            'switchBlock': null,
          },
        ),
        card = find.byKey(const ValueKey('low-usage'));
    addTearDown(c.dispose);
    c.state['usage'] = [usage(27)];
    c.requestResults['console.models'] = {
      'settingsSupported': true,
      'models': [
        {'id': 'gemini-neon', 'name': 'Gemini Neon', 'limitGroup': 'gemini'},
        {'id': 'claude-opus', 'name': 'Claude Opus', 'limitGroup': 'claude'},
      ],
    };
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    Finder inCard(String text) =>
        find.descendant(of: card, matching: find.text(text));
    expect(inCard('Claude and GPT'), findsOneWidget);
    expect(inCard('Used up'), findsOneWidget);
    expect(inCard('Weekly limit'), findsOneWidget);
    expect(
      find.bySemanticsLabel(
        'Claude and GPT, Used up (Claude / GPT weekly)',
      ),
      findsOneWidget,
    );
    expect(inCard('Use another agent'), findsOneWidget);
    await tester.tap(inCard('Change model'));
    await tester.pumpAndSettle();
    // Each group says what it has left, above its models.
    final sheet = find.byType(LiveAgentControls);
    double top(String text) => tester
        .getTopLeft(find.descendant(of: sheet, matching: find.text(text)))
        .dy;
    expect(top('73%'), lessThan(top('Neon')));
    expect(top('Neon'), lessThan(top('Used up')));
    expect(top('Used up'), lessThan(top('Opus')));
    await tester.tap(find.text('Neon'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Use Gemini Neon'));
    await tester.pumpAndSettle();
    expect(c.payloads[c.calls.indexOf('console.settings')]['model'], 'gemini-neon');

    // With the other limit used up as well, only another agent is left.
    c.state['usage'] = [usage(100)];
    c.notifyListeners();
    await tester.pumpAndSettle();
    expect(inCard('Change model'), findsNothing);
    expect(inCard('Use another agent'), findsOneWidget);
    // With a model of the other group the account is fine.
    c.state['usage'] = [usage(27)];
    update(c, {'limitGroup': 'gemini', 'limitReached': false});
    await tester.pumpAndSettle();
    expect(card, findsNothing);
  });

  testWidgets('a used-up chat can go on by itself, from its notice and its menu', (
    tester,
  ) async {
    final c = elsewhere(used: 100), card = find.byKey(const ValueKey('low-usage'));
    addTearDown(c.dispose);
    Finder inCard(String text) =>
        find.descendant(of: card, matching: find.text(text));
    List<String> asked() => [for (final call in c.calls) if (call.startsWith('waits.')) call];
    const start = 'Go on when it is back', stop = 'Stop waiting';
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    // The chat is still empty, the agent does not say when it is done, or the PC is older.
    expect(inCard(start), findsNothing);
    update(c, {'said': true, 'keepGoing': true});
    await tester.pumpAndSettle();
    expect(inCard(start), findsNothing);
    c.state['capabilities'] = [...c.state['capabilities'] as List, 'console.waits'];
    c.notifyListeners();
    await tester.pumpAndSettle();
    final place = tester.getTopLeft(inCard('Switch to Beta'));
    // The same button stops it, so two quick taps are one.
    final at = DateTime.now().add(const Duration(hours: 2));
    c.onRequest = (method, _) async {
      if (method.startsWith('waits.')) {
        update(c, {'goesOn': method == 'waits.start' ? {'at': at.millisecondsSinceEpoch, 'reason': ''} : null});
      }
    };
    await tester.tap(inCard(start));
    await tester.pump(const Duration(milliseconds: 120));
    await tester.tap(inCard(stop));
    await tester.pumpAndSettle();
    expect(asked(), ['waits.start']);
    expect(c.payloads[c.calls.indexOf('waits.start')], {'id': 'one', 'consoleKey': c.sessions.single['consoleKey'], 'launchId': c.sessions.single['launchId']});
    final says = 'This chat goes on by itself ${nearTime(at, DateTime.now())}.';
    expect(inCard(says), findsOneWidget);
    expect(tester.getSemantics(inCard(says)).flagsCollection.isLiveRegion, isTrue);
    expect(inCard('Switch to Beta'), findsOneWidget);
    await tester.pump(const Duration(seconds: 1));
    await tester.tap(inCard(stop));
    await tester.pumpAndSettle();
    expect(asked(), ['waits.start', 'waits.stop']);
    expect(tester.getTopLeft(inCard('Switch to Beta')), place);

    // Closed, the notice comes back once the chat waits, and then the menu still has the button.
    await tester.tap(find.byTooltip('Close limit notice'));
    await tester.pumpAndSettle();
    expect(card, findsNothing);
    for (var i = 0; i < 2; i++) {
      await openMenu(tester);
      await tester.tap(find.text(start));
      await tester.pumpAndSettle();
      expect(inCard(says), findsOneWidget);
      await tester.tap(find.byTooltip('Close limit notice'));
      await tester.pumpAndSettle();
      expect(card, findsNothing);
      await openMenu(tester);
      expect(find.text(says), findsOneWidget);
      await tester.tap(find.text(stop));
      await tester.pumpAndSettle();
      expect(card, findsNothing);
    }
    expect(asked().length, 6);

    // The limit is back, and only the person can clear the way.
    const reason = 'Your unsent text stands in the chat. The message goes out once that is gone.';
    c.state['usage'] = [account('codex:alpha', 3), ...(c.state['usage'] as List).skip(1)];
    update(c, {'goesOn': {'at': null, 'reason': reason}});
    await tester.pumpAndSettle();
    expect(inCard(reason), findsOneWidget);
    expect(find.descendant(of: card, matching: find.byType(TextButton)), findsOneWidget);
    expect(inCard('97%'), findsNothing);
    update(c, {'goesOn': {'at': null, 'reason': ''}});
    await tester.pumpAndSettle();
    expect(inCard('This chat goes on now.'), findsOneWidget);
    update(c, {'goesOn': null});
    await tester.pumpAndSettle();
    expect(card, findsNothing);
  });

  testWidgets('a nearly used-up account shows the ways to go on', (
    tester,
  ) async {
    final c = elsewhere(used: 50), card = find.byKey(const ValueKey('low-usage'));
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    expect(card, findsNothing);
    void use(num used) {
      c.state['usage'] = [
        account('codex:alpha', used),
        ...(c.state['usage'] as List).skip(1),
      ];
      c.notifyListeners();
    }

    use(94);
    await tester.pumpAndSettle();
    Finder inCard(String text) =>
        find.descendant(of: card, matching: find.text(text));
    expect(inCard('6%'), findsOneWidget);
    // While something is typed, the chat needs the room.
    tester.view.viewInsets = const FakeViewPadding(bottom: 600);
    addTearDown(tester.view.resetViewInsets);
    await tester.pumpAndSettle();
    expect(card, findsNothing);
    tester.view.resetViewInsets();
    await tester.pumpAndSettle();
    expect(card, findsOneWidget);
    expect(find.bySemanticsLabel('6% left (Weekly)'), findsOneWidget);
    await tester.tap(inCard('Switch to Beta'));
    await tester.pumpAndSettle();
    expect(
      c.payloads[c.calls.indexOf('console.switch')]['targetAccountId'],
      'codex:beta',
    );
    // The message about it stands over the card for a moment.
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();
    await tester.tap(inCard('Use another agent'));
    await tester.pumpAndSettle();
    expect(find.text('Claude Code, Work'), findsOneWidget);
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();

    // Closed, it stays away until the account is used up.
    await tester.tap(find.byTooltip('Close limit notice'));
    await tester.pumpAndSettle();
    expect(card, findsNothing);
    use(97);
    await tester.pumpAndSettle();
    expect(card, findsNothing);
    use(100);
    await tester.pumpAndSettle();
    expect(inCard('Used up'), findsOneWidget);
    expect(find.bySemanticsLabel('Used up (Weekly)'), findsOneWidget);
    // Nothing to switch to while a reply runs; another agent can still take over.
    update(c, {'switchBlock': 'Wait until the current reply is finished.'});
    await tester.pumpAndSettle();
    expect(inCard('Switch to Beta'), findsNothing);
    expect(inCard('Use another agent'), findsOneWidget);
    await tester.tap(find.byTooltip('Close limit notice'));
    use(5);
    await tester.pumpAndSettle();
    use(100);
    await tester.pumpAndSettle();
    expect(card, findsOneWidget, reason: 'the next time it runs out');
  });
}
