import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/features/console/effort_look.dart';
import 'package:agent_dock_mobile/features/console/effort_slider.dart';
import 'package:agent_dock_mobile/features/console/limit_card.dart';
import 'package:agent_dock_mobile/features/console/model_choices.dart';
import 'package:agent_dock_mobile/live_agent_controls.dart';
import 'package:agent_dock_mobile/app/app_theme.dart';
import 'package:agent_dock_mobile/console_theme.dart';
import 'package:agent_dock_mobile/dock_style.dart';

import 'pending_agent_controls_test.dart' show SettingsDock;
import 'real_font.dart';

const capture = bool.fromEnvironment('CAPTURE_MODELS');
const _five = ['low', 'medium', 'high', 'xhigh', 'max'];

Map<String, dynamic> _model(String name, [List<String> efforts = const []]) => {
  'id': name.toLowerCase().replaceAll(' ', '-'),
  'name': name,
  'efforts': efforts,
};
final claude = [
  {
    ..._model('Default (recommended)', _five),
    'id': 'default',
    'resolvedModel': 'claude-opus-5-6',
  },
  for (final name in [
    'Opus 5.6',
    'Sonnet 5.6',
    'Fable 5.2',
    'Haiku 5.5',
    'Opus 5.5',
    'Sonnet 5.5',
    'Fable 5.1',
  ])
    _model(name, _five),
  _model('Haiku 4.5'),
  for (final name in [
    'Sonnet 5',
    'Opus 5',
    'Fable 5',
    'Opus 4.8',
    'Opus 4.7',
    'Opus 4.6',
  ])
    _model(name, _five),
];
final codex = [
  for (final name in [
    'GPT-6.3-Astra',
    'GPT-6.2-Astra',
    'GPT-6.2-Sol',
    'GPT-6.1 Terra',
    'GPT-6.1-Sol',
    'GPT-6-Astra',
    'GPT-6-Sol',
  ])
    _model(name, [..._five, 'ultra']),
  for (final name in ['GPT-6-Luna', 'GPT-5.6-Luna']) _model(name, _five),
];
final antigravity = [
  for (final kind in ['Helium', 'Hydrogen'])
    for (final level in ['High', 'XHigh', 'Medium', 'Low'])
      _model('Gemini $kind ($level)'),
];

/// Antigravity counts its own models and those of others apart.
const _own = 'gemini-models', _others = 'claude-and-gpt-models';
final twoLimits = [
  for (final (name, efforts, group) in [
    ('Gemini Neon', ['low', 'medium', 'high', 'xhigh'], _own),
    ('Gemini Carbon', ['low', 'medium', 'high'], _own),
    ('Gemini Helium', ['low', 'medium', 'high', 'xhigh'], _own),
    ('Gemini Hydrogen', ['low', 'medium', 'high', 'xhigh'], _own),
    ('Orchestrator (Neon)', <String>[], _own),
    ('Orchestrator (Carbon)', <String>[], _own),
    ('Claude Opus 5.5', ['low', 'medium', 'high'], _others),
    ('Claude Sonnet 5.5', ['low', 'medium', 'high'], _others),
  ])
    {..._model(name, efforts), 'limitGroup': group},
];
Map<String, dynamic> get antigravityUsage => {
  'id': 'account-a',
  'provider': 'antigravity',
  'check': {'status': 'current'},
  'windows': [
    for (final (group, label, used, left) in [
      (_own, 'Gemini weekly', 27, const Duration(days: 3, hours: 18)),
      (
        _others,
        'Claude / GPT 5-hour',
        100,
        const Duration(hours: 4, minutes: 12),
      ),
    ])
      {
        'modelGroup': group,
        'label': label,
        'usedPercent': used,
        'resetsAt': DateTime.now().add(left).millisecondsSinceEpoch,
      },
  ],
};

final boundary = GlobalKey();

