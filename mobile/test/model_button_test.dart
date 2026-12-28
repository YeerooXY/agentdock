import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/account_usage.dart';
import 'package:agent_dock_mobile/action_row.dart';
import 'package:agent_dock_mobile/app/app_theme.dart';
import 'package:agent_dock_mobile/console_theme.dart';
import 'package:agent_dock_mobile/dock_style.dart';
import 'package:agent_dock_mobile/features/console/effort_look.dart';
import 'package:agent_dock_mobile/features/console/limit_card.dart';
import 'package:agent_dock_mobile/features/console/model_button.dart';

import 'real_font.dart';

/// flutter test test/model_button_test.dart --dart-define=CAPTURE_MODELS=true
/// also writes pictures to verification/models/.
const capture = bool.fromEnvironment('CAPTURE_MODELS');
final boundary = GlobalKey();

Future<void> show(
  WidgetTester tester,
  Widget child, {
  Size size = const Size(360, 420),
  double text = 1,
  bool still = true,
}) async {
  tester.platformDispatcher.accessibilityFeaturesTestValue =
      FakeAccessibilityFeatures(disableAnimations: still);
  tester.platformDispatcher.textScaleFactorTestValue = text;
  tester.view
    ..physicalSize = size
    ..devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
  await tester.pumpWidget(
    RepaintBoundary(
      key: boundary,
      child: MaterialApp(
        debugShowCheckedModeBanner: false,
        theme: buildDockTheme(),
        home: Scaffold(
          body: Padding(padding: const EdgeInsets.all(10), child: child),
        ),
      ),
    ),
  );
  await tester.pump(const Duration(milliseconds: 700));
}

Future<void> picture(WidgetTester tester, String name) async {
  expect(tester.takeException(), isNull);
  if (!capture) return;
  // Tests leave out soft shadows, and the glow is one.
  debugDisableShadows = false;
  for (final object in tester.allRenderObjects) {
    object.markNeedsPaint();
  }
  await tester.pump();
  await tester.runAsync(() async {
    final image =
        await (boundary.currentContext!.findRenderObject()!
                as RenderRepaintBoundary)
            .toImage(pixelRatio: 2);
    final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
    File('../verification/models/$name.png')
      ..parent.createSync(recursive: true)
      ..writeAsBytesSync(bytes!.buffer.asUint8List());
  });
  debugDisableShadows = true;
}

ModelButton button(String? model, String? effort, {VoidCallback? press}) =>
    ModelButton(model: model, effort: effort, onPressed: press ?? () {});

/// The parts that a button shows in this width.
Future<({bool sign, bool word, bool arrow, double width})> parts(
  WidgetTester tester,
  String model,
  String? effort,
  double width, {
  double text = 1,
}) async {
  await show(
    tester,
    Align(
      alignment: Alignment.topLeft,
      child: SizedBox(
        width: width,
        child: Align(
          alignment: Alignment.topLeft,
          child: button(model, effort),
        ),
      ),
    ),
    text: text,
  );
  expect(tester.takeException(), isNull);
  final box = tester.getSize(find.byType(ModelButton));
  expect(box.height, greaterThanOrEqualTo(44));
  expect(box.width, lessThanOrEqualTo(width));
  return (
    sign: find.byType(EffortSign).evaluate().isNotEmpty,
    word: find.byType(EffortWord).evaluate().isNotEmpty,
    arrow: find.byIcon(Icons.expand_more).evaluate().isNotEmpty,
    width: box.width,
  );
}

