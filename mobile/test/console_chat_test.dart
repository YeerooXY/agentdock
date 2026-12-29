import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/dock_client.dart';
import 'package:agent_dock_mobile/dock_style.dart';
import 'package:agent_dock_mobile/main.dart';
import 'package:agent_dock_mobile/features/console/chat_answering.dart';
import 'package:agent_dock_mobile/features/console/console_chat_items.dart';

import 'widget_test.dart' show FakeDock;

/// flutter test test/console_chat_test.dart --dart-define=CAPTURE_CHAT=true
/// writes screenshots to verification/chat/.
const capture = bool.fromEnvironment('CAPTURE_CHAT');

class ChatDock extends FakeDock {
  ChatDock() {
    state['capabilities'] = ['console.chat.v2'];
    (state['sessions'] as List).first['chat'] = true;
  }

  final pages = <Map<String, dynamic>>[];
  bool waiting = false;

  @override
  Future<dynamic> request(
    String method, [
    Map<String, dynamic> payload = const {},
  ]) async {
    if (method != 'console.chat') return super.request(method, payload);
    calls.add(method);
    payloads.add(Map.of(payload));
    if (waiting) return {'available': false, 'reason': 'waiting'};
    return pages.isEmpty ? {'available': true, 'epoch': 'e', 'cursor': 0, 'items': []} : pages.removeAt(0);
  }
}

Map<String, dynamic> first() => {
  'available': true,
  'epoch': 'e1',
  'cursor': 5,
  'reset': true,
  'items': [
    {'id': 'a', 'n': 1, 'kind': 'user', 'text': 'Why does the reader take so much space on my phone?', 'images': 1},
    {'id': 'b', 'n': 2, 'kind': 'assistant', 'text': 'Checking `terminal_reading.dart`. The page buttons sit **above** the text.'},
    {'id': 'c', 'n': 3, 'kind': 'tool', 'name': 'Read', 'summary': 'mobile/lib/terminal_reading.dart', 'detail': '', 'output': 'class TerminalReadingView', 'status': 'done'},
    {'id': 'd', 'n': 4, 'kind': 'tool', 'name': 'Edit', 'summary': 'mobile/lib/terminal_reading.dart', 'detail': '- Wrap(children: [Earlier, Later])\n+ LatestOutputButton()', 'status': 'running'},
    {'id': 'e', 'n': 5, 'kind': 'tool', 'name': 'Bash', 'summary': 'flutter test', 'detail': 'flutter test', 'output': '1 test failed', 'status': 'error'},
  ],
};

Future<void> fonts(WidgetTester tester) => tester.runAsync(() async {
  for (final font in [
    ('Roboto', 'roboto-regular.ttf'),
    ('monospace', 'roboto-regular.ttf'),
    ('MaterialIcons', 'materialicons-regular.otf'),
  ]) {
    const folder = '.build/mobile-tools/flutter/bin/cache/artifacts/material_fonts';
    final here = File('../$folder/${font.$2}');
    final bytes = (here.existsSync() ? here : File('../../../$folder/${font.$2}')).readAsBytesSync();
    await (FontLoader(font.$1)..addFont(Future.value(ByteData.sublistView(bytes)))).load();
  }
});

/// The row of a tool call says its name and what it does in one text.
Finder row(String text) => find.descendant(of: find.byKey(const ValueKey('console-chat-list')), matching: find.text(text));

Map<String, dynamic> step(int n, {String status = 'done', String? preview}) =>
    {'id': 's$n', 'n': n, 'kind': 'tool', 'name': 'Bash', 'summary': 'Step $n', 'detail': 'run $n', 'output': '', 'status': status, 'preview': ?preview};
Map<String, dynamic> said(int n, String text) => {'id': 'm$n', 'n': n, 'kind': 'assistant', 'text': text};
Map<String, dynamic> page(List<Map<String, dynamic>> items, {bool reset = true, int cursor = 5}) =>
    {'available': true, 'epoch': 'e1', 'cursor': cursor, 'reset': reset, 'items': items};

