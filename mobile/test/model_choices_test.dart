import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/features/console/model_choices.dart';
import 'package:agent_dock_mobile/live_agent_controls.dart';
import 'package:agent_dock_mobile/app/app_theme.dart';

import 'pending_agent_controls_test.dart' show SettingsDock;

const capture = bool.fromEnvironment('CAPTURE_MODELS');
const _five = ['low', 'medium', 'high', 'xhigh', 'max'];

Map<String, dynamic> _model(String name, [List<String> efforts = const []]) => {
  'id': name.toLowerCase().replaceAll(' ', '-'),
  'name': name,
  'efforts': efforts,
};
final claude = [
  _model('Default (recommended)', _five),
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

final boundary = GlobalKey();

Future<SettingsDock> open(
  WidgetTester tester,
  List<Map<String, dynamic>> models,
  String model, {
  Size size = const Size(360, 780),
  double text = 1,
}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  tester.platformDispatcher.textScaleFactorTestValue = text;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  final c = SettingsDock()..choices = models;
  addTearDown(c.dispose);
  c.state['sessions'][0].addAll({
    'model': model,
    'effort': 'medium',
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
  await tester.pumpAndSettle();
  return c;
}

Future<void> picture(WidgetTester tester, String name) async {
  expect(tester.takeException(), isNull);
  if (!capture) return;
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
  setUpAll(() async {
    if (!capture) return;
    for (final (family, file) in [
      ('Roboto', 'roboto-regular.ttf'),
      ('MaterialIcons', 'materialicons-regular.otf'),
    ]) {
      final bytes = File(
        '../.build/mobile-tools/flutter/bin/cache/artifacts/material_fonts/$file',
      ).readAsBytesSync();
      await (FontLoader(
        family,
      )..addFont(Future.value(ByteData.sublistView(bytes)))).load();
    }
  });

  test('a model name is split into its family and version', () {
    expect(modelParts('Opus 5.6'), (family: 'Opus', version: '5.6'));
    expect(modelParts('GPT-6.2-Sol'), (family: 'Sol', version: '6.2'));
    expect(modelParts('GPT-6.1 Terra'), (family: 'Terra', version: '6.1'));
    expect(modelParts('Gemini Helium (XHigh)'), (
      family: 'Gemini Helium',
      version: 'xhigh',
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
    final effort = tester.getTopLeft(find.text('Effort')).dy;
    expect(effort, lessThan(tester.getTopLeft(find.text('Opus')).dy));
    for (final family in ['Opus', 'Sonnet', 'Fable', 'Haiku']) {
      expect(find.text(family), findsOneWidget);
    }
    // Everything fits on a phone without scrolling.
    expect(
      tester.getBottomLeft(find.text('Haiku')).dy,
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
      tester.getSemantics(find.text('Low')),
      isSemantics(
        label: 'Low',
        isChecked: false,
        isInMutuallyExclusiveGroup: true,
      ),
    );
    semantics.dispose();
  });

  for (final (name, models, model) in [
    ('claude', claude, 'opus-5.6'),
    ('codex', codex, 'gpt-6.2-sol'),
    ('antigravity', antigravity, 'gemini-helium-(high)'),
  ]) {
    for (final (profile, size, text) in [
      ('phone', const Size(360, 780), 1.0),
      ('large-text', const Size(320, 700), 1.5),
      ('side', const Size(780, 360), 1.0),
      ('tablet', const Size(820, 1180), 1.0),
    ]) {
      testWidgets('$name fits $profile', (tester) async {
        await open(tester, models, model, size: size, text: text);
        for (final element
            in find
                .byType(EffortScale)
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
