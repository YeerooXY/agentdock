import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/main.dart';

import 'widget_test.dart' show FakeDock, composerAction;

/// flutter test test/console_input_visual_test.dart --dart-define=CAPTURE_INPUT=true
/// writes screenshots to verification/console-input/.
const capture = bool.fromEnvironment('CAPTURE_INPUT');

String screen(String fixture) =>
    File('test/fixtures/$fixture')
        .readAsStringSync()
        .trimRight()
        .replaceAll('\n', '\r\n');

void main() {
  for (final (name, size, scale) in [
    ('phone', const Size(393, 852), 1.0),
    ('narrow-large-text', const Size(320, 700), 1.6),
  ]) {
    testWidgets('console input screens lay out at $name', (tester) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      if (capture) {
        await tester.runAsync(() async {
          for (final font in [
            ('Roboto', 'roboto-regular.ttf'),
            ('MaterialIcons', 'materialicons-regular.otf'),
          ]) {
            final bytes = File(
              '../.build/mobile-tools/flutter/bin/cache/artifacts/material_fonts/${font.$2}',
            ).readAsBytesSync();
            await (FontLoader(
              font.$1,
            )..addFont(Future.value(ByteData.sublistView(bytes)))).load();
          }
        });
      }
      final c = FakeDock();
      addTearDown(c.dispose);
      c.sessions.first['provider'] = 'claude';
      final boundary = GlobalKey();
      await tester.pumpWidget(
        RepaintBoundary(
          key: boundary,
          child: DockApp(client: c),
        ),
      );
      await tester.pumpAndSettle();
      Future<void> shot(String step) async {
        expect(tester.takeException(), isNull, reason: step);
        if (!capture) return;
        await tester.runAsync(() async {
          final image =
              await (boundary.currentContext!.findRenderObject()!
                      as RenderRepaintBoundary)
                  .toImage();
          final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
          final file = File('../verification/console-input/$name-$step.png');
          file.parent.createSync(recursive: true);
          file.writeAsBytesSync(bytes!.buffer.asUint8List());
          image.dispose();
        });
      }

      final terminal = c.screen!.terminal;
      terminal.write('\x1b[2J\x1b[H${screen('claude-questions-multi.txt')}');
      await tester.pumpAndSettle();
      expect(find.text('Submit'), findsOneWidget);
      expect(find.byIcon(Icons.check_box_outline_blank), findsWidgets);
      await shot('pick-several');

      final rule = '─' * 60;
      terminal.write(
        '\x1b[2J\x1b[H● Done.\r\n\r\n$rule\r\n❯ \x1b[2mrun the tests and fix any failures\x1b[0m\r\n$rule',
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('prompt-suggestion')), findsOneWidget);
      await shot('suggestion');

      await composerAction(tester, 'Terminal keys');
      await shot('keyboard-letters');
      await tester.tap(find.byTooltip('Numbers and symbols'));
      await tester.pumpAndSettle();
      await shot('keyboard-numbers');
      expect(c.inputs, isEmpty);
    });
  }
}
