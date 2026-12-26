import 'package:agent_dock_mobile/main.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'agent_dialog_panel_test.dart' show claudeQuestion, codexApproval;
import 'agent_menu_test.dart' show paint;
import 'codex_question_screens_test.dart' show captured;
import 'widget_test.dart' show FakeDock;

const kept =
    'Answer or cancel the open question first. Your message stays here.';
const message = 'no, use the other branch';
const sent = ['\x1b[200~$message\x1b[201~', '\r'];

/// The offer Claude Code makes once at its start.
const startOffer =
    '  Make auto mode your default permission mode?\r\n\r\n'
    '  ❯ Yes, set auto mode as my default permission mode\r\n'
    '    No, keep manual mode\r\n\r\n'
    '  enter to confirm · esc to decline';

/// Opens the console with [screen] on it and types [message] in the box.
Future<FakeDock> open(
  WidgetTester tester,
  String provider,
  String screen, {
  String state = 'ready',
}) async {
  final c = FakeDock();
  addTearDown(c.dispose);
  c.state['sessions'][0]
    ..['provider'] = provider
    ..['state'] = state;
  c.screen!.terminal.write('\x1b[?2004h');
  paint(c, screen);
  await tester.pumpWidget(DockApp(client: c));
  await tester.pumpAndSettle();
  await tester.enterText(find.byType(TextField).last, message);
  await tester.pump();
  return c;
}

Future<void> send(WidgetTester tester) async {
  await tester.tap(find.byTooltip('Send to console'));
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 200));
  await tester.pumpAndSettle();
}

String box(WidgetTester tester) =>
    tester.widget<TextField>(find.byType(TextField).last).controller!.text;

List<Object?> typed(FakeDock c) => [for (final i in c.inputs) i['data']];

void main() {
  // Enter would run the command Codex asks about (Codex CLI, 26 December 2026).
  testWidgets('a message never approves a command', (tester) async {
    final c = await open(tester, 'Codex', codexApproval(0), state: 'attention');
    await send(tester);
    expect(typed(c), isEmpty);
    expect(box(tester), message);
    expect(find.text(kept), findsOneWidget);
    paint(c, '› Ask Codex to do anything\r\n\r\n  ? for shortcuts');
    ScaffoldMessenger.of(tester.element(find.byType(TextField).last))
        .clearSnackBars();
    await tester.pumpAndSettle();
    await send(tester);
    expect(typed(c), sent);
    expect(box(tester), isEmpty);
  });

  testWidgets('a message never allows a tool or picks an answer', (
    tester,
  ) async {
    for (final name in ['tool-46x9--shown', 'question-46x30--shown']) {
      final c = await open(tester, 'Codex', captured(name));
      await send(tester);
      expect(typed(c), isEmpty, reason: name);
      expect(box(tester), message);
      await tester.pumpWidget(const SizedBox());
    }
    // "None of the above" takes the message as its note.
    final c = await open(tester, 'Codex', captured('question-46x30--down2'));
    await send(tester);
    expect(typed(c), sent);
  });

  testWidgets('a question that opens while a message is typed gets no Enter', (
    tester,
  ) async {
    final c = await open(tester, 'Codex', '› ', state: 'active');
    c.onInput = (_) async => paint(c, codexApproval(0));
    await send(tester);
    expect(typed(c), sent.take(1));
    expect(box(tester), message);
  });

  testWidgets('a question between two turns keeps the message', (tester) async {
    final c = await open(tester, 'Claude', startOffer);
    await send(tester);
    expect(typed(c), isEmpty);
    expect(box(tester), message);
    expect(find.text(kept), findsOneWidget);
  });

  testWidgets('Claude Code takes a message as the answer in its turn', (
    tester,
  ) async {
    final c = await open(
      tester,
      'Claude',
      claudeQuestion(0),
      state: 'attention',
    );
    await send(tester);
    expect(typed(c), sent);
    expect(box(tester), isEmpty);
  });

  // The first part of a message counts as an answer to "needs you", and the
  // question of Claude Code stays open until a key answers it.
  testWidgets('messages wait behind a permission question of Claude Code', (
    tester,
  ) async {
    final c = await open(
      tester,
      'Claude',
      claudeQuestion(0),
      state: 'attention',
    );
    void become(String state, {String? request}) {
      final session = Map<String, dynamic>.from(c.state['sessions'][0] as Map)
        ..['state'] = state;
      if (request != null) session['request'] = request;
      c.state['sessions'] = [session];
      c.notifyListeners();
    }

    c.onInput = (_) async => become('open');
    await send(tester);
    expect(typed(c), sent);
    // Without the ID of the open question, only the state can tell.
    await tester.enterText(find.byType(TextField).last, message);
    await tester.pump();
    await send(tester);
    expect(typed(c), sent);
    expect(find.text(kept), findsOneWidget);
    become('open', request: 'digest');
    await tester.pump();
    await send(tester);
    expect(typed(c), [...sent, ...sent]);
    expect(box(tester), isEmpty);
  });
}
