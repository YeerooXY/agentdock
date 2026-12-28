import 'dart:io';
import 'dart:ui' as ui;

import 'package:agent_dock_mobile/app/app_theme.dart';
import 'package:agent_dock_mobile/console_theme.dart';
import 'package:agent_dock_mobile/dock_style.dart';
import 'package:agent_dock_mobile/release_notes.dart';
import 'package:agent_dock_mobile/settings_page.dart';
import 'package:agent_dock_mobile/update_panel.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';

import 'settings_page_test.dart' show ListDock;

/// Every page behind the settings list, full and empty, on a small phone, with
/// large text and on its side. Nothing may overflow.
///
/// flutter test test/settings_visual_test.dart --dart-define=CAPTURE_PHONE=true
/// also writes pictures to artifacts/phone-settings-pages/.
const capture = bool.fromEnvironment('CAPTURE_PHONE');

const _tools = [
  {'name': 'Meshy AI', 'status': 'Connected'},
  {'name': 'Blender', 'status': 'Connected'},
  {'name': 'Upscayl', 'status': 'Connected'},
  {'name': 'Unity', 'status': 'Needs setup', 'action': 'On your PC: open Settings, then Tools & skills, and set up Unity.'},
  {'name': 'MiroFish', 'status': 'Off'},
  {'name': 'Reverse Engineer Anything', 'status': 'Failing', 'error': 'The program stopped while it started.'},
];

class SettingsPC extends ListDock {
  @override
  Future<dynamic> request(String method, [Map<String, dynamic> payload = const {}]) async => method == 'devices.list'
      ? [
          {'id': 'mine', 'name': 'Android phone', 'connected': true, 'own': true},
          if (pairing != null) {'id': 'old', 'name': 'Old phone', 'connected': false, 'own': false},
          if (pairing != null) {'id': 'tablet', 'name': 'Tablet', 'connected': true, 'own': false},
        ]
      : super.request(method, payload);
}

/// Styles without a font show as blocks in a test.
ThemeData _withFont(ThemeData theme) {
  const font = WidgetStatePropertyAll(TextStyle(fontFamily: 'Roboto', fontSize: 14));
  return theme.copyWith(
    appBarTheme: theme.appBarTheme.copyWith(titleTextStyle: theme.appBarTheme.titleTextStyle!.copyWith(fontFamily: 'Roboto')),
    filledButtonTheme: FilledButtonThemeData(style: theme.filledButtonTheme.style!.copyWith(textStyle: font)),
    outlinedButtonTheme: OutlinedButtonThemeData(style: theme.outlinedButtonTheme.style!.copyWith(textStyle: font)),
  );
}

const _notes = [
  ReleaseNotes('0.6.0-preview.74', [
    (title: 'Keep going until finished', points: ['Press the endless loop in the message box and say in one sentence what you want.', 'A bar shows how many points are true. Press it for the pictures.']),
    (title: 'Phone', points: ['Type / in the message box to see the commands of Claude Code or Codex.']),
    (title: 'Fixed', points: ['Attached pictures never fill up.']),
  ]),
];

