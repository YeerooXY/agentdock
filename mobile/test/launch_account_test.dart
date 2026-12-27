import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/account_usage.dart';
import 'package:agent_dock_mobile/console_actions.dart';
import 'package:agent_dock_mobile/features/console/account_card.dart';
import 'package:agent_dock_mobile/features/console/glow_tap.dart';
import 'package:agent_dock_mobile/features/console/plan_finish.dart';
import 'package:agent_dock_mobile/features/console/project_choice.dart';
import 'package:agent_dock_mobile/features/console/sliding_text.dart';
import 'preview_pictures.dart';

import 'widget_test.dart' show FakeDock;

class AccountsDock extends FakeDock {
  AccountsDock() {
    state['capabilities'] = ['console.agents'];
  }

  int usageChecks = 0;
  List<Map<String, dynamic>> projects = [];
  final stars = <Map<String, dynamic>>[];
  final looks = <Map<String, dynamic>>[];
  bool starFails = false;

  @override
  Future<dynamic> request(
    String method, [
    Map<String, dynamic> payload = const {},
  ]) async {
    if (method == 'usage' && payload['refresh'] == true) usageChecks++;
    if (method == 'projects.look') {
      looks.add(payload);
      return true;
    }
    if (method == 'projects.star') {
      if (starFails) throw StateError('offline');
      stars.add(payload);
      return true;
    }
    if (method == 'console.agents') {
      return {
        'defaultProvider': 'claude',
        'defaultFolder': r'C:\repo',
        'projects': projects,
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


Map<String, dynamic> _project(String id, String name, {bool starred = false}) => {
  'id': id, 'name': name, 'color': '#89b4ff', 'starred': starred,
  'openedAt': DateTime.now().millisecondsSinceEpoch,
  'folders': [{'label': '', 'path': 'C:\\\\work\\\\$id'}],
};

/// Opens the page from a button and returns what it gave back.
Future<List<Map<String, dynamic>?>> _open(
  WidgetTester tester,
  AccountsDock client, {
  String? projectId,
}) async {
  final results = <Map<String, dynamic>?>[];
  addTearDown(client.dispose);
  await tester.pumpWidget(MaterialApp(home: Builder(
    builder: (context) => FilledButton(
      onPressed: () async => results.add(await Navigator.push(context, MaterialPageRoute(
        builder: (_) => NewConsolePage(client: client, projectId: projectId),
      ))),
      child: const Text('New'),
    ),
  )));
  await tester.tap(find.text('New'));
  await tester.pumpAndSettle();
  return results;
}

void main() {
  testWidgets('one tap on an account opens it when there are no projects', (tester) async {
    final results = await _open(tester, AccountsDock());
    expect(find.text('Main'), findsOneWidget);
    await tester.tap(find.text('Work'));
    await tester.pumpAndSettle();
    expect(results.single, {'name': '', 'agent': 'claude', 'accountId': 'work', 'chooseModel': false});
  });

  testWidgets('account, then project; favourites come first', (tester) async {
    final client = AccountsDock()..projects = [_project('a', 'Alpha'), _project('b', 'Beta', starred: true)];
    client.state['capabilities'] = ['console.agents', 'projects.star'];
    final results = await _open(tester, client);
    await tester.tap(find.text('Main'));
    await tester.pumpAndSettle();
    double top(String text) => tester.getTopLeft(find.text(text)).dy;
    expect(top('Beta'), lessThan(top('Alpha')));
    expect(find.text('Today'), findsNWidgets(2));

    await tester.tap(find.byTooltip('Remove Beta from favourites'));
    await tester.pumpAndSettle();
    expect(top('Alpha'), lessThan(top('Beta')));
    expect(client.stars, [{'id': 'b', 'starred': false}]);

    client.starFails = true;
    await tester.tap(find.byTooltip('Add Alpha to favourites'));
    await tester.pumpAndSettle();
    expect(find.byTooltip('Add Alpha to favourites'), findsOneWidget, reason: 'an unsaved star goes back');
    expect(find.textContaining('Could not save the favourite'), findsOneWidget);

    await tester.tap(find.text('Beta'));
    await tester.pumpAndSettle();
    expect(results.single, {'name': '', 'agent': 'claude', 'projectId': 'b', 'folderIndex': 0, 'chooseModel': false});
  });

  testWidgets('Android Back goes one step up and then closes', (tester) async {
    final client = AccountsDock()..projects = [_project('a', 'Alpha')];
    final results = await _open(tester, client);
    await tester.tap(find.text('Work'));
    await tester.pumpAndSettle();
    expect(find.text('Choose a project'), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('New console'), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(results, [null]);
  });

  testWidgets('the keyboard reaches a card, a project and its star', (tester) async {
    final client = AccountsDock()..projects = [_project('a', 'Alpha')];
    client.state['capabilities'] = ['console.agents', 'projects.star'];
    final results = await _open(tester, client);
    BuildContext focus() => FocusManager.instance.primaryFocus!.context!;
    bool on(Finder finder) => finder.evaluate().any((e) {
      var inside = e == focus();
      focus().visitAncestorElements((a) { inside |= a == e; return !inside; });
      return inside;
    });
    Future<void> press(LogicalKeyboardKey key) async {
      await tester.sendKeyEvent(key);
      await tester.pumpAndSettle();
    }
    final work = find.widgetWithText(GlowTap, 'Work');
    for (var i = 0; i < 6 && !on(work); i++) {
      await press(LogicalKeyboardKey.tab);
    }
    expect(on(work), isTrue);
    await press(LogicalKeyboardKey.enter);
    expect(on(find.widgetWithText(GlowTap, 'Alpha')), isTrue, reason: 'the first project has the focus');
    await press(LogicalKeyboardKey.tab);
    await press(LogicalKeyboardKey.space);
    expect(client.stars.single['starred'], isTrue);
    expect(on(find.byTooltip('Remove Alpha from favourites')), isTrue, reason: 'the star keeps the focus');
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(on(find.widgetWithText(GlowTap, 'Work')), isTrue, reason: 'back on the chosen account');
    expect(results, isEmpty);
  });

  testWidgets('a project page skips the project step; an archived project is ignored', (tester) async {
    final client = AccountsDock()..projects = [_project('a', 'Alpha')];
    final results = await _open(tester, client, projectId: 'a');
    await tester.tap(find.text('Codex main'));
    await tester.pumpAndSettle();
    expect(results.single?['projectId'], 'a');
    await tester.pumpWidget(const SizedBox());
    await _open(tester, AccountsDock()..projects = [_project('a', 'Alpha')], projectId: 'gone');
    await tester.tap(find.text('Codex main'));
    await tester.pumpAndSettle();
    expect(find.text('Choose a project'), findsOneWidget);
  });

  testWidgets('cards show the plan and every limit, and read missing ones', (tester) async {
    final client = AccountsDock();
    final soon = DateTime.now().millisecondsSinceEpoch + 3600000;
    client.state['usage'] = [
      {
        'id': 'work', 'provider': 'claude', 'plan': 'pro', 'check': {'status': 'current'},
        'windows': [
          {'label': 'Weekly', 'minutes': 10080, 'usedPercent': 96, 'resetsAt': soon},
          {'label': '5-hour', 'minutes': 300, 'usedPercent': 20, 'resetsAt': soon},
        ],
      },
    ];
    await _open(tester, client);
    expect(find.text('Pro'), findsOneWidget);
    expect(find.text('80% left', findRichText: true), findsOneWidget);
    expect(find.text('4% left', findRichText: true), findsOneWidget);
    expect(tester.getTopLeft(find.text('5 hours')).dx, lessThan(tester.getTopLeft(find.text('Weekly')).dx));
    expect(find.text(limitsUnknown), findsNWidgets(2));
    expect(client.usageChecks, 1);
  });

  for (final width in [320.0, 360.0, 844.0]) {
    testWidgets('cards share one width at $width with long names and many limits', (tester) async {
      tester.view
        ..physicalSize = Size(width, width == 844 ? 390 : 800)
        ..devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      Map<String, dynamic> window(String label, int? minutes, num? used, [Map<String, dynamic> extra = const {}]) => {'label': label, 'minutes': minutes, 'usedPercent': used, ...extra};
      final cards = [
        ('claude', 'someone.with.a.long.address@example.com', 'max', [window('5-hour', 300, 0), window('Weekly', 10080, 100), window('Opus weekly', 10080, 3)]),
        ('antigravity', 'Google', null, [for (final g in ['Gemini', 'Claude / GPT']) ...[window('$g weekly', 10080, 26, {'modelGroup': g}), window('$g 5-hour', 300, null, {'modelGroup': g})]]),
        ('kiro', 'Kiro', 'Free', [window('Free plan credits', null, 76, {'used': 38, 'total': 50, 'unit': 'credits'})]),
        ('codex', 'Codex', 'self_serve_business_usage_based', [window('Limit', 300, 99.6)]),
        ('shell', 'PC default', null, <Map<String, dynamic>>[]),
      ];
      await tester.pumpWidget(MaterialApp(home: Scaffold(body: SingleChildScrollView(padding: const EdgeInsets.all(16), child: Column(children: [
        for (final (provider, name, plan, windows) in cards)
          AccountCard(provider: provider, name: name, usage: {'plan': plan, 'check': const {}, 'windows': windows}, onTap: () {}),
      ])))));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect({for (final card in find.byType(AccountCard).evaluate()) card.size!.width}, {width - 32});
      expect(find.text('12 of 50 left', findRichText: true), findsOneWidget);
      expect(find.text('<1% left', findRichText: true), findsOneWidget);
      expect(find.text('Unknown', findRichText: true), findsNWidgets(2), reason: 'a missing value is never a number');
    });
  }

  testWidgets('a long press changes the row image and the page survives the photo picker', (tester) async {
    final client = AccountsDock()..projects = [_project('a', 'Alpha')];
    client.state['capabilities'] = ['console.agents', 'projects.look'];
    final photo = Uri.parse(previewPictures['calm']!).data!.contentAsBytes();
    final crops = <Map>[];
    const media = MethodChannel('agentdock/media');
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(media, (call) async {
      if (call.method == 'pickMany') {
        expect(call.arguments, {'one': true});
        // Another app was open: the phone connects again.
        client.generation++;
        client.notifyListeners();
        return ['content://photo'];
      }
      crops.add(call.arguments as Map);
      return photo;
    });
    addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(media, null));
    final results = await _open(tester, client);
    await tester.tap(find.text('Work'));
    await tester.pumpAndSettle();
    await tester.longPress(find.text('Alpha'));
    await tester.pumpAndSettle();
    expect(find.byTooltip('Remove row image'), findsNothing);
    await tester.tap(find.text('Row image'));
    await tester.pumpAndSettle();
    expect(find.text('Save'), findsOneWidget);
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(crops.last, {'uri': 'content://photo', 'width': 960, 'height': 180, 'x': .5, 'y': .5, 'picture': false});
    expect(client.looks.single['id'], 'a');
    expect(client.looks.single['banner'], startsWith('data:image/jpeg;base64,'));
    await tester.tap(find.byTooltip('Remove row image'));
    await tester.pumpAndSettle();
    expect(client.looks.last, {'id': 'a', 'banner': ''});
    await tester.tapAt(const Offset(4, 4));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Alpha'));
    await tester.pumpAndSettle();
    expect(results.single?['projectId'], 'a', reason: 'the page still opens a console');
    expect(results.single?['accountId'], 'work');
  });

  testWidgets('a long project name stays on one line and slides', (tester) async {
    Future<double> shift({required bool reduced}) async {
      tester.platformDispatcher.accessibilityFeaturesTestValue = FakeAccessibilityFeatures(disableAnimations: reduced);
      await tester.pumpWidget(const SizedBox());
      await tester.pumpWidget(MaterialApp(home: Scaffold(body: SizedBox(width: 220, child: ProjectRow(project: ProjectChoice(_project('a', 'A project with a deliberately long name')), onTap: () {})))));
      expect(tester.getSize(find.byType(SlidingText)).height, lessThan(30));
      final before = tester.getTopLeft(find.textContaining('deliberately')).dx;
      await tester.pump(const Duration(seconds: 1));
      await tester.pump(const Duration(seconds: 30));
      var least = before;
      for (var i = 0; i < 40; i++) {
        await tester.pump(const Duration(milliseconds: 500));
        final x = tester.getTopLeft(find.textContaining('deliberately')).dx;
        if (x < least) least = x;
      }
      return before - least;
    }
    expect(await shift(reduced: false), greaterThan(50));
    expect(await shift(reduced: true), 0);
    await tester.pumpWidget(const SizedBox());
  });

  test('the finish follows the plan', () {
    expect(planTier('claude', 'Max'), PlanTier.top);
    expect(planTier('claude', 'Pro'), PlanTier.paid);
    expect(planTier('codex', 'Pro'), PlanTier.top);
    expect(planTier('codex', 'Plus'), PlanTier.paid);
    expect(planTier('kiro', 'Pro+'), PlanTier.top);
    expect(planTier('kiro', 'Free'), PlanTier.plain);
    expect(planTier('codex', 'free_workspace'), PlanTier.plain);
    expect(planTier('antigravity', ''), PlanTier.plain);
  });

  testWidgets('the finish moves for paid plans and stands still with reduced motion or no allowance', (tester) async {
    final features = tester.platformDispatcher;
    Future<bool> moves({required bool reduced, bool moving = true, PlanTier tier = PlanTier.top}) async {
      features.accessibilityFeaturesTestValue = FakeAccessibilityFeatures(disableAnimations: reduced);
      await tester.pumpWidget(const SizedBox());
      await tester.pumpWidget(MaterialApp(home: Center(child: SizedBox(width: 300, height: 160, child: PlanFinish(provider: 'claude', tier: tier, moving: moving)))));
      await tester.pump(const Duration(seconds: 1));
      return tester.binding.hasScheduledFrame;
    }
    expect(await moves(reduced: false), isTrue);
    expect(await moves(reduced: true), isFalse);
    expect(await moves(reduced: false, moving: false), isFalse);
    expect(await moves(reduced: false, tier: PlanTier.plain), isFalse);
    await tester.pumpWidget(const SizedBox());
  });
}
