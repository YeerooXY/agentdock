import 'dart:async';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/dock_style.dart';
import 'package:agent_dock_mobile/features/console/effort_look.dart';
import 'package:agent_dock_mobile/features/console/effort_slider.dart';
import 'package:agent_dock_mobile/live_agent_controls.dart';
import 'package:agent_dock_mobile/main.dart';

import 'console_chat_test.dart' show fonts;
import 'real_font.dart';
import 'widget_test.dart' show FakeDock;

/// flutter test test/model_controls_test.dart --dart-define=CAPTURE_EFFORT=true
/// also writes pictures to verification/effort/.
const capture = bool.fromEnvironment('CAPTURE_EFFORT');
const levels = ['low', 'medium', 'high', 'xhigh', 'max'];

final model = find.byKey(const ValueKey('composer-model'));
final effort = find.byKey(const ValueKey('composer-effort'));
final card = find.byKey(const ValueKey('effort-card'));
final box = find.byKey(const ValueKey('reply-box'));
final slider = find.byType(EffortSlider);

/// A PC that changes the effort in the open chat.
class EffortDock extends FakeDock {
  EffortDock({String provider = 'claude', String id = 'claude-opus-5-6'}) {
    state['capabilities'] = ['console.chat.v2'];
    state['sessions'] = [<String, dynamic>{
      ...session, 'name': 'Recipe app', 'provider': provider, 'consoleKey': 'key', 'launchId': 'l1', 'accountId': 'a1',
      'alive': true, 'chat': true, 'purpose': 'agent', 'switchMethod': 'resume', 'model': id, 'settingsAt': 5,
      'effort': 'medium', 'efforts': levels, 'state': 'open',
    }];
  }
  Map<String, dynamic> get session => Map<String, dynamic>.from((state['sessions'] as List).first as Map);

  /// Waits for the test before the PC answers.
  Completer<void>? hold;
  Object? answer = {'effort': ''};
  String? refuse;

  void report(Map<String, dynamic> fields) {
    state = {...state, 'sessions': [{...session, ...fields}]};
    notifyListeners();
  }

  List<String> get wanted => [
    for (final (at, call) in calls.indexed) if (call == 'console.effort') '${payloads[at]['effort']}',
  ];

  @override
  Future<dynamic> request(String method, [Map<String, dynamic> payload = const {}]) async {
    if (method == 'console.chat') {
      return {
        'available': true, 'epoch': 'e', 'cursor': 1, 'reset': true,
        'items': [
          {'id': 'u', 'n': 1, 'kind': 'user', 'text': 'Can people save a recipe as a favourite? The star should still be filled after a restart.', 'at': 1},
          {'id': 'a', 'n': 2, 'kind': 'assistant', 'text': 'Yes. A star on each recipe saves it, and a page of its own lists all of them.\n\nI am adding a file that keeps the saved ones on this phone, then the star, then the page.', 'at': 2},
        ],
      };
    }
    final value = await super.request(method, payload);
    if (method == 'console.models') {
      return {
        'settingsSupported': true,
        'models': [
          {'id': 'opus', 'name': 'Opus 5.6', 'resolvedModel': 'claude-opus-5-6', 'efforts': levels},
          {'id': 'sonnet', 'name': 'Sonnet 5.6', 'resolvedModel': 'claude-sonnet-5-6', 'efforts': levels},
        ],
      };
    }
    if (method == 'console.settings') return {'launchId': 'l2', 'requestedSettings': {'model': payload['model']}};
    if (method != 'console.effort') return value;
    await hold?.future;
    if (refuse != null) throw StateError(refuse!);
    return answer;
  }
}

Future<EffortDock> open(WidgetTester tester, {EffortDock? dock, Size size = const Size(393, 852), double text = 1, double keyboard = 0}) async {
  tester.view
    ..physicalSize = size
    ..devicePixelRatio = 1
    ..viewInsets = FakeViewPadding(bottom: keyboard);
  tester.platformDispatcher.textScaleFactorTestValue = text;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  if (capture) await fonts(tester);
  final c = dock ?? EffortDock();
  addTearDown(c.dispose);
  await tester.pumpWidget(RepaintBoundary(key: boundary, child: DockApp(client: c)));
  await tester.pump(const Duration(milliseconds: 600));
  await tester.pump(const Duration(milliseconds: 600));
  return c;
}

final boundary = GlobalKey();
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
    final image = await (boundary.currentContext!.findRenderObject()! as RenderRepaintBoundary).toImage(pixelRatio: 2);
    final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
    File('../verification/effort/$name.png')
      ..parent.createSync(recursive: true)
      ..writeAsBytesSync(bytes!.buffer.asUint8List());
  });
  debugDisableShadows = true;
}

