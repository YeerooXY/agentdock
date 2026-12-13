import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/main.dart';

import 'widget_test.dart' show FakeDock, enterChat;

/// flutter test test/reader_visual_test.dart --dart-define=CAPTURE_READER=true
/// writes screenshots to verification/reader/.
const capture = bool.fromEnvironment('CAPTURE_READER');

void main() {
  for (final (name, size, scale) in [
    ('phone', const Size(393, 852), 1.0),
    ('narrow-large-text', const Size(320, 700), 1.6),
  ]) {
    testWidgets('reader has no page buttons and one latest button at $name', (
      tester,
    ) async {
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
            ('monospace', 'roboto-regular.ttf'),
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
      c.screen!.terminal.write(
        '\r\n${List.generate(400, (i) => 'Output line $i').join('\r\n')}',
      );
      final boundary = GlobalKey();
      await tester.pumpWidget(
        RepaintBoundary(key: boundary, child: DockApp(client: c)),
      );
      await enterChat(tester);
      await tester.pumpAndSettle();
      Future<void> shot(String step) async {
        if (!capture) return;
        await tester.runAsync(() async {
          final image =
              await (boundary.currentContext!.findRenderObject()!
                      as RenderRepaintBoundary)
                  .toImage();
          final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
          final file = File('../verification/reader/$name-$step.png');
          file.parent.createSync(recursive: true);
          file.writeAsBytesSync(bytes!.buffer.asUint8List());
          image.dispose();
        });
      }

      for (final text in ['Earlier', 'Later', 'Show new output']) {
        expect(find.text(text), findsNothing);
      }
      await shot('following');
      final scroll = tester
          .widget<SingleChildScrollView>(
            find.byKey(const ValueKey('terminal-reading-scroll')),
          )
          .controller!;
      scroll.jumpTo(scroll.position.maxScrollExtent - 900);
      await tester.pumpAndSettle();
      await shot('scrolled-up');
      c.screen!.terminal.write('\r\nNew output');
      await tester.pump(const Duration(milliseconds: 200));
      await tester.pumpAndSettle();
      await shot('new-output');
      final latest = tester.getRect(
        find.byKey(const ValueKey('reader-latest')),
      );
      // A 48 px target inside the reader, clear of the window edges.
      expect(latest.width, greaterThanOrEqualTo(48));
      expect(latest.right, lessThanOrEqualTo(size.width - 8));
      await tester.tap(find.byKey(const ValueKey('reader-latest')));
      await tester.pumpAndSettle();
      expect(scroll.position.extentAfter, lessThan(1));
      await shot('returned');
      expect(tester.takeException(), isNull);
    });
  }
}
