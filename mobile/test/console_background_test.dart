import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:agent_dock_mobile/console_surface.dart';
import 'package:agent_dock_mobile/console_theme.dart';
import 'package:agent_dock_mobile/features/appearance/festive_sky.dart';
import 'package:agent_dock_mobile/features/appearance/shooting_star.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

const _size = Size(300, 420);

/// The background at one moment, as plain bytes.
Future<Uint8List> _frame(ConsoleAppearance look, double seconds) async {
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  canvas.drawColor(look.theme.background, BlendMode.src);
  final now = AlwaysStoppedAnimation(seconds);
  ConsoleAtmospherePainter(look, now).paint(canvas, _size);
  if (look.themeId == 'christmas') {
    CandleFlamesPainter(now, tall: true).paint(canvas, _size);
  }
  final picture = recorder.endRecording();
  final image = await picture.toImage(_size.width ~/ 1, _size.height ~/ 1);
  picture.dispose();
  final bytes = (await image.toByteData())!.buffer.asUint8List();
  image.dispose();
  return bytes;
}

/// How much of the picture changes from one moment to the next.
Future<double> _change(ConsoleAppearance look, double from, double to) async {
  final a = await _frame(look, from), b = await _frame(look, to);
  var sum = 0;
  for (var i = 0; i < a.length; i++) {
    sum += (a[i] - b[i]).abs();
  }
  return sum / a.length;
}

double _clock(WidgetTester tester) =>
    (tester
                .widget<CustomPaint>(
                  find.byKey(const ValueKey('console-atmosphere')),
                )
                .painter!
            as ConsoleAtmospherePainter)
        .seconds
        .value;

Widget _console(ConsoleAppearance look) => MaterialApp(
  home: MediaQuery(
    data: const MediaQueryData(size: Size(320, 500)),
    child: ConsoleSurface(
      appearance: look,
      openingKey: 'one',
      child: const SizedBox(),
    ),
  ),
);

void main() {
  test('the background never jumps, also after minutes and hours', () async {
    for (final (theme, festive) in [
      for (final theme in ConsoleTheme.all) (theme.id, false),
      ('classic', true),
      ('redline', true),
      ('christmas', true),
    ]) {
      final look = ConsoleAppearance(
        themeId: theme,
        starLevel: 4,
        festive: festive,
      );
      if (look.skies.isEmpty) continue;
      // Two frames of a phone with 60 pictures a second.
      const frame = 1 / 60;
      var usual = 0.0;
      for (final at in [17.3, 31.7, 44.1]) {
        // Without the streak that crosses the sky now and then.
        if (shootingStarAt(at, _size) != null) continue;
        usual = math.max(usual, await _change(look, at, at + frame));
      }
      for (final at in [60.0, 120.0, 600.0, 3600.0, 36000.0]) {
        if (shootingStarAt(at, _size) != null) continue;
        final here = await _change(look, at - frame / 2, at + frame / 2);
        expect(
          here,
          lessThan(usual * 1.8 + .02),
          reason: '$theme festive: $festive at $at s',
        );
      }
      // A minute later the sky is another one.
      expect(
        await _change(look, 3, 63),
        greaterThan(usual * 3),
        reason: '$theme festive: $festive shows the same picture again',
      );
    }
  });

  testWidgets('time goes on past a minute and into the next console', (
    tester,
  ) async {
    tester.platformDispatcher.accessibilityFeaturesTestValue =
        const FakeAccessibilityFeatures();
    await tester.pumpWidget(_console(const ConsoleAppearance()));
    await tester.pump();
    final start = _clock(tester);
    var last = start;
    for (var i = 0; i < 140; i++) {
      await tester.pump(const Duration(milliseconds: 500));
      expect(_clock(tester), closeTo(last + .5, .01));
      last = _clock(tester);
    }
    expect(last, closeTo(start + 70, .1));
    // Another console goes on where this one stopped.
    await tester.pumpWidget(const SizedBox());
    await tester.pumpWidget(_console(const ConsoleAppearance()));
    expect(_clock(tester), closeTo(last, .1));
    // Without motion it stands still, and it does not start over afterwards.
    await tester.pumpWidget(
      _console(const ConsoleAppearance(ambientMotion: false)),
    );
    final stopped = _clock(tester);
    await tester.pump(const Duration(seconds: 3));
    expect(_clock(tester), stopped);
    await tester.pumpWidget(_console(const ConsoleAppearance()));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    expect(_clock(tester), closeTo(stopped + .5, .02));
    await tester.pumpWidget(const SizedBox());
  });

  test('Christmas effects fall on every theme, unless the stars are off', () {
    for (final theme in ConsoleTheme.all) {
      final look = ConsoleAppearance(themeId: theme.id, festive: true);
      expect(look.skies, contains(SkyKind.festive), reason: theme.id);
      expect(look.skies.length, theme.id == 'christmas' ? 2 : 1);
      expect(look.copyWith(starLevel: 0).skies, isEmpty);
    }
    expect(const ConsoleAppearance(themeId: 'redline').skies, isEmpty);
    expect(const ConsoleAppearance(themeId: 'christmas').skies, [
      SkyKind.candle,
    ]);
  });

  testWidgets(
    'the picture of the theme keeps its size with the keyboard open',
    (tester) async {
      Widget console(double height, String theme) => MaterialApp(
        home: Align(
          alignment: Alignment.topCenter,
          child: SizedBox(
            width: 320,
            height: height,
            child: ConsoleSurface(
              appearance: ConsoleAppearance(themeId: theme),
              openingKey: 'one',
              child: const SizedBox(),
            ),
          ),
        ),
      );
      final texture = find.byKey(const ValueKey('console-texture'));
      String name() =>
          ((tester.widget<Image>(texture).image) as AssetImage).assetName;
      await tester.pumpWidget(console(500, 'icy'));
      final large = tester.getRect(texture);
      await tester.pumpWidget(console(240, 'icy'));
      expect(tester.getRect(texture), large);
      expect(name(), 'assets/textures/icy.webp');
      // Christmas has a picture of its own for an upright screen.
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      tester.view.physicalSize = const Size(400, 800);
      await tester.pumpWidget(console(500, 'christmas'));
      expect(name(), 'assets/textures/christmas-tall.webp');
      tester.view.physicalSize = const Size(800, 400);
      await tester.pumpWidget(console(300, 'christmas'));
      expect(name(), 'assets/textures/christmas.webp');
      await tester.pumpWidget(console(300, 'redline'));
      expect(texture, findsNothing);
    },
  );
}