/// The middle of a step on the line.
Offset step(WidgetTester tester, int at, [int of = 5]) {
  final line = tester.getRect(slider);
  return Offset(line.left + 17 + (line.width - 34) * at / (of - 1), line.top + 17);
}

String word(WidgetTester tester) => tester.widget<EffortWord>(find.descendant(of: effort, matching: find.byType(EffortWord))).level;
Future<void> settle(WidgetTester tester, [int ms = 400]) async {
  await tester.pump();
  await tester.pump(Duration(milliseconds: ms));
  await tester.pump();
}

void main() {
  setUpAll(loadRealFont);

  testWidgets('the effort opens a line above the message box and changes when the finger leaves it', (tester) async {
    final c = await open(tester);
    c.hold = Completer<void>();
    for (final side in [model, effort]) {
      expect(tester.getSize(side).width, greaterThanOrEqualTo(44));
      expect(tester.getSize(side).height, greaterThanOrEqualTo(44));
    }
    expect(tester.getRect(model).right, lessThanOrEqualTo(tester.getRect(effort).left));
    await tester.tap(effort);
    await settle(tester);
    expect(tester.getRect(card).bottom, lessThan(tester.getRect(box).top));
    expect(tester.getRect(card).width, tester.getRect(box).width);
    expect(find.descendant(of: card, matching: find.text('Default')), findsNothing, reason: 'the agent never gets the choice back here');
    final finger = await tester.startGesture(step(tester, 1));
    for (final at in [2, 3, 4]) {
      await finger.moveTo(step(tester, at));
      await tester.pump();
    }
    expect(word(tester), 'max', reason: 'the button follows the finger');
    expect(c.wanted, isEmpty);
    await finger.up();
    await settle(tester);
    expect(c.wanted, ['max']);
    expect(c.payloads[c.calls.indexOf('console.effort')], {'id': 'one', 'launchId': 'l1', 'accountId': 'a1', 'consoleKey': 'key', 'effort': 'max'});
    expect(word(tester), 'max', reason: 'also before the PC shows it');
    c.hold!.complete();
    await settle(tester);
    expect(card, findsOneWidget);
    c.report({'effort': 'max', 'settingsAt': 9});
    await settle(tester, 700);
    await settle(tester);
    expect(card, findsNothing, reason: 'done, so the chat is free again');
    // From now on the PC decides again.
    c.report({'effort': 'low', 'settingsAt': 10});
    await settle(tester);
    expect(word(tester), 'low');
    expect(c.calls, isNot(contains('console.settings')));
  });

  testWidgets('the last level counts when the finger goes on while the PC is at it', (tester) async {
    final c = await open(tester);
    c.hold = Completer<void>();
    await tester.tap(effort);
    await settle(tester);
    await tester.tapAt(step(tester, 2));
    await settle(tester, 50);
    await tester.tapAt(step(tester, 3));
    await tester.tapAt(step(tester, 0));
    await settle(tester, 50);
    expect(c.wanted, ['high']);
    c.hold!.complete();
    await settle(tester, 50);
    expect(c.wanted, ['high', 'low']);
    expect(word(tester), 'low');
    await settle(tester, 900);
  });

  testWidgets('an error stays in the card and the line goes back', (tester) async {
    final c = await open(tester);
    c.refuse = 'Claude Code takes Max only as a command. Send or clear the text in the message box of its terminal first.';
    await tester.tap(effort);
    await settle(tester);
    await tester.tapAt(step(tester, 4));
    await settle(tester, 900);
    expect(find.descendant(of: card, matching: find.textContaining('Claude Code takes Max only')), findsOneWidget);
    expect(word(tester), 'medium');
    await picture(tester, 'error');
    c.refuse = null;
    await tester.tapAt(step(tester, 3));
    await settle(tester);
    expect(find.textContaining('Claude Code takes Max only'), findsNothing);
    await settle(tester, 900);
    expect(card, findsNothing);
  });

  testWidgets('a question of the agent closes the card and keeps the old level', (tester) async {
    final c = await open(tester);
    c.answer = {'asks': true};
    await tester.tap(effort);
    await settle(tester);
    await tester.tapAt(step(tester, 0));
    await settle(tester);
    await settle(tester);
    expect(card, findsNothing);
    expect(word(tester), 'medium');
  });

  testWidgets('a tap elsewhere, Back, writing, another start and the model close the card', (tester) async {
    final c = await open(tester);
    Future<void> again() async {
      await tester.tap(effort);
      await settle(tester);
      expect(card, findsOneWidget);
    }

    Future<void> gone() async {
      await settle(tester);
      await settle(tester);
      expect(card, findsNothing);
    }

    await again();
    await tester.tapAt(const Offset(200, 300));
    await gone();
    await again();
    await tester.tap(effort);
    await gone();
    await again();
    await tester.binding.handlePopRoute();
    await gone();
    expect(effort, findsOneWidget, reason: 'Back only closed the card');
    await again();
    await tester.enterText(find.byType(TextField).last, 'And a page for them');
    await gone();
    await again();
    c.report({'launchId': 'l2'});
    await gone();
    await again();
    await tester.tap(model);
    await gone();
    await settle(tester);
    expect(find.byType(LiveAgentControls), findsOneWidget);
    expect(c.wanted, isEmpty);
  });

  testWidgets('with the keyboard: Enter opens, arrows change, Escape closes, and the focus comes back', (tester) async {
    final c = await open(tester);
    String? focus() => FocusManager.instance.primaryFocus?.debugLabel;
    Future<void> key(LogicalKeyboardKey key) async {
      await tester.sendKeyEvent(key);
      await settle(tester, 60);
    }

    for (var i = 0; i < 20 && focus() != 'Effort'; i++) {
      await key(LogicalKeyboardKey.tab);
    }
    expect(focus(), 'Effort');
    await key(LogicalKeyboardKey.enter);
    await settle(tester);
    expect(focus(), 'effort');
    await key(LogicalKeyboardKey.arrowRight);
    await key(LogicalKeyboardKey.arrowRight);
    expect(c.wanted, isEmpty, reason: 'more keys can follow');
    await settle(tester, 500);
    expect(c.wanted, ['xhigh']);
    await settle(tester, 1500);
    expect(card, findsOneWidget, reason: 'the person closes it');
    await key(LogicalKeyboardKey.escape);
    await settle(tester);
    expect(card, findsNothing);
    expect(focus(), 'Effort');
    await key(LogicalKeyboardKey.space);
    await settle(tester);
    expect(card, findsOneWidget);
  });

  testWidgets('a message being written keeps its text and its keyboard', (tester) async {
    await open(tester, size: const Size(393, 852), keyboard: 300);
    final field = find.byType(TextField).last;
    await tester.enterText(field, 'And a page for them');
    await settle(tester);
    final focus = tester.widget<TextField>(field).focusNode!;
    expect(focus.hasFocus, isTrue);
    await tester.tap(effort);
    await settle(tester);
    expect(tester.getRect(card).bottom, lessThan(tester.getRect(box).top));
    await tester.tapAt(step(tester, 3));
    await settle(tester);
    expect(focus.hasFocus, isTrue);
    await picture(tester, 'writing');
    await settle(tester, 900);
    expect(tester.widget<TextField>(field).controller!.text, 'And a page for them');
  });

  testWidgets('while the agent works the card says when the change counts', (tester) async {
    final c = EffortDock()..report({'state': 'active'});
    await open(tester, dock: c);
    await tester.tap(effort);
    await settle(tester);
    expect(find.text('Counts from your next message.'), findsOneWidget);
    await tester.tapAt(step(tester, 2));
    await settle(tester);
    expect(c.wanted, ['high']);
    await settle(tester, 900);
  });

  testWidgets('a chat without a chosen level shows it, and one button stays where a change starts the chat again', (tester) async {
    final c = EffortDock()..report({'effort': null});
    await open(tester, dock: c);
    expect(find.descendant(of: effort, matching: find.text('Default')), findsOneWidget);
    await tester.tap(effort);
    await settle(tester);
    expect(find.descendant(of: card, matching: find.text('Default')), findsOneWidget);
    await tester.tapAt(step(tester, 3, 6));
    await settle(tester);
    expect(c.wanted, ['high']);
    await settle(tester, 900);
    c.report({'efforts': <String>[], 'effort': 'high'});
    await settle(tester);
    expect(effort, findsNothing);
    expect(model, findsOneWidget);
  });

  testWidgets('the model sheet changes only the effort at once, also while the agent works', (tester) async {
    final c = EffortDock()..report({'state': 'active', 'switchBlock': 'Wait until the current reply is finished.', 'limitReached': false});
    await open(tester, dock: c);
    await tester.tap(model);
    await settle(tester);
    await settle(tester);
    expect(find.text('Another effort counts from your next message.'), findsOneWidget);
    expect(find.textContaining('With another model the chat reads its earlier messages again'), findsOneWidget);
    await tester.tap(find.descendant(of: slider, matching: find.text('Max')));
    await settle(tester);
    await picture(tester, 'sheet-working');
    await tester.tap(find.widgetWithText(FilledButton, 'Use Max'));
    await settle(tester);
    await settle(tester);
    expect(find.byType(LiveAgentControls), findsNothing);
    expect(c.wanted, ['max']);
    expect(c.calls, isNot(contains('console.settings')));
    // Another model starts the chat again, so it waits.
    await tester.tap(model);
    await settle(tester);
    await settle(tester);
    await tester.tap(find.text('5.6').last);
    await settle(tester);
    expect(find.text('Wait until the current reply is finished.'), findsOneWidget);
    expect(tester.widget<FilledButton>(find.byType(FilledButton)).onPressed, isNull);
  });

  for (final (name, size, text, level, keyboard) in [
    ('phone', const Size(412, 892), 1.0, 'high', 0.0),
    ('phone-max', const Size(412, 892), 1.0, 'max', 0.0),
    ('phone-xhigh', const Size(393, 852), 1.0, 'xhigh', 0.0),
    ('small', const Size(360, 640), 1.0, 'medium', 0.0),
    ('smallest', const Size(320, 640), 1.0, 'xhigh', 0.0),
    ('large-text', const Size(360, 760), 1.6, 'xhigh', 0.0),
    ('largest-text', const Size(393, 852), 2.0, 'max', 0.0),
    ('tablet', const Size(1000, 700), 1.0, 'low', 0.0),
  ]) {
    testWidgets('nothing is cut or covered: $name', (tester) async {
      final c = EffortDock()..report({'effort': level, 'state': name == 'phone-max' ? 'active' : 'open'});
      await open(tester, dock: c, size: size, text: text, keyboard: keyboard);
      expect(tester.getRect(effort).right, lessThanOrEqualTo(tester.getRect(find.byKey(const ValueKey('composer-terminal-keyboard'))).left));
      await picture(tester, '$name-closed');
      await tester.tap(effort);
      await settle(tester);
      final place = tester.getRect(card), screen = Offset.zero & size;
      expect(screen.contains(place.topLeft) && screen.contains(place.bottomRight), isTrue, reason: '$place');
      expect(place.bottom, lessThan(tester.getRect(box).top));
      for (final label in find.descendant(of: slider, matching: find.byType(Text)).evaluate()) {
        final part = tester.getRect(find.byWidget(label.widget));
        expect(place.inflate(.5).contains(part.topLeft) && place.inflate(.5).contains(part.bottomRight), isTrue, reason: '$part in $place');
      }
      await picture(tester, name);
    });
  }

  testWidgets('OpenCode has only the effort, and can leave it to the model again', (tester) async {
    final c = EffortDock(provider: 'opencode', id: 'opencode-go/gpt-6-luna')
      ..report({'switchMethod': 'none', 'modelName': 'GPT-6 Luna', 'efforts': ['default', 'low', 'medium', 'high'], 'effort': null});
    await open(tester, dock: c);
    expect(model, findsNothing, reason: 'the PC cannot change its model');
    expect(find.descendant(of: effort, matching: find.text('Default')), findsOneWidget);
    await picture(tester, 'opencode-closed');
    await tester.tap(effort);
    await settle(tester);
    await tester.tapAt(step(tester, 3, 4));
    await settle(tester);
    expect(c.wanted, ['high']);
    expect(word(tester), 'high');
    c.report({'effort': 'high', 'settingsAt': 9});
    await settle(tester, 900);
    await settle(tester);
    expect(card, findsNothing);
    await tester.tap(effort);
    await settle(tester);
    await picture(tester, 'opencode');
    await tester.tapAt(step(tester, 0, 4));
    await settle(tester);
    expect(c.wanted, ['high', 'default']);
    expect(find.descendant(of: effort, matching: find.text('Default')), findsOneWidget);
    c.report({'effort': null, 'settingsAt': 10});
    await settle(tester, 900);
    await settle(tester);
    expect(card, findsNothing);
    // The local model has no levels, so nothing stands there.
    c.report({'efforts': <String>[]});
    await settle(tester);
    expect(effort, findsNothing);
  });

  testWidgets('Codex has the same line', (tester) async {
    await open(tester, dock: EffortDock(provider: 'codex', id: 'gpt-6.1-sol')..report({'effort': 'high'}), size: const Size(412, 892));
    expect(find.descendant(of: model, matching: find.text('6.1 Sol')), findsOneWidget);
    await tester.tap(effort);
    await settle(tester);
    await picture(tester, 'codex');
    expect(DockRadius.control, 14);
  });
}
