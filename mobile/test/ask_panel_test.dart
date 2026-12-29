import 'dart:async';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/agent_dialog_choice.dart';
import 'package:agent_dock_mobile/main.dart';

import 'widget_test.dart' show FakeDock;

const capture = bool.fromEnvironment('CAPTURE_ASK');
const colours = {'question': 'Red or blue?', 'header': 'Colour', 'multiple': false, 'typed': true, 'options': [{'label': 'Red', 'description': 'Like bricks'}, {'label': 'Blue', 'description': ''}]};
const rooms = {'question': 'Which rooms?', 'header': 'Rooms', 'multiple': true, 'typed': false, 'options': [{'label': 'Kitchen', 'description': ''}, {'label': 'Hall', 'description': ''}]};
const wish = {'id': 'per_1', 'title': 'Run this command?', 'text': 'npm test -- --quick', 'always': 'npm test *'};

/// A console of OpenCode that asks, on the phone.
class AskDock extends FakeDock {
  AskDock({List<Object>? asks, Map<String, Object>? wants}) {
    questions = asks;
    asked = wants;
    state['sessions'] = [<String, dynamic>{...sessions.first, 'provider': 'opencode', 'alive': true, 'state': 'attention', 'ask': 'que_1', 'launchId': 'first'}];
  }
  void become(Map<String, dynamic> changes) {
    state['sessions'] = [{...sessions.first, ...changes}];
    notifyListeners();
  }

  List<Map<String, dynamic>> get answers => [for (final (i, call) in calls.indexed) if (call == 'console.answer') payloads[i]];
}

final boundary = GlobalKey();
Future<void> picture(WidgetTester tester, String name) async {
  if (!capture) return;
  await tester.runAsync(() async {
    final image = await (boundary.currentContext!.findRenderObject()! as RenderRepaintBoundary).toImage(pixelRatio: 2);
    final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
    File('../verification/ask/$name.png')
      ..parent.createSync(recursive: true)
      ..writeAsBytesSync(bytes!.buffer.asUint8List());
  });
}

Finder choice(String label) => find.byWidgetPredicate((x) => x is AgentDialogChoice && x.option.label == label);
Future<void> submit(WidgetTester tester) async {
  await tester.ensureVisible(choice('Submit'));
  await tester.pumpAndSettle();
  await tester.tap(choice('Submit'));
  await tester.pumpAndSettle();
}