Future<void> send(WidgetTester tester, String text) async {
  await tester.enterText(find.byType(TextField).last, text);
  await tester.pump();
  await tester.tap(find.byTooltip('Send to console'));
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 200));
  await tester.pump(const Duration(milliseconds: 200));
}

void become(ChatDock c, String now) {
  final sessions = c.state['sessions'] as List;
  c.state['sessions'] = [{...sessions.first as Map<String, dynamic>, 'state': now}, ...sessions.skip(1)];
  c.notifyListeners();
}

final answering = find.bySemanticsLabel('Codex is answering');

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets('a sent message is in the chat at once, until the conversation has it', (tester) async {
    final semantics = tester.ensureSemantics();
    final c = ChatDock()..pages.add(page([said(1, 'Hello')]));
    addTearDown(c.dispose);
    (c.state['sessions'] as List).add({'id': 'two', 'name': 'Baker', 'provider': 'Codex', 'slot': 2, 'state': 'ready', 'chat': true});
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    await send(tester, 'Make it blue.\nAnd   round.');
    final sent = row('Make it blue.\nAnd   round.'), waits = find.bySemanticsLabel(RegExp('Not read yet'));
    expect(sent, findsOneWidget);
    expect(waits, findsOneWidget);
    // Android leaves out what shares its place with a text to select.
    expect(tester.getSemantics(waits).getSemanticsData().value, isEmpty);
    expect(find.text('Sent'), findsNothing, reason: 'the chat says it already');
    await send(tester, 'Thanks');
    expect(waits, findsNWidgets(2));

    // It is still there after a look at another console.
    await c.select('two');
    await tester.pumpAndSettle();
    expect(sent, findsNothing);
    c.pages.add(page([said(1, 'Hello')]));
    await c.select('one');
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect(waits, findsNWidgets(2));

    // The conversation can have several messages in one.
    c.pages.add(page([{'id': 'u2', 'n': 2, 'kind': 'user', 'text': 'Make it blue. And round.\n\nThanks'}, said(3, 'It is blue now.')], reset: false, cursor: 7));
    c.terminalSignal('one').fire();
    await tester.pump(const Duration(milliseconds: 800));
    await tester.pumpAndSettle();
    expect(waits, findsNothing);
    expect(row('Make it blue. And round.\n\nThanks'), findsOneWidget);

    // A message that did not go out stays in the message box.
    c.onInput = (_) async => throw StateError('offline');
    await send(tester, 'And green');
    await tester.pumpAndSettle();
    expect(waits, findsNothing);
    expect(tester.widget<TextField>(find.byType(TextField).last).controller!.text, 'And green');
    await tester.pump(const Duration(seconds: 6));
    semantics.dispose();
  });

  testWidgets('the first message of a console stands where the chat begins', (tester) async {
    final c = ChatDock()..waiting = true;
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    expect(find.text('No messages yet.'), findsOneWidget);
    await send(tester, 'Bake a page');
    become(c, 'active');
    await tester.pump();
    expect(find.text('No messages yet.'), findsNothing);
    expect(row('Bake a page'), findsOneWidget);
    expect(answering, findsOneWidget);
    await tester.pump(const Duration(seconds: 3));
  });

  testWidgets('a command that the chat cannot answer leads to the terminal', (tester) async {
    final c = ChatDock()..pages.add(page([said(1, 'Hello')]));
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    final hint = find.text('The answer is in the terminal.');
    await send(tester, '/compact now');
    become(c, 'active');
    await tester.pump(const Duration(seconds: 4));
    expect(row('/compact now'), findsOneWidget);
    expect(hint, findsNothing, reason: 'the program still works on it');
    c.pages.add(page([{'id': 'u2', 'n': 2, 'kind': 'user', 'text': '/compact'}, said(3, 'Compacted')], reset: false, cursor: 7));
    become(c, 'ready');
    await tester.pump();
    await tester.pump(const Duration(seconds: 4));
    expect(row('/compact now'), findsNothing);
    expect(hint, findsNothing);

    await send(tester, '/status');
    expect(hint, findsNothing, reason: 'the answer may still come');
    await tester.pump(const Duration(seconds: 4));
    expect(hint.hitTestable(), findsOneWidget);
    await tester.tap(find.text('Show terminal'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('terminal-reading-scroll')), findsOneWidget);
    expect(find.text('Sent'), findsOneWidget);
    await tester.tap(find.byTooltip('More options'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Show chat').hitTestable());
    await tester.pump(const Duration(seconds: 4));
    await tester.pumpAndSettle();
    expect(row('/status'), findsNothing, reason: 'its answer was looked at');
    expect(hint, findsNothing);
  });

  testWidgets('a step that waits for the person is neither running nor stopped', (tester) async {
    final semantics = tester.ensureSemantics();
    final c = ChatDock()..pages.add(page([step(1, status: 'running')]));
    (c.state['sessions'] as List).first['state'] = 'attention';
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    expect(find.bySemanticsLabel('Bash, Step 1, waiting'), findsOneWidget);
    for (final (now, said) in [('open', 'waiting'), ('active', 'running'), ('ended', 'stopped')]) {
      become(c, now);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.bySemanticsLabel('Bash, Step 1, $said'), findsOneWidget);
    }
    await tester.pump(const Duration(seconds: 3));
    semantics.dispose();
  });

  testWidgets('a question that the phone cannot read leads to the terminal', (tester) async {
    final c = ChatDock()..pages.add(page([step(1, status: 'running')]));
    (c.state['sessions'] as List).first
      ..['state'] = 'attention'
      ..['provider'] = 'Claude';
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    final hint = find.text('The question is in the terminal.');
    expect(hint, findsNothing, reason: 'the screen may still come');
    await tester.pump(const Duration(seconds: 4));
    expect(hint.hitTestable(), findsOneWidget);

    c.screen!.terminal
      ..resize(46, 30)
      ..write('\x1b[2J\x1b[H${File('test/fixtures/claude-2.1.353/perm-bash-46x30--shown.ansi').readAsStringSync().replaceAll('\r', '').replaceAll('\n', '\r\n')}');
    c.terminalSignal('one').fire();
    await tester.pumpAndSettle();
    expect(find.text('Cancel dialog'), findsOneWidget);
    expect(hint, findsNothing, reason: 'the question can be answered here');
    await tester.pump(const Duration(seconds: 4));
    expect(hint, findsNothing);

    c.screen!.terminal.write('\x1b[2J\x1b[HSomething else');
    become(c, 'open');
    await tester.pump();
    await tester.pump(const Duration(seconds: 4));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Show terminal'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('terminal-reading-scroll')), findsOneWidget);
  });

  for (final (name, size, scale) in [
    ('phone', const Size(393, 852), 1.0),
    ('narrow-large-text', const Size(320, 700), 1.6),
  ]) {
    testWidgets('chat shows messages and expandable tool rows at $name', (tester) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      if (capture) await fonts(tester);
      final c = ChatDock()..pages.add(first());
      addTearDown(c.dispose);
      final boundary = GlobalKey();
      await tester.pumpWidget(RepaintBoundary(key: boundary, child: DockApp(client: c)));
      await tester.pumpAndSettle();
      Future<void> shot(String step) async {
        if (!capture) return;
        await tester.runAsync(() async {
          final image = await (boundary.currentContext!.findRenderObject()! as RenderRepaintBoundary).toImage();
          final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
          final file = File('../verification/chat/$name-$step.png');
          file.parent.createSync(recursive: true);
          file.writeAsBytesSync(bytes!.buffer.asUint8List());
          image.dispose();
        });
      }

      final list = find.byKey(const ValueKey('console-chat-list'));
      expect(row('Bash  flutter test').hitTestable(), findsOneWidget, reason: 'opens at the newest line');
      await tester.dragUntilVisible(find.text('1 image'), list, const Offset(0, 80));
      expect(find.text('Why does the reader take so much space on my phone?'), findsOneWidget);
      await shot('messages');
      await tester.dragUntilVisible(row('Edit  mobile/lib/terminal_reading.dart'), list, const Offset(0, -80));
      await tester.tap(row('Edit  mobile/lib/terminal_reading.dart'));
      await tester.pumpAndSettle();
      expect(find.textContaining('LatestOutputButton()', findRichText: true), findsOneWidget);
      expect(tester.getSemantics(find.bySemanticsLabel(RegExp('^Edit, '))).flagsCollection.isExpanded, isNotNull);
      await shot('tool-open');
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('a thought is a row that opens to its text', (tester) async {
    final c = ChatDock()..pages.add(page([
      {'id': 't1', 'n': 1, 'kind': 'tool', 'name': 'Thinking', 'summary': 'The runner never waits.', 'detail': 'The runner never waits.\n\n## Why\n- Waiting gives the other side **one more block**.\n+ It costs a turn.', 'output': '', 'status': 'done'},
      {'id': 't2', 'n': 2, 'kind': 'tool', 'name': 'Thinking', 'summary': '', 'detail': '', 'output': '', 'status': 'running'},
    ]));
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    expect(find.text('Why', findRichText: true), findsNothing);
    await tester.tap(row('Thinking  The runner never waits.'));
    await tester.pumpAndSettle();
    expect(find.text('Why', findRichText: true), findsOneWidget, reason: 'it reads like an answer');
    expect(find.text('The runner never waits.', findRichText: true), findsOneWidget, reason: 'its first line stands there once');
    expect(row('Thinking'), findsNWidgets(2));
    expect(find.descendant(of: find.byKey(const ValueKey('console-chat-list')), matching: find.byType(ChatCode)), findsNothing);
    expect(tester.widget<ChatAgentMessage>(find.byType(ChatAgentMessage)).color, muted);
    expect(tester.takeException(), isNull);
  });

  testWidgets('new output fetches only changes after the cursor', (tester) async {
    final c = ChatDock()..pages.addAll([first(), {
      'available': true, 'epoch': 'e1', 'cursor': 7, 'reset': false,
      'items': [
        {'id': 'd', 'n': 4, 'kind': 'tool', 'name': 'Edit', 'summary': 'mobile/lib/terminal_reading.dart', 'detail': 'x', 'status': 'done'},
        {'id': 'f', 'n': 6, 'kind': 'assistant', 'text': 'Done. The buttons are gone.'},
      ],
    }]);
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    expect(c.payloads.last, {'id': 'one', 'launchId': null, 'after': 0});
    c.terminalSignal('one').fire();
    await tester.pump(const Duration(milliseconds: 800));
    await tester.pumpAndSettle();
    expect(c.payloads.last, {'id': 'one', 'launchId': null, 'epoch': 'e1', 'after': 5});
    expect(find.text('Done. The buttons are gone.'), findsOneWidget);
    expect(row('Edit  mobile/lib/terminal_reading.dart'), findsNothing, reason: 'the three steps before the reply take one row');
    expect(find.text('3 steps, 1 failed'), findsOneWidget);
    // The settle fetch runs once more after output stops; no timer keeps going.
    await tester.pump(const Duration(seconds: 3));
    final count = c.calls.where((x) => x == 'console.chat').length;
    await tester.pump(const Duration(seconds: 30));
    expect(c.calls.where((x) => x == 'console.chat').length, count);
  });

  testWidgets('the chat follows an agent that draws all the time', (tester) async {
    final c = ChatDock()..pages.add(first());
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    final before = c.calls.where((x) => x == 'console.chat').length;
    for (var i = 0; i < 40; i++) {
      c.terminalSignal('one').fire();
      await tester.pump(const Duration(milliseconds: 100));
    }
    final asked = c.calls.where((x) => x == 'console.chat').length - before;
    expect(asked, inInclusiveRange(4, 6));
    await tester.pump(const Duration(seconds: 3));
  });

  testWidgets('a long conversation opens at its newest message', (tester) async {
    final c = ChatDock()
      ..pages.add(page([for (var i = 1; i <= 160; i++) i % 3 == 0 ? step(i) : said(i, 'Message $i. ${'More words. ' * (i * 7 % 40)}'), said(161, 'The newest message.')]));
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    expect(find.text('The newest message.').hitTestable(), findsOneWidget);
    final position = tester.widget<ListView>(find.byKey(const ValueKey('console-chat-list'))).controller!.position;
    expect(position.pixels, position.maxScrollExtent);
  });

  testWidgets('the newest message stays above the box while a long message is typed', (tester) async {
    final c = ChatDock()
      ..pages.add(page([for (var i = 1; i <= 40; i++) said(i, 'Message $i. ${'More words. ' * (i * 7 % 40)}'), said(41, 'The newest message.')]));
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    final list = tester.widget<ListView>(find.byKey(const ValueKey('console-chat-list'))).controller!;
    expect(list.position.extentAfter, 0);
    final height = list.position.viewportDimension;
    await tester.enterText(find.byType(TextField).last, 'one\ntwo\nthree\nfour');
    await tester.pumpAndSettle();
    expect(list.position.viewportDimension, lessThan(height));
    expect(list.position.extentAfter, 0);
    // Whoever reads further up stays there.
    list.jumpTo(40);
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, '');
    await tester.pumpAndSettle();
    expect(list.offset, 40);
  });
  testWidgets('a long record says where its older messages are', (tester) async {
    final c = ChatDock()..pages.addAll([{...page([said(1, 'Hello')]), 'earlier': true}, page([said(2, 'More')], reset: false)]);
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    expect(find.text('Earlier messages are on the PC.'), findsOneWidget);
    c.terminalSignal('one').fire();
    await tester.pump(const Duration(milliseconds: 800));
    await tester.pumpAndSettle();
    expect(find.text('More'), findsOneWidget);
    expect(find.text('Earlier messages are on the PC.'), findsOneWidget);
    await tester.pump(const Duration(seconds: 3));
  });

  testWidgets('the dots move, and stand still with reduced motion', (tester) async {
    Future<bool> moves(bool reduced) async {
      await tester.pumpWidget(MaterialApp(
        home: MediaQuery(data: MediaQueryData(disableAnimations: reduced), child: const Material(child: ChatAnswering(provider: 'claude'))),
      ));
      List<double> dots() => [for (final x in tester.widgetList<Transform>(find.descendant(of: find.byType(ChatAnswering), matching: find.byType(Transform)))) x.transform.getTranslation().y];
      final seen = <String>{};
      for (var i = 0; i < 10; i++) {
        await tester.pump(const Duration(milliseconds: 130));
        expect(dots(), hasLength(3));
        seen.add('${dots()}');
      }
      return seen.length > 1;
    }

    expect(await moves(false), isTrue);
    expect(await moves(true), isFalse);
    await tester.pumpAndSettle();
    expect(find.bySemanticsLabel('Claude is answering'), findsOneWidget);
  });

  testWidgets('a run of steps takes one row, and the newest two stay visible while it goes on', (tester) async {
    final steps = [for (var i = 1; i <= 7; i++) step(i, status: i == 2 ? 'error' : i == 7 ? 'running' : 'done')];
    final c = ChatDock()
      ..pages.addAll([page(steps), page([step(7), said(8, 'Finished.')], reset: false, cursor: 9)]);
    (c.state['sessions'] as List).first['state'] = 'active';
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('5 earlier steps, 1 failed'), findsOneWidget);
    expect(row('Bash  Step 5'), findsNothing);
    expect(row('Bash  Step 6'), findsOneWidget);
    expect(find.bySemanticsLabel('Bash, Step 7, running'), findsOneWidget);
    expect(answering, findsOneWidget, reason: 'it stays while a step runs');

    await tester.tap(find.text('5 earlier steps, 1 failed'));
    await tester.pump(const Duration(milliseconds: 300));
    expect(row('Bash  Step 1'), findsOneWidget);
    expect(find.bySemanticsLabel('Bash, Step 2, failed'), findsOneWidget);
    await tester.tap(find.text('5 earlier steps, 1 failed'));
    await tester.pump(const Duration(milliseconds: 300));
    expect(row('Bash  Step 1'), findsNothing);

    c.terminalSignal('one').fire();
    await tester.pump(const Duration(milliseconds: 800));
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('7 steps, 1 failed'), findsOneWidget);
    expect(find.text('Finished.'), findsOneWidget);
    expect(answering, findsOneWidget);

    // Nothing runs in a console that is not working.
    c.state['sessions'] = [{...(c.state['sessions'] as List).first as Map<String, dynamic>, 'state': 'ready'}];
    c.pages.add(page([step(9, status: 'running')], reset: false, cursor: 10));
    c.notifyListeners();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 800));
    await tester.pumpAndSettle();
    expect(answering, findsNothing);
    expect(find.bySemanticsLabel('Bash, Step 9, stopped'), findsOneWidget);
    await tester.pump(const Duration(seconds: 3));
  });

  testWidgets('one console shows its terminal, and the view for all of them is kept', (tester) async {
    final c = ChatDock()..waiting = true;
    (c.state['sessions'] as List).add({'id': 'two', 'name': 'Baker', 'provider': 'Codex', 'slot': 2, 'state': 'ready', 'chat': true});
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Show terminal'));
    await tester.pumpAndSettle();
    final terminal = find.byKey(const ValueKey('terminal-reading-scroll'));
    expect(terminal, findsOneWidget);
    expect(c.consoleView, 'chat');
    Future<void> menu(String item) async {
      await tester.tap(find.byTooltip('More options'));
      await tester.pumpAndSettle();
      await tester.tap(find.text(item).hitTestable());
      await tester.pumpAndSettle();
    }

    await menu('Show chat');
    expect(terminal, findsNothing);
    await menu('Show terminal');
    expect(terminal, findsOneWidget);
    await c.select('two');
    await tester.pumpAndSettle();
    expect(terminal, findsNothing, reason: 'the other console keeps its chat');
    await c.select('one');
    await tester.pumpAndSettle();
    expect(terminal, findsOneWidget);

    await tester.tap(find.byTooltip('More options'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('View options').hitTestable());
    await tester.pumpAndSettle();
    await tester.tap(find.text('Text & display'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Grid'));
    await tester.pumpAndSettle();
    expect(await DockClient.storage.read(key: 'consoleView'), 'grid');
    await tester.tap(find.text('Chat'));
    await tester.pumpAndSettle();
    expect(await DockClient.storage.read(key: 'consoleView'), 'chat');
  });

  testWidgets('a console without a saved record offers the terminal', (tester) async {
    final c = ChatDock()..waiting = true;
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    expect(find.text('No messages yet.'), findsOneWidget);
    await tester.tap(find.text('Show terminal'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('console-chat-list')), findsNothing);
    expect(find.byKey(const ValueKey('terminal-reading-scroll')), findsOneWidget);
  });

  testWidgets('consoles without chat keep the terminal', (tester) async {
    final c = ChatDock();
    (c.state['sessions'] as List).first['chat'] = false;
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    expect(c.calls, isNot(contains('console.chat')));
    expect(find.byKey(const ValueKey('terminal-reading-scroll')), findsOneWidget);
  });
}
