import 'package:agent_dock_mobile/app/dock_app.dart';
import 'package:agent_dock_mobile/console_overview.dart';
import 'package:agent_dock_mobile/console_state.dart';
import 'package:agent_dock_mobile/core/widgets/status_dot.dart';
import 'package:agent_dock_mobile/features/console/still_running.dart';
import 'package:flutter_test/flutter_test.dart';

import 'account_switch_test.dart' show openMenu, switchable, update;
import 'console_chat_test.dart' show ChatDock, first, page;
import 'pending_agent_controls_test.dart' show SettingsDock, effort, open;

const busy = {
  'background': ['Read the food pages', ''],
};

void main() {
  test('a limit, a question, a failure and a reply come before it', () {
    for (final (state, extra, word) in [
      ('ready', {}, 'Still running'),
      ('open', {'said': true}, 'Still running'),
      ('active', {}, 'Working'),
      ('attention', {}, 'Needs you'),
      ('error', {}, 'Failed'),
      ('ready', {'limitReached': true}, 'Limit reached'),
      ('ready', {'background': <String>[]}, 'Ready'),
      ('ready', {'background': null}, 'Ready'),
      ('ready', {'alive': false}, 'Ended'),
    ]) {
      final session = <String, dynamic>{'provider': 'claude', 'state': state, ...busy, ...extra};
      expect(consoleStateLabel(session).$1, word, reason: '$session');
      final works = ['Still running', 'Working', 'Limit reached'].contains(word);
      expect(ConsoleFilter.working.matches(session), works, reason: '$session');
      expect(ConsoleFilter.ready.matches(session), word == 'Ready', reason: '$session');
    }
    expect(stillRunning({'state': 'ready', ...busy}), ['Read the food pages', 'A command in the background']);
    expect(stillRunning(null), isEmpty);
  });

  testWidgets('the chat ends with what still runs, until it is done', (tester) async {
    final c = ChatDock()..pages.add(first());
    addTearDown(c.dispose);
    update(c, {'provider': 'claude', 'alive': true, ...busy});
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    final line = find.byType(ChatStillRunning);
    expect(find.descendant(of: line, matching: find.text('Still running')), findsOneWidget);
    expect(find.descendant(of: line, matching: find.text('Read the food pages')), findsOneWidget);
    expect(tester.widget<StatusDot>(find.byType(StatusDot)).state, 'running');
    c.pages.add(page([], reset: false));
    update(c, {'background': <String>[]});
    await tester.pumpAndSettle();
    expect(line, findsNothing);
    expect(tester.widget<StatusDot>(find.byType(StatusDot)).state, 'ready');
  });

  testWidgets('switching the account asks first', (tester) async {
    final c = switchable(extra: busy);
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    for (final (answer, asked) in [('Keep running', 0), ('Switch account', 1)]) {
      await openMenu(tester);
      await tester.tap(find.text('Switch to Beta'));
      await tester.pumpAndSettle();
      expect(find.text('Switch Trader to Beta?'), findsOneWidget);
      expect(find.textContaining('Still running in this chat: Read the food pages, A command in the background.'), findsOneWidget);
      await tester.tap(find.text(answer));
      await tester.pumpAndSettle();
      expect(c.calls.where((x) => x == 'console.switch'), hasLength(asked), reason: answer);
    }
    expect(find.text('Switched to Beta.'), findsOneWidget);
  });

  testWidgets('an answer that comes too late switches nothing', (tester) async {
    final c = switchable(extra: busy);
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await openMenu(tester);
    await tester.tap(find.text('Switch to Beta'));
    await tester.pumpAndSettle();
    update(c, {'accountId': 'codex:gamma'});
    await tester.tap(find.text('Switch account'));
    await tester.pumpAndSettle();
    expect(c.calls, isNot(contains('console.switch')));
    expect(find.text('Console changed. Open its account menu again.'), findsOneWidget);
  });

  testWidgets('changing the model asks first', (tester) async {
    final c = SettingsDock();
    addTearDown(c.dispose);
    c.state['sessions'][0].addAll(busy);
    await open(tester, c);
    await effort(tester);
    for (final (answer, asked) in [('Keep running', 0), ('Change model', 1)]) {
      await tester.tap(find.text('Use Test Model A'));
      await tester.pumpAndSettle();
      expect(find.text('Change the model of Trader?'), findsOneWidget);
      await tester.tap(find.text(answer));
      await tester.pumpAndSettle();
      expect(c.calls.where((x) => x == 'console.settings'), hasLength(asked), reason: answer);
    }
  });

  testWidgets('closing the console names what stops', (tester) async {
    final c = switchable(extra: busy);
    c.state['capabilities'] = ['console.close'];
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await openMenu(tester);
    await tester.tap(find.text('Close console'));
    await tester.pumpAndSettle();
    expect(
      find.text(
        'Still running in this chat: Read the food pages, A command in the background.\n\nThis ends the console on your PC, including any running task.',
      ),
      findsOneWidget,
    );
  });
}
