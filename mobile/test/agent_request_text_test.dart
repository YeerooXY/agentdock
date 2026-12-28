import 'dart:io';

import 'package:agent_dock_mobile/agent_dialog_choice.dart';
import 'package:agent_dock_mobile/features/console/console_chat_items.dart'
    show ChatCode;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'agent_dialog_panel_test.dart' show settle, show;
import 'codex_question_screens_test.dart' show captured;
import 'widget_test.dart' show FakeDock;

const command =
    'npm run publish -- --tag next --access public --registry https://registry.example.com --otp 123456 && npm run check -- --all --verbose && git push origin main --follow-tags && git push backup main --follow-tags && rm -rf build/finished';
const tooSmall =
    'This console is too small to show the whole request. Make it larger on the PC to read it.';

/// Real screens of the CLIs in a console of 47 by 9 characters.
void draw(FakeDock c, String screen, {int rows = 9}) => c.screen!.terminal
  ..resize(47, rows)
  ..write('\x1b[2J\x1b[H$screen');

String claude(String name) =>
    File('test/fixtures/claude-2.1.358/$name.ansi')
        .readAsStringSync()
        .replaceAll('\r', '')
        .replaceAll('\n', '\r\n');

/// Opens a console with this [screen] on a phone.
FakeDock console(
  WidgetTester tester,
  String provider,
  String screen, {
  String request = '',
}) {
  tester.view
    ..physicalSize = const Size(393, 852)
    ..devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final c = FakeDock();
  addTearDown(c.dispose);
  c.state['capabilities'] = ['console.question'];
  c.state['sessions'][0]
    ..['provider'] = provider
    ..['state'] = 'attention'
    ..['chat'] = true
    ..['request'] = request;
  draw(c, screen);
  return c;
}

/// The block with the command, file or plan; null while none is shown.
String? block(WidgetTester tester) =>
    tester.widgetList<ChatCode>(find.byType(ChatCode)).firstOrNull?.text;

int asks(FakeDock c) => c.calls.where((x) => x == 'console.question').length;