void main() {
  setUpAll(loadRealFont);

  testWidgets('a narrow box drops the arrow, then the word, never the sign', (
    tester,
  ) async {
    final full = await parts(tester, 'Opus 5.6', 'max', 600);
    expect((full.sign, full.word, full.arrow), (true, true, true));
    // What does not fit goes in steps, and the button never gets wider.
    final seen = <(bool, bool)>[];
    for (var width = full.width; width > 60; width -= 4) {
      final now = await parts(tester, 'Opus 5.6', 'max', width);
      expect(now.sign, isTrue);
      if (seen.lastOrNull != (now.word, now.arrow)) {
        seen.add((now.word, now.arrow));
      }
    }
    expect(seen.first, (true, true));
    expect(seen.contains((true, false)), isTrue);
    expect(seen.last, (false, false));
    expect(
      seen.indexOf((true, false)),
      lessThan(seen.lastIndexWhere((parts) => !parts.$1)),
    );
    for (final text in [1.0, 1.5, 2.0]) {
      await parts(tester, 'Orchestrator (Carbon)', 'xhigh', 160, text: text);
    }
  });

  testWidgets('without a known effort only the model stands there', (
    tester,
  ) async {
    final now = await parts(tester, 'Opus 5.6', null, 300);
    expect((now.sign, now.word, now.arrow), (false, false, true));
    await show(tester, Align(child: button(null, null)));
    expect(find.text('Choose model'), findsOne);
    expect(find.bySemanticsLabel('Choose model'), findsWidgets);
  });

  testWidgets('a finger, Enter and Space open the list, a screen reader hears '
      'model and effort', (tester) async {
    final semantics = tester.ensureSemantics();
    var pressed = 0;
    await show(
      tester,
      Align(child: button('Opus 5.6', 'max', press: () => pressed++)),
    );
    expect(
      tester.getSemantics(find.byType(InkWell)),
      isSemantics(
        label: 'Model, Opus 5.6, Max',
        isButton: true,
        hasTapAction: true,
        isFocusable: true,
      ),
    );
    await tester.tap(find.byType(ModelButton));
    await tester.sendKeyEvent(LogicalKeyboardKey.tab);
    await tester.pump();
    for (final key in [LogicalKeyboardKey.enter, LogicalKeyboardKey.space]) {
      await tester.sendKeyEvent(key);
      await tester.pump();
    }
    expect(pressed, 3);
    // While a message is on its way, the button waits.
    await show(
      tester,
      const Align(
        child: ModelButton(model: 'Opus 5.6', effort: 'max', onPressed: null),
      ),
    );
    await tester.tap(find.byType(ModelButton));
    expect(pressed, 3);
    semantics.dispose();
  });

  testWidgets('the frame moves for the highest levels, rests, and stands still '
      'with reduced motion', (tester) async {
    double turn() => tester.widget<EffortWord>(find.byType(EffortWord)).turn;
    for (final (level, still, moves) in [
      ('high', false, false),
      ('xhigh', false, true),
      ('max', false, true),
      ('ultra', false, true),
      ('max', true, false),
    ]) {
      await tester.pumpWidget(const SizedBox());
      await show(tester, Align(child: button('Opus 5.6', level)), still: still);
      expect(turn() > 0, moves, reason: '$level, still: $still');
      // After one round it rests, which leaves the phone nothing to draw.
      await tester.pump(const Duration(milliseconds: 1300));
      await tester.pump();
      expect(turn(), 0);
      expect(tester.binding.hasScheduledFrame, isFalse, reason: level);
      await tester.pump(const Duration(seconds: 7));
      await tester.pump(const Duration(milliseconds: 700));
      expect(turn() > 0, moves, reason: '$level, second round');
    }
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('a long time stays inside the notice', (tester) async {
    for (final (size, text) in [
      (const Size(320, 900), 2.0),
      (const Size(620, 300), 1.3),
      (const Size(360, 500), 1.0),
    ]) {
      await show(
        tester,
        SingleChildScrollView(
          child: LimitNotice(
            limit: (
              left: 0,
              text: 'Used up (Claude / GPT weekly), resets in 6d 23h',
              limit: 'Claude / GPT weekly',
              back: '6d 23h',
              old: true,
            ),
            close: const SizedBox.square(dimension: 48),
            actions: (oneLine) => const SizedBox(height: 48),
          ),
        ),
        size: size,
        text: text,
      );
      expect(tester.takeException(), isNull, reason: '$size x $text');
      final notice = tester.getRect(find.byType(LimitNotice));
      final time = tester.getRect(find.text('6d 23h'));
      expect(notice.contains(time.topLeft), isTrue);
      expect(notice.contains(time.bottomRight), isTrue);
    }
  });

  testWidgets('pictures of the button', (tester) async {
    for (final (name, text) in [('button', 1.0), ('button-large-text', 1.5)]) {
      await show(
        tester,
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 12,
          children: [
            for (final (model, effort, width) in [
              ('Opus 5.6', 'max', 206.0),
              ('6.2 Sol', 'ultra', 206.0),
              ('Opus 5.6', 'xhigh', 206.0),
              ('Opus 5.6', 'xhigh', 166.0),
              ('Opus 5.6', 'high', 166.0),
              ('Gemini Neon', 'medium', 166.0),
              ('Sonnet 5.6', 'low', 166.0),
              ('Haiku 4.5', null, 166.0),
              (null, null, 166.0),
            ])
              SizedBox(
                width: width,
                child: Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: button(model, effort),
                ),
              ),
          ],
        ),
        size: const Size(260, 540),
        text: text,
      );
      await picture(tester, name);
    }
  });

  testWidgets('pictures of the notice', (tester) async {
    Widget notice(Allowance limit) => LimitNotice(
      limit: limit,
      close: IconButton(
        tooltip: 'Close',
        onPressed: () {},
        icon: const Icon(Icons.close, color: muted),
      ),
      actions: (oneLine) => ActionRow(
        oneLine: oneLine,
        children: [
          for (final text in ['Change model', 'Use another agent'])
            TextButton(
              onPressed: () {},
              child: Text(
                text,
                maxLines: oneLine ? 1 : null,
                overflow: oneLine ? TextOverflow.ellipsis : null,
              ),
            ),
        ],
      ),
    );

    const low = (
      left: 4.0,
      text: '4% left (5-hour)',
      limit: '5-hour',
      back: '1h',
      old: false,
    );
    const used = (
      left: 0.0,
      text: 'Used up (Claude / GPT 5-hour)',
      limit: 'Claude / GPT 5-hour',
      back: '4h 12m',
      old: true,
    );
    for (final (name, size, text) in [
      ('notice-phone', const Size(360, 420), 1.0),
      ('notice-large-text', const Size(320, 780), 1.5),
      ('notice-side', const Size(780, 200), 1.0),
      ('notice-side-small', const Size(640, 200), 1.0),
    ]) {
      await show(
        tester,
        Column(spacing: 14, children: [notice(low), notice(used)]),
        size: size,
        text: text,
      );
      await picture(tester, name);
    }
  });

  testWidgets('pictures of the box and the notice in the darkest themes', (
    tester,
  ) async {
    addTearDown(() => DockAccent.theme = ConsoleTheme.all.first);
    for (final id in ['void', 'redline', 'fiery', 'icy']) {
      DockAccent.theme = ConsoleTheme.all.firstWhere((item) => item.id == id);
      await show(
        tester,
        Column(
          spacing: 14,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            LimitNotice(
              limit: (
                left: 34,
                text: '34% left (Weekly)',
                limit: 'Weekly',
                back: '3d 18h',
                old: false,
              ),
              close: const CloseButton(),
              actions: (oneLine) => ActionRow(
                oneLine: oneLine,
                children: [
                  FilledButton(
                    onPressed: () {},
                    child: const Text('Switch account'),
                  ),
                  TextButton(
                    onPressed: () {},
                    child: const Text('Change model'),
                  ),
                ],
              ),
            ),
            for (final effort in [null, 'low', 'high', 'max'])
              button('Opus 5.6', effort),
          ],
        ),
      );
      // The buttons take on the new color one step after the theme.
      await tester.pump(const Duration(milliseconds: 700));
      await picture(tester, 'box-$id');
    }
  });
}