Future<SettingsDock> open(
  WidgetTester tester,
  List<Map<String, dynamic>> models,
  String model, {
  Size size = const Size(360, 780),
  double text = 1,
  Map<String, dynamic>? usage,
  String? effort = 'medium',
  bool still = true,
}) async {
  // Max and Ultra never stand still by themselves.
  tester.platformDispatcher.accessibilityFeaturesTestValue =
      FakeAccessibilityFeatures(disableAnimations: still);
  addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  tester.platformDispatcher.textScaleFactorTestValue = text;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  final c = SettingsDock()..choices = models;
  addTearDown(c.dispose);
  if (usage != null) {
    c.state['usage'] = [usage];
    c.state['sessions'][0]['provider'] = usage['provider'];
  }
  c.state['sessions'][0].addAll({
    'model': model,
    'effort': ?effort,
    'launchId': 'launch-a',
    'accountId': 'account-a',
    'consoleKey': 'console-a',
    'providerSessionId': 'chat-a',
  });
  await tester.pumpWidget(
    RepaintBoundary(
      key: boundary,
      child: MaterialApp(
        debugShowCheckedModeBanner: false,
        theme: buildDockTheme(),
        home: Scaffold(
          body: Builder(
            builder: (context) => TextButton(
              onPressed: () => showModalBottomSheet<void>(
                context: context,
                showDragHandle: true,
                isScrollControlled: true,
                useSafeArea: true,
                builder: (_) => LiveAgentControls(client: c, action: 'Model'),
              ),
              child: const Text('Open'),
            ),
          ),
        ),
      ),
    ),
  );
  await tester.tap(find.text('Open'));
  if (still) {
    await tester.pumpAndSettle();
  } else {
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));
  }
  return c;
}

Future<void> picture(WidgetTester tester, String name) async {
  expect(tester.takeException(), isNull);
  if (!capture) return;
  // A test does not wait for the logo.
  await tester.runAsync(() async {
    for (final logo in find.byType(Image).evaluate()) {
      await precacheImage((logo.widget as Image).image, logo);
    }
  });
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
}