Future<AskDock> open(WidgetTester tester, AskDock c) async {
  addTearDown(c.dispose);
  await tester.pumpWidget(RepaintBoundary(key: boundary, child: DockApp(client: c)));
  await tester.pumpAndSettle();
  return c;
}

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));
  setUpAll(() async {
    if (!capture) return;
    for (final (family, file) in [('Roboto', 'roboto-regular.ttf'), ('MaterialIcons', 'materialicons-regular.otf')]) {
      final bytes = File('../.build/mobile-tools/flutter/bin/cache/artifacts/material_fonts/$file').readAsBytesSync();
      await (FontLoader(family)..addFont(Future.value(ByteData.sublistView(bytes)))).load();
    }
  });

  testWidgets('questions are answered one after the other with a tap', (tester) async {
    final c = await open(tester, AskDock(asks: [colours, rooms]));
    expect(find.text('Red or blue?'), findsOneWidget);
    expect(find.text('Like bricks'), findsOneWidget);
    await tester.tap(choice('Red'));
    await tester.pumpAndSettle();
    expect(find.text('Which rooms?'), findsOneWidget);
    expect(choice('Type something else'), findsNothing, reason: 'this question takes only its own answers');
    await tester.tap(choice('Hall'));
    await tester.tap(choice('Kitchen'));
    await tester.pumpAndSettle();
    await tester.tap(choice('Hall'));
    await tester.pumpAndSettle();
    expect(c.answers, isEmpty, reason: 'nothing leaves the phone before the last answer');
    await tester.tap(find.text('Previous question'));
    await tester.pumpAndSettle();
    await tester.tap(choice('Blue'));
    await tester.pumpAndSettle();
    await submit(tester);
    expect(c.answers.single, {'id': 'one', 'launchId': 'first', 'request': 'que_1', 'answers': [['Blue'], ['Kitchen']]});
    expect(find.byType(AgentDialogChoice), findsNothing);
    expect(c.inputs, isEmpty, reason: 'nothing is typed into the console');

    // The next question of the agent.
    c.questions = [rooms];
    c.become({'ask': 'que_2'});
    await tester.pumpAndSettle();
    await submit(tester);
    expect(c.answers.last, {'id': 'one', 'launchId': 'first', 'request': 'que_2', 'answers': [<String>[]]});
  });

  testWidgets('the message box takes an answer in own words, and keeps it when it fails', (tester) async {
    final c = await open(tester, AskDock(asks: [colours]));
    expect(find.text('Your own answer'), findsOneWidget);
    await tester.tap(choice('Type something else'));
    await tester.pumpAndSettle();
    final box = find.byType(TextField).last;
    expect(tester.widget<TextField>(box).focusNode!.hasFocus, isTrue);
    c.onRequest = (method, _) async { if (method == 'console.answer') throw StateError('OpenCode did not take the answer.'); };
    await tester.enterText(box, 'rather green');
    await tester.pump();
    await tester.tap(find.byTooltip('Send to console'));
    await tester.pumpAndSettle();
    expect(find.textContaining('OpenCode did not take the answer.'), findsOneWidget);
    expect(find.text('rather green'), findsOneWidget);
    c.onRequest = null;
    await tester.tap(find.byTooltip('Send to console'));
    await tester.pumpAndSettle();
    expect(c.answers.last['answers'], [['rather green']]);
    expect(find.text('rather green'), findsNothing);
    expect(find.text('Message'), findsOneWidget);
    expect(c.inputs, isEmpty);
  });

  testWidgets('a wish to use a tool needs a tap, a message never counts as a yes', (tester) async {
    final c = await open(tester, AskDock(wants: wish));
    expect(find.text('npm test -- --quick', findRichText: true), findsOneWidget);
    expect(find.text('Until this console closes: npm test *'), findsOneWidget);
    await tester.enterText(find.byType(TextField).last, 'go on');
    await tester.pump();
    await tester.tap(find.byTooltip('Send to console'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Answer or cancel the open question first'), findsOneWidget);
    expect(c.inputs, isEmpty);
    expect(c.answers, isEmpty);
    final slow = Completer<void>();
    c.onRequest = (method, _) async { if (method == 'console.answer') await slow.future; };
    await tester.tap(choice('Allow once'));
    await tester.pump();
    await tester.tap(find.text('Reject'), warnIfMissed: false);
    await tester.pump();
    slow.complete();
    await tester.pumpAndSettle();
    expect(c.answers.single, {'id': 'one', 'launchId': 'first', 'request': 'que_1', 'reply': 'once'}, reason: 'one tap counts, the second does nothing');
    expect(find.byType(AgentDialogChoice), findsNothing);
  });

  testWidgets('a lost connection keeps the answers, and a second answer waits its turn', (tester) async {
    final c = await open(tester, AskDock(asks: [colours, {...rooms, 'typed': true}]));
    await tester.tap(choice('Red'));
    await tester.pumpAndSettle();
    await tester.tap(choice('Kitchen'));
    await tester.pumpAndSettle();
    for (final connected in [false, true]) {
      c.connected = connected;
      c.become({});
      await tester.pumpAndSettle();
      expect(choice('Kitchen'), connected ? findsOneWidget : findsNothing);
    }
    expect(tester.widget<AgentDialogChoice>(choice('Kitchen')).option.checked, isTrue);
    expect(c.calls.where((call) => call == 'console.question'), hasLength(1));
    await tester.tap(find.text('Previous question'));
    await tester.pumpAndSettle();
    expect(tester.widget<AgentDialogChoice>(choice('Red')).selected, isTrue);
    expect(tester.widget<AgentDialogChoice>(choice('Blue')).selected, isFalse);
    await tester.tap(choice('Blue'));
    await tester.pumpAndSettle();

    final slow = Completer<void>();
    c.onRequest = (method, _) async { if (method == 'console.answer') await slow.future; };
    await tester.ensureVisible(choice('Submit'));
    await tester.pumpAndSettle();
    await tester.tap(choice('Submit'));
    await tester.pump();
    await tester.enterText(find.byType(TextField).last, 'and the garden');
    await tester.pump();
    await tester.tap(find.byTooltip('Send to console'));
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.textContaining('Your last answer is still being sent.'), findsOneWidget);
    expect(find.text('and the garden'), findsOneWidget);
    slow.complete();
    await tester.pumpAndSettle();
    expect(c.answers.single['answers'], [['Blue'], ['Kitchen']]);
  });

  testWidgets('what always allows is said in full, and is left out when there is nothing to allow', (tester) async {
    final c = await open(tester, AskDock(wants: {...wish, 'title': 'Use webfetch?', 'always': '*'}));
    expect(find.text('Every time until this console closes'), findsOneWidget);
    c.asked = {...wish, 'always': ''};
    c.become({'ask': 'per_2'});
    await tester.pumpAndSettle();
    expect(choice('Allow always'), findsNothing);
    await tester.tap(find.text('Reject'));
    await tester.pumpAndSettle();
    expect(c.answers.single, {'id': 'one', 'launchId': 'first', 'request': 'per_2', 'reply': 'reject'});
  });

  testWidgets('a refused answer and a question that did not load say so', (tester) async {
    final c = AskDock(asks: [colours])..onRequest = (method, _) async { if (method == 'console.question') throw StateError('Connection lost.'); };
    await open(tester, c);
    expect(find.text('The question could not be loaded.'), findsOneWidget);
    c.onRequest = (method, _) async { if (method == 'console.answer') throw StateError('This question is already answered.'); };
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    await tester.tap(choice('Blue'));
    await tester.pumpAndSettle();
    expect(find.text('This question is already answered.'), findsOneWidget);
    c.become({'ask': null, 'state': 'active'});
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.byType(AgentDialogChoice), findsNothing);
    expect(find.text('Message'), findsOneWidget);
  });

  testWidgets('with a keyboard the first choice of the next question has the focus', (tester) async {
    final c = await open(tester, AskDock(asks: [colours, rooms]));
    bool on(String label) => primaryFocus!.context!.findAncestorWidgetOfExactType<AgentDialogChoice>()?.option.label == label;
    for (var i = 0; i < 40 && !on('Red'); i++) {
      await tester.sendKeyEvent(LogicalKeyboardKey.tab);
      await tester.pump();
    }
    expect(on('Red'), isTrue);
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.pumpAndSettle();
    expect(find.text('Which rooms?'), findsOneWidget);
    expect(on('Kitchen'), isTrue);
    // The person answers at the PC instead.
    c.become({'ask': null, 'state': 'active'});
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(tester.widget<TextField>(find.byType(TextField).last).focusNode!.hasFocus, isTrue);
  });

  for (final (name, size, scale) in [('phone', const Size(384, 832), 1.0), ('small', const Size(320, 568), 1.0), ('large text', const Size(360, 740), 1.6), ('on its side', const Size(740, 360), 1.0)]) {
    testWidgets('it fits: $name', (tester) async {
      tester.view..physicalSize = size..devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      final c = await open(tester, AskDock(asks: [colours, rooms]));
      expect(tester.takeException(), isNull);
      await picture(tester, '$name-first');
      await tester.ensureVisible(choice('Blue'));
      await tester.tap(choice('Blue'));
      await tester.pumpAndSettle();
      await tester.ensureVisible(choice('Hall'));
      await tester.tap(choice('Hall'));
      await tester.pumpAndSettle();
      await picture(tester, '$name-second');
      await submit(tester);
      expect(c.answers.single['answers'], [['Blue'], ['Hall']]);
      c.questions = null;
      c.asked = {...wish, 'title': 'Change this file?', 'text': 'lib/a file with a rather long name.dart\n\n${List.generate(12, (i) => '-old line $i\n+new line $i').join('\n')}'};
      c.become({'ask': 'per_9'});
      await tester.pumpAndSettle();
      await picture(tester, '$name-wish');
      await tester.ensureVisible(find.text('Reject'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Reject'));
      await tester.pumpAndSettle();
      expect(c.answers.last['reply'], 'reject');
      expect(tester.takeException(), isNull);
    });
  }
}