void main() {
  testWidgets('a cut-off permission question shows its whole command', (
    tester,
  ) async {
    final c = console(
      tester,
      'Claude',
      claude('edit-47x9--shown'),
      request: 'first',
    )..asked = {'id': 'first', 'text': command};
    await show(tester, c);
    await tester.pumpAndSettle();
    expect(block(tester), command);
    expect(find.text('Do you want to create hello.txt?'), findsOneWidget);
    expect(
      find.textContaining('1 Hello'),
      findsNothing,
      reason: 'cut-off part',
    );
    // Six rows leave room for the answers.
    final few = tester.getSize(find.byType(ChatCode)).height;
    await tester.tap(find.text('Show all'));
    await tester.pumpAndSettle();
    expect(tester.getSize(find.byType(ChatCode)).height, greaterThan(few));
    await tester.ensureVisible(find.text('Show less'));
    await tester.tap(find.text('Show less'));
    await tester.pumpAndSettle();
    expect(tester.getSize(find.byType(ChatCode)).height, few);
    expect(c.inputs, isEmpty);
    // The CLI's list scrolls. The text stays and is not fetched again.
    draw(c, claude('edit-47x9--down'));
    c.notifyListeners();
    await tester.pumpAndSettle();
    expect((block(tester), asks(c)), (command, 1));
  });

  testWidgets('the text belongs to one question only', (tester) async {
    final c = console(
      tester,
      'Claude',
      claude('command-47x9--shown'),
      request: 'first',
    )..asked = {'id': 'first', 'text': command};
    await show(tester, c);
    await tester.pumpAndSettle();
    expect(block(tester), command);
    // The next question looks the same in a small console.
    c.state['sessions'][0]['request'] = 'second';
    c.notifyListeners();
    await tester.pump();
    expect(block(tester), isNull);
    c.asked = {'id': 'second', 'text': 'rm -rf build'};
    await tester.pump(const Duration(milliseconds: 700));
    await tester.pumpAndSettle();
    expect(block(tester), 'rm -rf build');
    // Answered on the PC: the ID is gone before the screen changes.
    c.state['sessions'][0].remove('request');
    c.notifyListeners();
    await tester.pump();
    expect(block(tester), isNull);
  });

  testWidgets('a command that the screen shows in full is not repeated', (
    tester,
  ) async {
    final c =
        console(tester, 'Claude', claude('command-47x9--shown'), request: 'one')
          ..asked = {
            'id': 'one',
            'text': 'npm run publish -- --tag next --access public --registry https://registry.example.com --otp 123456',
          };
    await show(tester, c);
    await tester.pumpAndSettle();
    expect(block(tester), isNull);
    expect(find.textContaining('npm run publish'), findsOneWidget);
  });

  testWidgets('without the text the phone says what to do', (tester) async {
    final c = console(
      tester,
      'Claude',
      claude('edit-47x9--down'),
      request: 'one',
    );
    await show(tester, c);
    await tester.pump();
    expect(find.text(tooSmall), findsNothing, reason: 'still asking');
    for (var i = 0; i < 4; i++) {
      await tester.pump(const Duration(milliseconds: 700));
    }
    await tester.pumpAndSettle();
    expect((find.text(tooSmall).evaluate().length, asks(c)), (1, 4));
    expect(find.byType(AgentDialogChoice), findsOneWidget);
  });

  group('a command of several lines in a low console', () {
    const steps =
        'mkdir -p out/pages\nnode -p "1 + 1"\ncp app.js out/pages/app.js\nnode --check out/pages/app.js\nls out/pages';
    // Neither the question nor its marked answer fits on this screen.
    late int at;
    Future<FakeDock> open(WidgetTester tester) async {
      at = 0;
      final c = console(tester, 'Claude', '', request: 'one')
        ..asked = {'id': 'one', 'text': steps};
      void shown() => draw(
        c,
        claude('steps-47x11--${['shown', 'down1', 'down2', 'down3'][at]}'),
        rows: 11,
      );
      c.onInput = (input) async {
        switch (input['data']) {
          case '\x1b[B':
            at++;
            shown();
          case '\x1b[A':
            at--;
            shown();
        }
      };
      shown();
      await show(tester, c);
      await tester.pumpAndSettle();
      return c;
    }

    testWidgets('it stands above answers whose question is hidden', (
      tester,
    ) async {
      final c = await open(tester);
      expect(block(tester), steps);
      expect(find.text(tooSmall), findsNothing);
      expect(find.text('Yes'), findsOneWidget);
      // Nobody can tell from the end of an answer what it allows.
      final cut = find.text(AgentDialogChoice.unreadable);
      expect(
        tester.getSemantics(cut),
        isSemantics(isButton: false, hasTapAction: false),
      );
      await tester.ensureVisible(cut);
      await tester.tap(cut);
      await tester.pumpAndSettle();
      expect(c.inputs, isEmpty);
      await tester.ensureVisible(find.text('More choices below'));
      await tester.tap(find.text('More choices below'));
      await settle(tester);
      expect((at, find.text('No').evaluate().length), (3, 1));
      expect(find.text('More choices below'), findsNothing);
      expect(block(tester), steps);
      await tester.ensureVisible(find.text('Yes, and switch to auto mode'));
      await tester.tap(find.text('Yes, and switch to auto mode'));
      await settle(tester);
      expect(c.inputs.map((x) => x['data']), [
        ...List.filled(3, '\x1b[B'),
        '\x1b[A',
        '\r',
      ]);
    });

    testWidgets('the next question may look the same', (tester) async {
      final c = await open(tester);
      final move = c.onInput!;
      c.onInput = (input) async {
        await move(input);
        c.asked = {'id': 'two', 'text': 'rm -rf build'};
        c.state['sessions'][0]['request'] = 'two';
        c.notifyListeners();
      };
      await tester.ensureVisible(find.text('Yes'));
      await tester.tap(find.text('Yes'));
      await settle(tester);
      expect(c.inputs.map((x) => x['data']), ['\r']);
      expect(find.byType(LinearProgressIndicator), findsNothing);
      expect(find.textContaining('Could not confirm'), findsNothing);
      expect(block(tester), 'rm -rf build');
    });
  });

  testWidgets('the panel moves on to the answers it brings', (tester) async {
    final c = console(tester, 'Claude', '', request: 'one')
      ..asked = {'id': 'one', 'text': command};
    var at = 0;
    const screens = ['10--shown', '11--down1', '10--down2', '11--down3'];
    void shown() => draw(c, claude('steps-47x${screens[at]}'), rows: 11);
    c.onInput = (input) async {
      at += input['data'] == '\x1b[B' ? 1 : -1;
      shown();
    };
    shown();
    await show(tester, c);
    await tester.pumpAndSettle();
    // The panel stands at its top, where a screen reader can press this too.
    final more = find.widgetWithText(AgentDialogMore, 'More choices below');
    expect(more.hitTestable(), findsNothing);
    while (more.evaluate().isNotEmpty) {
      tester.widget<AgentDialogMore>(more).onTap();
      await settle(tester);
    }
    expect(find.text('No').hitTestable(), findsOneWidget);
  });

  testWidgets('a plan is readable before it is approved', (tester) async {
    const plan = '# Bakery pages\n\n1. Opening times at the top.';
    final c = console(
      tester,
      'Claude',
      claude('plan-47x9--shown'),
      request: 'plan',
    )..asked = {'id': 'plan', 'text': plan};
    await show(tester, c);
    await tester.pumpAndSettle();
    expect(block(tester), plan);
    expect(find.text('Yes, and use auto mode'), findsOneWidget);
    expect(find.text('More choices below'), findsOneWidget);
    expect(find.text(tooSmall), findsNothing);
  });

  testWidgets('Codex opens its own view of the whole command and closes it', (
    tester,
  ) async {
    final c = console(tester, 'Codex', captured('request-47x9--shown'));
    c.onInput = (input) async => draw(
      c,
      captured(switch (input['data']) {
        '\x01' => 'request-47x9--view',
        '\x1b[6~' => 'request-47x9--view-down',
        _ => 'request-47x9--shown',
      }),
    );
    await show(tester, c, keys: () {});
    await tester.pumpAndSettle();
    expect(block(tester), isNull);
    await tester.tap(find.text('Show the whole request'));
    await settle(tester);
    expect(block(tester), startsWith('npm run publish -- --tag next'));
    expect(find.byType(AgentDialogChoice), findsNothing);
    expect(find.text('Cancel dialog'), findsNothing);
    await tester.ensureVisible(find.text('More below'));
    await tester.tap(find.text('More below'));
    await settle(tester);
    expect(block(tester), endsWith('&& echo finished'));
    expect(find.text('More below'), findsNothing);
    await tester.tap(find.text('Back to the question'));
    await settle(tester);
    expect(find.text('Yes, proceed (y)'), findsOneWidget);
    expect(c.inputs.map((x) => x['data']), ['\x01', '\x1b[6~', 'q']);
  });
}