void main() {
  setUpAll(loadRealFont);

  test('a model name is split into its family and version', () {
    expect(modelParts('Opus 5.6'), (family: 'Opus', version: '5.6'));
    expect(modelParts('GPT-6.2-Sol'), (family: 'Sol', version: '6.2'));
    expect(modelParts('GPT-6.1 Terra'), (family: 'Terra', version: '6.1'));
    expect(modelParts('Gemini Helium (XHigh)'), (
      family: 'Gemini Helium',
      version: 'xhigh',
    ));
    expect(modelParts('Orchestrator (Neon)'), (
      family: 'Orchestrator',
      version: 'Neon',
    ));
    for (final whole in [
      'Default (recommended)',
      'Test Model A',
      'qwen3-coder:30b',
      '6.2',
    ]) {
      expect(modelParts(whole), (family: whole, version: ''));
    }
  });

  testWidgets('effort stands above the models, and each family is one row', (
    tester,
  ) async {
    await open(tester, claude, 'opus-5.6');
    final effort = tester.getBottomLeft(find.byType(EffortSlider)).dy;
    expect(effort, lessThan(tester.getTopLeft(find.text('Opus')).dy));
    for (final family in ['Opus', 'Sonnet', 'Fable', 'Haiku']) {
      expect(find.text(family), findsOneWidget);
    }
    // Everything fits on a phone without scrolling.
    expect(
      tester.getBottomLeft(find.text('Recommended')).dy,
      lessThan(tester.getTopLeft(find.text('Done')).dy),
    );
    await picture(tester, 'claude');
    await tester.tap(find.text('High'));
    await tester.tap(find.byKey(const ValueKey('model-sonnet-5.6')));
    await tester.pumpAndSettle();
    expect(find.text('Use Sonnet 5.6'), findsOneWidget);
    await picture(tester, 'claude-changed');
  });

  testWidgets('a model without effort says so, and the models stay in place', (
    tester,
  ) async {
    await open(tester, claude, 'opus-5.6');
    final before = tester.getTopLeft(find.text('Opus')).dy,
        bottom = tester.getBottomLeft(find.text('Haiku')).dy;
    await tester.tap(find.byKey(const ValueKey('model-haiku-4.5')));
    await tester.pumpAndSettle();
    expect(find.text('Haiku 4.5 has no effort setting.'), findsOneWidget);
    expect(
      tester.getBottomLeft(find.text('Haiku')).dy -
          tester.getTopLeft(find.text('Opus')).dy,
      bottom - before,
    );
    await picture(tester, 'no-effort');
  });

  testWidgets('the effort follows a tap, a drag and the keys', (tester) async {
    final c = await open(tester, claude, 'opus-5.6');
    EffortSlider slider() => tester.widget(find.byType(EffortSlider));
    final box = tester.getRect(find.byType(EffortSlider));
    await tester.tap(find.text('High'));
    await tester.pumpAndSettle();
    expect(slider().value, 'high');
    expect(find.text('Use Opus 5.6'), findsOneWidget);
    // Past both ends it stays on the last step.
    final finger = await tester.startGesture(
      box.topLeft + const Offset(20, 17),
    );
    for (var i = 0; i < 12; i++) {
      await finger.moveBy(const Offset(40, 0));
      await tester.pump();
    }
    expect(slider().value, 'max');
    await finger.moveBy(const Offset(-900, 0));
    await finger.up();
    await tester.pumpAndSettle();
    expect(slider().value, null);

    await tester.tap(find.text('Low'));
    await tester.pumpAndSettle();
    for (final (key, value) in [
      (LogicalKeyboardKey.arrowRight, 'medium'),
      (LogicalKeyboardKey.end, 'max'),
      (LogicalKeyboardKey.arrowRight, 'max'),
      (LogicalKeyboardKey.arrowLeft, 'xhigh'),
      (LogicalKeyboardKey.home, null),
      (LogicalKeyboardKey.arrowRight, 'low'),
    ]) {
      await tester.sendKeyEvent(key);
      await tester.pumpAndSettle();
      expect(slider().value, value, reason: '$key');
    }
    await tester.tap(find.text('Use Opus 5.6'));
    await tester.pumpAndSettle();
    final sent = c.payloads[c.calls.indexOf('console.settings')];
    expect((sent['model'], sent['effort']), ('opus-5.6', 'low'));
  });

  testWidgets('the sheet keeps its height while the effort changes', (
    tester,
  ) async {
    await open(tester, claude, 'opus-5.6');
    final top = tester.getTopLeft(find.byType(EffortSlider));
    await tester.tap(find.text('Max'));
    await tester.pumpAndSettle();
    expect(tester.getTopLeft(find.byType(EffortSlider)), top);
  });

  testWidgets('the running model is marked by its own name', (tester) async {
    await open(tester, [
      claude.first,
      {
        ..._model('Opus 5.6', _five),
        'id': 'opus',
        'resolvedModel': 'claude-opus-5-6',
      },
    ], 'claude-opus-5-6');
    expect(
      tester.widget<ModelFamilies>(find.byType(ModelFamilies)).value,
      'opus',
    );
    expect(find.text('Done'), findsOneWidget);
  });

  testWidgets('a screen reader hears the whole name and what is chosen', (
    tester,
  ) async {
    final semantics = tester.ensureSemantics();
    await open(tester, claude, 'opus-5.6');
    expect(
      tester.getSemantics(find.text('5.6').first),
      isSemantics(
        label: 'Opus 5.6',
        isChecked: true,
        isInMutuallyExclusiveGroup: true,
        isButton: true,
      ),
    );
    expect(
      tester.getSemantics(find.byType(EffortSlider)),
      isSemantics(
        label: 'Effort',
        value: 'Medium',
        increasedValue: 'High',
        decreasedValue: 'Low',
        isSlider: true,
        hasIncreaseAction: true,
        hasDecreaseAction: true,
      ),
    );
    semantics.dispose();
  });

  testWidgets('the line has the colors of the levels that a model offers', (
    tester,
  ) async {
    // Both have three levels, and the knob stays in the middle.
    Future<CustomPainter> line(List<String> levels) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: EffortSlider(
              provider: 'claude',
              levels: levels,
              value: levels[1],
              none: '',
              onChanged: (_) {},
            ),
          ),
        ),
      );
      return tester
          .widgetList<CustomPaint>(
            find.descendant(
              of: find.byType(EffortSlider),
              matching: find.byType(CustomPaint),
            ),
          )
          .map((paint) => paint.painter!)
          .firstWhere((painter) => '$painter'.contains('_Track'));
    }

    final before = await line(['low', 'medium', 'high']);
    final after = await line(['medium', 'high', 'max']);
    expect(after.shouldRepaint(before), isTrue);
    expect(after.shouldRepaint(after), isFalse);
  });

  testWidgets('only the highest levels move, and not with reduced motion', (
    tester,
  ) async {
    double turn() =>
        tester.widget<EffortWord>(find.byType(EffortWord).first).turn;
    for (final (level, still, moves) in [
      ('high', false, false),
      ('xhigh', false, true),
      ('max', false, true),
      ('max', true, false),
    ]) {
      await open(tester, claude, 'opus-5.6', effort: level, still: still);
      final before = turn();
      await tester.pump(const Duration(milliseconds: 400));
      expect(turn() != before, moves, reason: '$level, still: $still');
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('a used-up limit leads to a model with something left', (
    tester,
  ) async {
    final semantics = tester.ensureSemantics();
    await open(tester, twoLimits, 'claude-opus-5.5', usage: antigravityUsage);
    expect(find.byType(LimitCard), findsNWidgets(2));
    for (final text in [
      'Gemini, 73% left (Gemini weekly), resets in 3d 18h',
      'Claude and GPT, Used up (Claude / GPT 5-hour), resets in 4h 12m',
    ]) {
      expect(find.bySemanticsLabel(text), findsOne);
    }
    for (final text in ['73%', '4h 12m', '5-hour limit used up']) {
      expect(find.text(text), findsOne);
    }
    expect(find.text('Weekly limit, full again in 3d\u00a018h'), findsOne);
    await tester.tap(find.byKey(const ValueKey('model-gemini-neon')));
    await tester.pumpAndSettle();
    expect(find.text('Use Gemini Neon'), findsOne);
    await picture(tester, 'two-limits-chosen');
    semantics.dispose();
  });

  testWidgets('a model with a limit of its own is named once', (tester) async {
    const group = 'gemini-4-argon';
    await open(
      tester,
      [
        ...twoLimits,
        {
          ..._model('Gemini 4 Argon', ['low', 'high']),
          'limitGroup': group,
        },
      ],
      'gemini-neon',
      size: const Size(360, 1100),
      usage: {
        ...antigravityUsage,
        'windows': [
          ...antigravityUsage['windows'] as List,
          {
            'modelGroup': group,
            'label': 'Gemini 4 Argon weekly',
            'usedPercent': 60,
          },
        ],
      },
    );
    expect(find.text('Gemini 4 Argon'), findsOne);
    expect(find.text('Argon'), findsOne);
    await tester.tap(find.text('Argon'));
    await tester.pumpAndSettle();
    expect(find.text('Use Gemini Argon'), findsOne);
  });

  for (final theme in ConsoleTheme.all) {
    testWidgets('the words in the color of ${theme.id} can be read', (
      tester,
    ) async {
      DockAccent.theme = theme;
      addTearDown(() => DockAccent.theme = ConsoleTheme.all.first);
      await open(
        tester,
        twoLimits,
        'gemini-neon',
        effort: 'xhigh',
        usage: antigravityUsage,
      );
      final words = tester
          .widget<Text>(find.text('Orchestrator'))
          .style!
          .color!;
      // The lightest place of the card below them.
      const ground = Color(0xff20343c);
      expect(
        (words.computeLuminance() + .05) / (ground.computeLuminance() + .05),
        greaterThan(3),
        reason: '$words',
      );
      await picture(tester, 'theme-${theme.id}');
    });
  }

  for (final (name, models, model, effort) in [
    ('claude', claude, 'opus-5.6', 'max'),
    ('codex', codex, 'gpt-6.2-sol', 'ultra'),
    ('antigravity', antigravity, 'gemini-helium-(high)', null),
    ('two-limits', twoLimits, 'gemini-neon', 'high'),
  ]) {
    for (final (profile, size, text) in [
      ('phone', const Size(360, 780), 1.0),
      ('large-text', const Size(320, 700), 1.5),
      ('side', const Size(780, 360), 1.0),
      ('tablet', const Size(820, 1180), 1.0),
    ]) {
      testWidgets('$name fits $profile', (tester) async {
        await open(
          tester,
          models,
          model,
          size: size,
          text: text,
          effort: effort,
          usage: models == twoLimits ? antigravityUsage : null,
        );
        for (final element
            in find
                .byType(EffortSlider)
                .evaluate()
                .followedBy(find.byType(ModelFamilies).evaluate())) {
          expect(
            (element.renderObject! as RenderBox).size.width,
            lessThanOrEqualTo(size.width - 32),
          );
        }
        await picture(tester, '$name-$profile');
      });
    }
  }
}
