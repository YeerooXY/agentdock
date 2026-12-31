import 'package:agent_dock_mobile/console_actions.dart';
import 'package:agent_dock_mobile/features/console/glow_tap.dart';
import 'package:agent_dock_mobile/features/console/start_tiles.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

import 'launch_account_test.dart' show AccountsDock;

/// A PC with a local model. [now] is what its server says when it is asked.
class LocalDock extends AccountsDock {
  Map<String, dynamic>? known = {'id': localAccount, 'name': 'Strata', 'readiness': 'unchecked', 'busy': false, 'problem': null};
  Map<String, dynamic> now = {'id': localAccount, 'name': 'Strata', 'readiness': 'ready', 'busy': false, 'problem': null};
  String? terminal = 'PowerShell', defaultProvider;
  int checks = 0;

  @override
  Future<dynamic> request(String method, [Map<String, dynamic> payload = const {}]) async {
    if (method == 'console.local') {
      checks++;
      return now;
    }
    final answer = await super.request(method, payload);
    if (method != 'console.agents') return answer;
    return {...answer as Map, 'defaultProvider': ?defaultProvider, 'local': known, 'terminal': ?terminal};
  }
}

const off = {'id': localAccount, 'name': 'Strata', 'readiness': 'offline', 'busy': false, 'problem': 'The local model is not running. Start its server on the PC, then try again.'};
final local = find.byKey(const ValueKey('launch-local'));
final terminal = find.byKey(const ValueKey('launch-terminal'));

Future<List<Map<String, dynamic>?>> open(WidgetTester tester, LocalDock client) async {
  final results = <Map<String, dynamic>?>[];
  addTearDown(client.dispose);
  await tester.pumpWidget(MaterialApp(home: Builder(
    builder: (context) => FilledButton(
      onPressed: () async => results.add(await Navigator.push(context, MaterialPageRoute(builder: (_) => NewConsolePage(client: client)))),
      child: const Text('New'),
    ),
  )));
  await tester.tap(find.text('New'));
  await tester.pumpAndSettle();
  return results;
}

Map<String, dynamic> project(String id, String name) => {
  'id': id, 'name': name, 'color': '#89b4ff', 'starred': false, 'openedAt': DateTime.now().millisecondsSinceEpoch,
  'folders': [{'label': '', 'path': 'C:/work/$id'}],
};
bool focusIn(Finder finder) {
  final element = finder.evaluate().single;
  var inside = false;
  FocusManager.instance.primaryFocus!.context!.visitAncestorElements((above) {
    inside = above == element;
    return !inside;
  });
  return inside;
}

void main() {
  testWidgets('one tap starts the local model or a terminal', (tester) async {
    final client = LocalDock()..now['busy'] = true;
    var results = await open(tester, client);
    expect(find.text('Strata, busy'), findsOneWidget, reason: 'its server was asked');
    expect(find.text('PowerShell'), findsOneWidget);
    await tester.tap(local);
    await tester.pumpAndSettle();
    expect(results.single, {'name': '', 'agent': 'opencode', 'accountId': localAccount, 'chooseModel': false});
    results = await open(tester, LocalDock());
    await tester.tap(terminal);
    await tester.pumpAndSettle();
    expect(results.single, {'name': '', 'agent': 'shell', 'chooseModel': false});
  });

  testWidgets('with projects the next step is the project, and Back returns to the card', (tester) async {
    final client = LocalDock()..projects = [project('a', 'Alpha'), project('b', 'Beta')];
    client.state['capabilities'] = ['console.agents', 'console.worktree', 'console.models'];
    final results = await open(tester, client);
    await tester.tap(local);
    await tester.pumpAndSettle();
    expect(find.text('Choose a project'), findsOneWidget);
    expect(client.calls, isNot(contains('console.models')), reason: 'its model is chosen already');
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(focusIn(local), isTrue);
    await tester.tap(local);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Beta'));
    await tester.pumpAndSettle();
    expect(results.single, {'name': '', 'agent': 'opencode', 'accountId': localAccount, 'projectId': 'b', 'folderIndex': 0, 'chooseModel': false});
  });

  testWidgets('a model that is off says what to do and can be started in between', (tester) async {
    final client = LocalDock()..now = off;
    final results = await open(tester, client);
    expect(find.text('Strata, not running'), findsOneWidget);
    for (var i = 0; i < 8 && !focusIn(local); i++) {
      await tester.sendKeyEvent(LogicalKeyboardKey.tab);
      await tester.pumpAndSettle();
    }
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.pumpAndSettle();
    expect(find.text(off['problem']! as String), findsOneWidget);
    expect([results.isEmpty, focusIn(local), client.checks], [true, true, 2]);
    client.now = {...off, 'readiness': 'ready', 'problem': null};
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.pumpAndSettle();
    expect(results.single?['accountId'], localAccount);
  });

  testWidgets('a PC without them keeps the page as it was', (tester) async {
    await open(tester, LocalDock()..known = null..terminal = null);
    expect(find.byType(StartTile), findsNothing);
    await tester.pumpWidget(const SizedBox());
    // The PC opens a shell by itself: one card for it is enough.
    await open(tester, LocalDock()..defaultProvider = 'shell');
    expect(find.text('PC default'), findsNothing);
    expect(terminal, findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    await open(tester, LocalDock()..defaultProvider = 'shell'..terminal = null);
    expect(find.text('PC default'), findsOneWidget);
  });

  test('every state has its words', () {
    String note(String readiness, [Map more = const {}]) => localNote({'name': 'Qwen', 'readiness': readiness, ...more});
    expect([for (final state in ['ready', 'small-context', 'no-tools', 'unchecked', 'offline', 'locked', 'missing']) note(state)],
        ['Qwen, ready', 'Qwen, ready', 'Qwen, ready', 'Qwen, checking…', 'Qwen, not running', 'Qwen, not available', 'Qwen, not available']);
    expect([note('offline', {'starts': 'can'}), note('offline', {'starts': 'now'})], ['Qwen, starts when opened', 'Qwen, starting…']);
    expect(localNote({'name': '', 'readiness': 'unconfigured'}), 'Not set up');
  });

  for (final (size, scale) in [(const Size(320, 640), 1.0), (const Size(360, 780), 2.0), (const Size(844, 390), 1.0)]) {
    testWidgets('both cards are one size at ${size.width} and text $scale', (tester) async {
      tester.view
        ..physicalSize = size
        ..devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      final client = LocalDock();
      client.now['name'] = 'Qwen3-Coder-30B-Instruct-Q4_K_M';
      final results = await open(tester, client);
      expect(tester.takeException(), isNull);
      final cards = [local, terminal].map((card) => tester.getRect(find.descendant(of: card, matching: find.byType(GlowTap), matchRoot: true).first)).toList();
      expect([cards[0].size, cards[0].top], [cards[1].size, cards[1].top]);
      expect(cards[1].left - cards[0].right, 12);
      // The lower edge of the shorter card can be pressed too.
      await tester.ensureVisible(terminal);
      await tester.pumpAndSettle();
      final now = tester.getRect(find.descendant(of: terminal, matching: find.byType(GlowTap)).first);
      await tester.tapAt(Offset(now.center.dx, now.bottom - 6));
      await tester.pumpAndSettle();
      expect(results.single?['agent'], 'shell');
    });
  }
}
