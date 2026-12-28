import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/features/console/command_menu.dart';
import 'package:agent_dock_mobile/main.dart';

import 'widget_test.dart' show FakeDock, enterChat;

const capture = bool.fromEnvironment('CAPTURE_COMMANDS');
const _some = [
  {'name': 'add-dir', 'about': 'Add a working directory'},
  {
    'name': 'background',
    'about': 'Send this session to the background and free the terminal',
  },
  {'name': 'btw', 'about': 'Ask a side question without interrupting Claude'},
  {
    'name': 'clear',
    'about': 'Start a new session with empty context; loops carry over, and the old one stays in /resume',
    'follows': '[name]',
  },
  {
    'name': 'code-review',
    'about': 'Review the current diff or a PR for bugs',
    'follows': '[low|medium|high|xhigh|max] [--fix] [--comment] [<pr#>|<branch>|<path>]',
  },
  {
    'name': 'compact',
    'about': 'Free up context by summarizing the conversation so far',
    'follows': '<optional custom summarization instructions>',
  },
  {'name': 'context', 'about': 'Show what fills the context'},
  {'name': 'side', 'about': 'Start a side conversation'},
];

class CommandDock extends FakeDock {
  CommandDock({bool supported = true}) {
    if (supported) state['capabilities'] = ['console.commands'];
  }
  bool fails = false;

  @override
  Future<dynamic> request(
    String method, [
    Map<String, dynamic> payload = const {},
  ]) async {
    if (method != 'console.commands') return super.request(method, payload);
    calls.add(method);
    payloads.add(Map.of(payload));
    if (fails) throw StateError('This console changed.');
    return {'commands': _some};
  }
}

final boundary = GlobalKey();
final menu = find.byKey(const ValueKey('command-menu'));
Finder command(String name) =>
    find.textContaining('/$name', findRichText: true);

Future<void> open(
  WidgetTester tester,
  FakeDock c, {
  Size size = const Size(360, 780),
  double text = 1,
  double keyboard = 0,
}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  tester.view.viewInsets = FakeViewPadding(bottom: keyboard);
  tester.platformDispatcher.textScaleFactorTestValue = text;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  addTearDown(c.dispose);
  await tester.pumpWidget(
    RepaintBoundary(
      key: boundary,
      child: DockApp(client: c),
    ),
  );
  await enterChat(tester);
  await tester.pumpAndSettle();
}

Future<void> type(WidgetTester tester, String text) async {
  await tester.enterText(find.byType(TextField).last, text);
  await tester.pumpAndSettle();
}

String box(WidgetTester tester) =>
    tester.widget<TextField>(find.byType(TextField).last).controller!.text;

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

  test(
    'names that begin with the text come first, then the rest that has it',
    () {
      final all = [for (final x in _some) AgentCommand.fromMap(x)];
      List<String> names(String typed) => [
        for (final x in matchingCommands(all, typed)) x.name,
      ];
      expect(names(''), [for (final x in _some) x['name']]);
      expect(names('c'), [
        'clear',
        'code-review',
        'compact',
        'context',
        'background',
      ]);
      expect(names('side'), [
        'side',
        'btw',
      ], reason: 'the explanation counts from three letters');
      expect(names('zzz'), isEmpty);
    },
  );

  testWidgets(
    'a slash opens the commands, typing narrows them and a tap fills the box',
    (tester) async {
      final c = CommandDock();
      await open(tester, c);
      expect(menu, findsNothing);
      await type(tester, '/');
      expect(menu, findsOneWidget);
      expect(find.text('Add a working directory'), findsOneWidget);
      await type(tester, '/bt');
      expect(find.text('Add a working directory'), findsNothing);
      await tester.tap(command('btw'));
      await tester.pumpAndSettle();
      expect(box(tester), '/btw ');
      expect(menu, findsNothing);
      expect(
        tester
            .widget<TextField>(find.byType(TextField).last)
            .focusNode!
            .hasFocus,
        isTrue,
      );
      expect(c.inputs, isEmpty, reason: 'sending stays a step of its own');
      await type(tester, '/');
      expect(
        c.calls.where((x) => x == 'console.commands'),
        hasLength(1),
        reason: 'the list is asked for once',
      );
    },
  );

  testWidgets('ordinary text, paths and older PCs show no commands', (
    tester,
  ) async {
    final c = CommandDock();
    await open(tester, c);
    for (final text in [
      'hello',
      'a / b',
      '/home/me',
      '/btw what is this',
      '/zzz',
    ]) {
      await type(tester, text);
      expect(menu, findsNothing, reason: text);
    }
  });
  testWidgets('a PC without the list is not asked', (tester) async {
    final c = CommandDock(supported: false);
    await open(tester, c);
    await type(tester, '/');
    expect(menu, findsNothing);
    expect(c.calls, isNot(contains('console.commands')));
  });
  testWidgets('after a failure the next slash asks again', (tester) async {
    final c = CommandDock()..fails = true;
    await open(tester, c);
    await type(tester, '/');
    expect(menu, findsNothing);
    c.fails = false;
    await type(tester, '');
    await type(tester, '/');
    expect(menu, findsOneWidget);
  });

  for (final (name, size, text, keyboard) in [
    ('phone', const Size(360, 780), 1.0, 300.0),
    ('large-text', const Size(320, 700), 1.5, 280.0),
    ('side', const Size(780, 360), 1.0, 0.0),
    ('side-keyboard', const Size(780, 360), 1.0, 170.0),
  ]) {
    testWidgets('the list fits $name', (tester) async {
      await open(
        tester,
        CommandDock(),
        size: size,
        text: text,
        keyboard: keyboard,
      );
      await type(tester, '/');
      expect(tester.takeException(), isNull);
      final message = tester.getRect(find.byKey(const ValueKey('reply-box')));
      if (menu.evaluate().isEmpty) {
        // Too low for a row: the box works as before.
        expect(size.height - keyboard, lessThan(200));
      } else {
        final list = tester.getRect(menu);
        expect(list.top, greaterThanOrEqualTo(0));
        expect(list.bottom, lessThanOrEqualTo(message.top));
        expect(list.height, greaterThanOrEqualTo(48));
      }
      if (!capture) return;
      await tester.runAsync(() async {
        final image =
            await (boundary.currentContext!.findRenderObject()!
                    as RenderRepaintBoundary)
                .toImage(pixelRatio: 2);
        final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
        File('../verification/commands/$name.png')
          ..parent.createSync(recursive: true)
          ..writeAsBytesSync(bytes!.buffer.asUint8List());
      });
    });
  }
}
