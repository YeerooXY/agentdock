import 'package:agent_dock_mobile/devices_page.dart';
import 'package:agent_dock_mobile/pc_settings_page.dart';
import 'package:agent_dock_mobile/settings_page.dart';
import 'package:agent_dock_mobile/settings_sections.dart';
import 'package:agent_dock_mobile/update_panel.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

import 'widget_test.dart' show FakeDock;

class ListDock extends FakeDock {
  Map<String, dynamic> summary = {
    'apis': [{'name': 'A'}, {'name': 'B'}],
    'keys': [{'name': 'Saved keys: 3'}],
    'tools': [{'name': 'Blender', 'status': 'Connected'}],
    'setupRequests': [],
    'instructions': 'Keep replies short.',
  };
  bool fail = false;
  int reads = 0;
  @override
  Future<dynamic> request(String method, [Map<String, dynamic> payload = const {}]) async {
    if (method != 'settings.summary') return super.request(method, payload);
    reads++;
    if (fail) throw StateError('No answer');
    return summary;
  }
}

Future<ListDock> open(WidgetTester tester, {Size size = const Size(360, 800), double scale = 1, void Function(ListDock)? before}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final client = ListDock()..state['capabilities'] = ['tools.status'];
  before?.call(client);
  addTearDown(client.dispose);
  await tester.pumpWidget(MaterialApp(
    builder: (context, child) => MediaQuery(
      data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(scale)),
      child: child!,
    ),
    home: Scaffold(body: SettingsPage(client: client)),
  ));
  await tester.pumpAndSettle();
  return client;
}

Finder row(String title) => find.ancestor(of: find.text(title), matching: find.byType(InkWell)).first;
Finder inRow(String title, String value) => find.descendant(of: row(title), matching: find.text(value));

Future<void> show(WidgetTester tester, String title) async {
  await tester.scrollUntilVisible(find.text(title), 100, scrollable: find.byType(Scrollable).first);
  await tester.ensureVisible(find.text(title));
  await tester.pumpAndSettle();
}

void main() {
  setUp(AppUpdates.instance.reset);
  tearDown(AppUpdates.instance.reset);

  testWidgets('every row shows its value and opens its page', (tester) async {
    await open(tester);
    expect(find.byType(ChoiceChip), findsNothing);
    expect(inRow('Tools', '1'), findsOneWidget);
    await show(tester, 'Saved keys');
    expect(inRow('Models', '2'), findsOneWidget);
    expect(inRow('Saved keys', '3'), findsOneWidget);
    for (final (title, page) in [
      ('Instructions', PCSettingsPage),
      ('Saved keys', PCSettingsPage),
      ('Models', PCSettingsPage),
      ('Tools', PCSettingsPage),
      ('App update', UpdatesPage),
      ('Mobile data', DataSettings),
      ('Notifications', NotificationSettings),
      ('Appearance', AppearanceSettings),
      ('Connected', DevicesPage),
    ]) {
      await tester.ensureVisible(find.text(title));
      await tester.pumpAndSettle();
      await tester.tap(find.text(title));
      await tester.pumpAndSettle();
      expect(find.byType(page), findsOneWidget, reason: title);
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.byType(page), findsNothing, reason: title);
    }
    expect(tester.takeException(), isNull);
  });

  testWidgets('a request of an agent and a new version stand out in the list', (tester) async {
    await open(tester, before: (c) {
      c.summary['setupRequests'] = [{'name': 'Key'}];
      AppUpdates.instance
        ..version = '0.6.0-preview.68'
        ..release = {'version': '0.6.0-preview.69'};
    });
    expect(inRow('Tools', '1 needs you'), findsOneWidget);
    expect(inRow('App update', 'New version'), findsOneWidget);
  });

  testWidgets('the rows stay usable without an answer and fill in after a reconnect', (tester) async {
    final client = await open(tester, before: (c) => c.fail = true);
    expect(inRow('Tools', '1'), findsNothing);
    client
      ..connected = false
      ..notifyListeners();
    await tester.pumpAndSettle();
    expect(find.text('Not connected'), findsOneWidget);
    client
      ..fail = false
      ..connected = true
      ..notifyListeners();
    await tester.pumpAndSettle();
    expect(inRow('Tools', '1'), findsOneWidget);
    final reads = client.reads;
    client.notifyListeners();
    await tester.pumpAndSettle();
    expect(client.reads, reads, reason: 'news alone does not ask the PC again');
  });

  testWidgets('a switch changes on its page and in the list', (tester) async {
    final client = await open(tester);
    final before = client.dataSaver;
    await tester.tap(find.text('Mobile data'));
    await tester.pumpAndSettle();
    await tester.tap(find.byType(Switch));
    await tester.pumpAndSettle();
    expect(client.dataSaver, !before);
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(inRow('Mobile data', before ? 'Saver off' : 'Saver on'), findsOneWidget);
  });

  testWidgets('the keyboard opens a row and comes back to it', (tester) async {
    await open(tester);
    bool on(String title) {
      final at = FocusManager.instance.primaryFocus?.context;
      return at != null && find.descendant(of: row(title), matching: find.byElementPredicate((e) => e == at)).evaluate().isNotEmpty;
    }
    for (var i = 0; i < 8 && !on('Notifications'); i++) {
      await tester.sendKeyEvent(LogicalKeyboardKey.tab);
      await tester.pump();
    }
    expect(on('Notifications'), isTrue);
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.pumpAndSettle();
    expect(find.byType(NotificationSettings), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(on('Notifications'), isTrue);
  });

  for (final (size, scale) in [(const Size(320, 640), 1.0), (const Size(360, 640), 2.0), (const Size(780, 360), 1.3)]) {
    testWidgets('all pages fit $size at text size $scale', (tester) async {
      await open(tester, size: size, scale: scale, before: (c) {
        c.pairing = {'name': 'The big computer in the living room upstairs'};
        c.summary['setupRequests'] = [{'agent': 'Shop', 'name': 'Key', 'kind': 'Key', 'action': 'Add it on your PC.'}, {}];
      });
      expect(tester.takeException(), isNull);
      for (final title in ['Appearance', 'Notifications', 'Mobile data', 'App update', 'Tools', 'Models', 'Saved keys', 'Instructions']) {
        await show(tester, title);
        expect(tester.getSize(row(title)).height, greaterThanOrEqualTo(48));
        await tester.tap(find.text(title));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull, reason: title);
        await tester.pageBack();
        await tester.pumpAndSettle();
      }
    });
  }

  test('the short name of a version', () {
    expect(shortVersion('0.6.0-preview.68'), 'Preview 68');
    expect(shortVersion('1.2.0'), '1.2.0');
    expect(shortVersion(''), '');
  });
}
