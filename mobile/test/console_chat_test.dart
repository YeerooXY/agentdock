import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/main.dart';

import 'widget_test.dart' show FakeDock;

/// flutter test test/console_chat_test.dart --dart-define=CAPTURE_CHAT=true
/// writes screenshots to verification/chat/.
const capture = bool.fromEnvironment('CAPTURE_CHAT');

class ChatDock extends FakeDock {
  ChatDock() {
    state['capabilities'] = ['console.chat'];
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
    final bytes = File(
      '../.build/mobile-tools/flutter/bin/cache/artifacts/material_fonts/${font.$2}',
    ).readAsBytesSync();
    await (FontLoader(font.$1)..addFont(Future.value(ByteData.sublistView(bytes)))).load();
  }
});

void main() {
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

      expect(find.byKey(const ValueKey('console-chat-list')), findsOneWidget);
      expect(find.text('Why does the reader take so much space on my phone?'), findsOneWidget);
      expect(find.text('1 image'), findsOneWidget);
      expect(find.text('flutter test'), findsOneWidget);
      await shot('messages');
      await tester.tap(find.text('Edit'));
      await tester.pumpAndSettle();
      expect(find.textContaining('LatestOutputButton()', findRichText: true), findsOneWidget);
      expect(tester.getSemantics(find.bySemanticsLabel(RegExp('^Edit, '))).flagsCollection.isExpanded, isNotNull);
      await shot('tool-open');
      expect(tester.takeException(), isNull);
    });
  }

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
    await tester.pump(const Duration(milliseconds: 600));
    await tester.pumpAndSettle();
    expect(c.payloads.last, {'id': 'one', 'launchId': null, 'epoch': 'e1', 'after': 5});
    expect(find.text('Done. The buttons are gone.'), findsOneWidget);
    expect(find.text('Edit'), findsOneWidget);
    // The settle fetch runs once more after output stops; no timer keeps going.
    await tester.pump(const Duration(seconds: 3));
    final count = c.calls.where((x) => x == 'console.chat').length;
    await tester.pump(const Duration(seconds: 30));
    expect(c.calls.where((x) => x == 'console.chat').length, count);
  });

  testWidgets('a console without a saved record offers the terminal', (tester) async {
    final c = ChatDock()..waiting = true;
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    expect(find.text('The chat appears after the agent saves its first message.'), findsOneWidget);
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
