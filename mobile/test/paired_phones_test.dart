import 'package:agent_dock_mobile/devices_page.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';

import 'widget_test.dart' show FakeDock;

class PhonesDock extends FakeDock {
  final phones = <Map<String, dynamic>>[
    {'id': 'mine', 'name': 'My phone', 'connected': true, 'own': true},
    {'id': 'old', 'name': 'Old phone', 'connected': false, 'own': false},
    {'id': 'tablet', 'name': 'Tablet', 'connected': true, 'own': false},
  ];
  final removed = <String>[], forgotten = <String>[];
  @override
  Future<dynamic> request(String method, [Map<String, dynamic> payload = const {}]) async {
    if (method == 'devices.list') return [for (final phone in phones) {...phone}];
    if (method != 'devices.remove') return super.request(method, payload);
    removed.add(payload['device'] as String);
    phones.removeWhere((x) => x['id'] == payload['device']);
    return true;
  }
  @override
  Future<void> forgetPC(String pin) async => forgotten.add(pin);
}

Future<PhonesDock> open(WidgetTester tester, {bool supported = true, double scale = 1}) async {
  tester.view.physicalSize = const Size(360, 800);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final client = PhonesDock()..state['capabilities'] = [if (supported) 'devices.manage'];
  client.pairing = {'pin': 'a' * 64, 'url': 'https://100.100.1.1:47831', 'name': 'Studio'};
  await tester.runAsync(() => client.devices.put(client.pairing!, activate: true));
  addTearDown(client.dispose);
  await tester.pumpWidget(MaterialApp(
    builder: (context, child) => MediaQuery(
      data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(scale)),
      child: child!,
    ),
    home: DevicesPage(client: client),
  ));
  await tester.pumpAndSettle();
  return client;
}

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets('another phone is removed after a question', (tester) async {
    final client = await open(tester, scale: 1.4);
    await tester.scrollUntilVisible(find.text('Old phone'), 100, scrollable: find.byType(Scrollable).first);
    expect(find.text('My phone'), findsNothing);
    final button = find.descendant(of: find.widgetWithText(ListTile, 'Old phone'), matching: find.byType(TextButton));
    await tester.ensureVisible(button);
    await tester.pumpAndSettle();
    expect(tester.getSize(button).height, greaterThanOrEqualTo(44));
    await tester.tap(button);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(client.removed, isEmpty);
    await tester.tap(button);
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Remove'));
    await tester.pumpAndSettle();
    expect(client.removed, ['old']);
    expect(find.text('Old phone'), findsNothing);
    expect(find.text('Tablet'), findsOneWidget);
    expect(FocusManager.instance.primaryFocus?.debugLabel, 'Phones with access');
    expect(tester.takeException(), isNull);
  });

  testWidgets('forgetting the connected PC ends the access of this phone there', (tester) async {
    final client = await open(tester);
    await tester.tap(find.byType(PopupMenuButton<String>));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Forget computer'));
    await tester.pumpAndSettle();
    expect(find.textContaining('loses its access'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Forget'));
    await tester.pumpAndSettle();
    expect(client.removed, ['mine']);
    expect(client.forgotten, ['a' * 64]);
  });

  testWidgets('an older PC is only forgotten on the phone', (tester) async {
    final client = await open(tester, supported: false);
    expect(find.textContaining('Other phones'), findsNothing);
    await tester.tap(find.byType(PopupMenuButton<String>));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Forget computer'));
    await tester.pumpAndSettle();
    expect(find.textContaining('PC still trusts it'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Forget'));
    await tester.pumpAndSettle();
    expect(client.removed, isEmpty);
    expect(client.forgotten, hasLength(1));
  });
}