void main() {
  setUpAll(() async {
    if (!capture) return;
    for (final font in [('Roboto', 'roboto-regular.ttf'), ('monospace', 'roboto-regular.ttf'), ('MaterialIcons', 'materialicons-regular.otf')]) {
      final data = File('../.build/mobile-tools/flutter/bin/cache/artifacts/material_fonts/${font.$2}').readAsBytesSync();
      await (FontLoader(font.$1)..addFont(Future.value(ByteData.sublistView(data)))).load();
    }
  });
  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    AppUpdates.instance.reset();
  });
  tearDown(() {
    AppUpdates.instance.reset();
    DockAccent.theme = ConsoleTheme.all.first;
  });

  for (final (profile, size, scale, theme, full) in [
    ('phone', const Size(384, 832), 1.0, 'icy', true),
    ('empty', const Size(360, 740), 1.0, 'redline', false),
    ('small', const Size(320, 640), 1.0, 'cyber', true),
    ('large-text', const Size(360, 740), 2.0, 'icy', true),
    ('side', const Size(780, 360), 1.0, 'icy', true),
  ]) {
    testWidgets('the settings pages fit: $profile', (tester) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      final boundary = GlobalKey();
      final client = SettingsPC()..state['capabilities'] = ['tools.status', 'devices.manage'];
      addTearDown(client.dispose);
      DockAccent.theme = ConsoleTheme.all.firstWhere((item) => item.id == theme);
      client.appearance = client.appearance.copyWith(themeId: theme);
      AppUpdates.instance.version = full ? '0.6.0-preview.73' : '0.6.0-preview.74';
      AppUpdates.instance.checkedAt = DateTime.now();
      if (full) {
        client.pairing = {'name': 'Desktop upstairs', 'pin': 'pc-cert', 'url': 'https://100.100.1.1:47831'};
        await tester.runAsync(() => client.devices.put(client.pairing!, activate: true));
        client.received = 4400000;
        client.summary['apis'] = [
          {'id': 'a', 'name': 'Drafting', 'protocol': 'openai'},
          {'id': 'b', 'name': 'Local', 'protocol': 'openai'},
        ];
        client.summary['tools'] = _tools;
        client.summary['setupRequests'] = [
          {'agent': 'Shop', 'name': 'Meshy key', 'kind': 'Key', 'action': 'On your PC: open Settings, then Tools & skills.'},
        ];
        AppUpdates.instance
          ..notes = _notes
          ..release = {'version': '0.6.0-preview.74', 'size': 28 * 1024 * 1024};
      } else {
        client.summary.addAll({'apis': [], 'keys': [{'name': 'Saved keys: 0'}], 'tools': [], 'instructions': ''});
      }

      Future<void> shot(String name) async {
        if (capture) {
          await tester.runAsync(() async {
            for (final element in find.byType(Image).evaluate().toList()) {
              await precacheImage((element.widget as Image).image, element);
            }
            for (final element in find.byType(Container).evaluate().toList()) {
              final look = (element.widget as Container).decoration;
              if (look is BoxDecoration && look.image != null) await precacheImage(look.image!.image, element);
            }
          });
        }
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull, reason: '$profile $name');
        if (!capture) return;
        await tester.runAsync(() async {
          final image = await (boundary.currentContext!.findRenderObject()! as RenderRepaintBoundary).toImage(pixelRatio: 2);
          final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
          File('../artifacts/phone-settings-pages/$profile-$name.png')
            ..parent.createSync(recursive: true)
            ..writeAsBytesSync(bytes!.buffer.asUint8List());
          image.dispose();
        });
      }

      await tester.pumpWidget(RepaintBoundary(
        key: boundary,
        child: MaterialApp(
          debugShowCheckedModeBanner: false,
          theme: _withFont(buildDockTheme()),
          home: Scaffold(body: SafeArea(child: SettingsPage(client: client))),
        ),
      ));
      await tester.pumpAndSettle();
      await shot('list');
      for (final (title, name) in [
        ('App update', 'update'),
        ('Appearance', 'appearance'),
        ('Notifications', 'notifications'),
        ('Mobile data', 'data'),
        (full ? 'Desktop upstairs' : client.pcName, 'devices'),
        ('Tools', 'tools'),
        ('Models', 'models'),
        ('Saved keys', 'keys'),
        ('Instructions', 'instructions'),
      ]) {
        await tester.scrollUntilVisible(find.text(title), 100, scrollable: find.byType(Scrollable).first);
        await tester.ensureVisible(find.text(title));
        await tester.pumpAndSettle();
        await tester.tap(find.text(title).first);
        await tester.pumpAndSettle();
        await shot(name);
        final page = find.byType(Scrollable).hitTestable().first;
        if (name == 'update' && full) {
          await tester.ensureVisible(find.text('Keep going until finished'));
          await tester.pumpAndSettle();
          await tester.tap(find.text('Keep going until finished'));
          await tester.pumpAndSettle();
          expect(find.textContaining('A bar shows'), findsOneWidget);
          await shot('$name-open');
        }
        await tester.drag(page, const Offset(0, -3000), warnIfMissed: false);
        await shot('$name-end');
        await tester.pageBack();
        await tester.pumpAndSettle();
        await tester.drag(find.byType(Scrollable).first, const Offset(0, 3000));
        await tester.pumpAndSettle();
      }
    });
  }
}
