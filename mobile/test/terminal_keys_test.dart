import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/main.dart';
import 'package:agent_dock_mobile/terminal_keys.dart';

import 'widget_test.dart' show FakeDock, enterChat, composerAction;

Future<void> openKeys(WidgetTester tester, FakeDock c) async {
  await tester.pumpWidget(DockApp(client: c));
  await tester.pumpAndSettle();
  await composerAction(tester, 'Terminal keys');
  await tester.pumpAndSettle();
}

Finder keyboardKey(String label) => find.descendant(
  of: find.byType(TerminalKeys),
  matching: find.byWidgetPredicate(
    (w) => w is Semantics && w.properties.label == label,
  ),
);

Future<void> press(WidgetTester tester, String label) async {
  await tester.tap(keyboardKey(label).first);
  await tester.pumpAndSettle();
}

List<String> sent(FakeDock c) => [for (final x in c.inputs) '${x['data']}'];

void main() {
  for (final provider in ['claude', 'codex', 'gemini', 'opencode', 'shell']) {
    testWidgets(
      '$provider folder trust can be navigated, confirmed and cancelled without chat input',
      (tester) async {
        final c = FakeDock();
        addTearDown(c.dispose);
        c.sessions.first['provider'] = provider;
        c.sessions.first['state'] = 'open';
        c.screen!.terminal.write(
          '\x1b[2J\x1b[HDo you trust this folder?\r\n> 1. Trust folder\r\n  2. Cancel\r\nEnter to confirm, Esc to cancel',
        );
        await openKeys(tester, c);
        expect(c.inputs, isEmpty);
        await press(tester, 'Down');
        await press(tester, 'Enter');
        await press(tester, 'Esc');
        expect(sent(c), ['\x1b[B', '\r', '\x1b']);
        expect(c.inputs.every((x) => x['id'] == 'one'), isTrue);
        expect(c.screen!.terminal.viewWidth, 80);
        await tester.tap(find.byTooltip('Close terminal keys'));
        await tester.pumpAndSettle();
        expect(find.byType(TerminalKeys), findsNothing);
        expect(
          FocusManager.instance.primaryFocus?.debugLabel,
          'Terminal keyboard',
          reason: 'focus moves to the button that reopens the keyboard',
        );
        expect(c.inputs.length, 3);
      },
    );
  }

  testWidgets('letters, numbers and symbols type raw text and keep the draft', (
    tester,
  ) async {
    final c = FakeDock();
    addTearDown(c.dispose);
    c.screen!.terminal.write('\x1b[?2004hAllow access? [y/n]');
    await tester.pumpWidget(DockApp(client: c));
    await enterChat(tester);
    await tester.enterText(find.byType(TextField).last, 'Keep my draft');
    await composerAction(tester, 'Terminal keys');
    await press(tester, 'y');
    await press(tester, 'Shift');
    await press(tester, 'N');
    await press(tester, 'n');
    await press(tester, 'Numbers and symbols');
    await press(tester, '7');
    await press(tester, '@');
    await press(tester, 'More symbols');
    await press(tester, '{');
    await press(tester, 'Backspace');
    await press(tester, 'Numbers');
    await press(tester, 'Letters');
    await press(tester, 'Space');
    expect(sent(c), ['y', 'N', 'n', '7', '@', '{', '\x7f', ' ']);
    await tester.tap(find.byTooltip('Close terminal keys'));
    await tester.pumpAndSettle();
    expect(find.text('Keep my draft'), findsOneWidget);
  });

  for (final change in [
    'console',
    'computer',
    'generation',
    'provider',
    'chat',
    'ended',
    'background',
  ]) {
    testWidgets('$change invalidates the open keyboard without replay', (
      tester,
    ) async {
      final c = FakeDock();
      addTearDown(c.dispose);
      await openKeys(tester, c);
      if (change == 'console') c.selected = 'other';
      if (change == 'computer') {
        c.pairing = {'pin': 'other', 'name': 'Other PC'};
      }
      if (change == 'generation') c.generation++;
      if (change == 'provider') c.sessions.first['provider'] = 'claude';
      if (change == 'chat') c.sessions.first['providerSessionId'] = 'other';
      if (change == 'ended') c.sessions.first['alive'] = false;
      if (change == 'background') c.foreground = false;
      c.notifyListeners();
      await tester.pumpAndSettle();
      // A console that is no longer shown takes its keyboard with it.
      if (keyboardKey('Enter').evaluate().isNotEmpty) {
        await tester.tap(keyboardKey('Enter').first, warnIfMissed: false);
        await tester.pumpAndSettle();
        expect(
          find.textContaining('Connection or console changed'),
          findsOneWidget,
        );
      }
      expect(c.inputs, isEmpty);
    });
  }

  testWidgets('quick presses are sent in order; a failure drops the rest', (
    tester,
  ) async {
    final c = FakeDock();
    addTearDown(c.dispose);
    final first = Completer<void>();
    var calls = 0;
    c.onInput = (_) => ++calls == 1 ? first.future : Future.value();
    await openKeys(tester, c);
    await tester.tap(keyboardKey('a').first);
    await tester.tap(keyboardKey('b').first);
    await tester.tap(keyboardKey('c').first);
    await tester.pump();
    expect(sent(c), ['a'], reason: 'the next key waits for the first');
    first.completeError(StateError('Disconnected'));
    await tester.pumpAndSettle();
    expect(sent(c), ['a'], reason: 'queued keys are dropped, never replayed');
    expect(find.textContaining('Could not confirm delivery'), findsOneWidget);
    await press(tester, 'd');
    expect(sent(c), ['a', 'd']);
    expect(find.textContaining('Could not confirm delivery'), findsNothing);
  });

  testWidgets('application cursor mode is followed live', (tester) async {
    final c = FakeDock();
    addTearDown(c.dispose);
    await openKeys(tester, c);
    c.screen!.terminal.write('\x1b[?1h');
    await tester.pumpAndSettle();
    await press(tester, 'Up');
    expect(sent(c), ['\x1bOA']);
  });

  testWidgets('modifiers apply to the next key only', (tester) async {
    final c = FakeDock();
    addTearDown(c.dispose);
    await openKeys(tester, c);
    await press(tester, 'Ctrl');
    await press(tester, 'Shift');
    expect(c.inputs, isEmpty);
    await press(tester, 'Up');
    await press(tester, 'Up');
    await press(tester, 'Shift');
    await press(tester, 'Tab');
    await press(tester, 'Ctrl');
    await press(tester, 'r');
    await press(tester, 'Alt');
    await press(tester, 'b');
    await press(tester, 'Ctrl+C');
    expect(sent(c), ['\x1b[1;6A', '\x1b[A', '\x1b[Z', '\x12', '\x1bb', '\x03']);
  });

  testWidgets('Message box closes the keyboard and focuses the message field', (
    tester,
  ) async {
    final c = FakeDock();
    addTearDown(c.dispose);
    await openKeys(tester, c);
    expect(find.byType(NavigationBar), findsNothing);
    await tester.tap(find.byTooltip('Message box'));
    await tester.pumpAndSettle();
    expect(find.byType(TerminalKeys), findsNothing);
    final field = tester.widget<TextField>(find.byType(TextField).last);
    expect(field.focusNode!.hasFocus, isTrue);
    expect(c.inputs, isEmpty);
  });

  testWidgets('the composer button opens the keyboard', (tester) async {
    final c = FakeDock();
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Terminal keyboard'));
    await tester.pumpAndSettle();
    expect(find.byType(TerminalKeys), findsOneWidget);
  });

  for (final size in [const Size(320, 740), const Size(852, 393)]) {
    testWidgets('keyboard fits with large text at $size', (tester) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      final c = FakeDock();
      addTearDown(c.dispose);
      await openKeys(tester, c);
      for (final label in ['Enter', 'Esc', 'p', 'Backspace', 'Right']) {
        final rect = tester.getRect(keyboardKey(label).first);
        expect(rect.right, lessThanOrEqualTo(size.width + .01), reason: label);
        expect(
          rect.bottom,
          lessThanOrEqualTo(size.height + .01),
          reason: label,
        );
        expect(rect.height, greaterThanOrEqualTo(44), reason: label);
      }
      expect(tester.takeException(), isNull);
      expect(c.inputs, isEmpty);
    });
  }
}
