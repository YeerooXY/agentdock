import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:xterm/xterm.dart';
import 'package:agent_dock_mobile/agent_identity.dart';
import 'package:agent_dock_mobile/console_drafts.dart';
import 'package:agent_dock_mobile/console_overview.dart';
import 'package:agent_dock_mobile/console_switcher.dart';
import 'package:agent_dock_mobile/main.dart';
import 'package:agent_dock_mobile/terminal_viewport.dart';
import 'package:agent_dock_mobile/choice_bar.dart';
import 'package:agent_dock_mobile/worker_mark.dart';

import 'widget_test.dart' show FakeDock, enterChat;

void viewport(WidgetTester tester, Size size) {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
}

FakeDock consoles() {
  final client = FakeDock();
  client.state['projects'] = [
    {'id': 'project', 'name': 'Paddock', 'color': '#74c69a'},
  ];
  client.state['sessions'] = [
    for (final (id, state) in [
      ('one', 'ready'),
      ('two', 'attention'),
      ('three', 'error'),
      ('four', 'working'),
      ('five', 'ended'),
      ('six', 'active'),
      ('seven', 'open'),
    ])
      <String, Object?>{
        'id': id,
        'consoleKey': id,
        'name': 'Console $id',
        'provider': switch (id) { 'two' => 'claude', 'seven' => 'shell', _ => 'codex' },
        'state': state,
        'projectId': 'project',
        if (id == 'one') 'model': 'Test model',
        if (id == 'one') 'accountLabel': 'Work account',
      },
  ];
  for (final session in client.sessions) {
    final id = session['id'] as String;
    client.screens.putIfAbsent(id, () => client.makeScreen(id));
  }
  client.screens['one']!.terminal.write('\r\ngpt-5.2-codex default\r\n');
  client.screens['seven']!.terminal.write('\r\nLast cached output\r\n');
  return client;
}

/// A choice of the filter with its number.
Finder counted(String name, int count) => find.descendant(
  of: find.byKey(ValueKey('Show $name')),
  matching: find.text('$count'),
);
String chosen(WidgetTester tester) =>
    tester.widget<ChoiceBar>(find.byType(ChoiceBar)).value;

Future<void> showOverview(WidgetTester tester) async {
  await tester.tap(find.byType(ConsoleSwitcher));
  await tester.pumpAndSettle();
  await tester.tap(find.text('All consoles').last);
  await tester.pumpAndSettle();
}

void main() {
  test('last output line uses parsed tail cells, skips blanks and respects alternate buffer', () {
    final terminal = Terminal(maxLines: 3000);
    expect(consoleLastLine(terminal), '');
    terminal.write(List.generate(2000, (i) => 'History $i\r\n').join());
    terminal.write('\x1b[31mLatest output\x1b[0m\r\n\r\n');
    expect(consoleLastLine(terminal), 'Latest output');
    terminal.write('\x1b[?1049hAlternate screen');
    expect(consoleLastLine(terminal), 'Alternate screen');
    terminal.write('\x1b[?1049l');
    expect(consoleLastLine(terminal), 'Latest output');
  });

  testWidgets(
    'new open consoles stay neutral and dead consoles override stale states',
    (tester) async {
      viewport(tester, const Size(600, 1600));
      final client = consoles();
      addTearDown(client.dispose);
      client.state['sessions'][0]['alive'] = false;
      client.state['sessions'][3]['alive'] = false;
      client.state['sessions'][5].addAll({
        'alive': false,
        'restoreError': 'Could not reopen',
      });
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ConsoleOverview(
              client: client,
              onSelected: (_) {},
              onNewConsole: () {},
            ),
          ),
        ),
      );
      expect(counted('ready', 0), findsOneWidget);
      expect(counted('working', 0), findsOneWidget);
      expect(counted('needsYou', 3), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('Show all')));
      await tester.pumpAndSettle();
      for (final (id, status) in [
        ('one', 'Ended'),
        ('four', 'Ended'),
        ('six', 'Failed'),
        ('seven', 'Open'),
      ]) {
        final card = find.byKey(ValueKey('console-card-$id'));
        await tester.scrollUntilVisible(card, 180);
        expect(
          find.descendant(of: card, matching: find.text(status)),
          findsOneWidget,
        );
      }
    },
  );

  for (final needsAttention in [true, false]) {
    testWidgets(
      'default filter stays fixed while browsing (attention: $needsAttention)',
      (tester) async {
        viewport(tester, const Size(360, 800));
        final client = FakeDock();
        addTearDown(client.dispose);
        client.state['sessions'][0]['state'] = needsAttention
            ? 'attention'
            : 'ready';
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: ConsoleOverview(
                client: client,
                onSelected: (_) {},
                onNewConsole: () {},
              ),
            ),
          ),
        );
        client.state['sessions'][0]['state'] = needsAttention
            ? 'ready'
            : 'attention';
        client.notifyListeners();
        await tester.pumpAndSettle();
        expect(
          'Show ${chosen(tester)}',
        needsAttention
                        ? 'Show needsYou'
                        : 'Show all',
        );
        expect(
          find.byKey(const ValueKey('console-card-one')),
          needsAttention ? findsNothing : findsOneWidget,
        );
      },
    );
  }

  testWidgets(
    'inactive overview skips list builds and initializes its filter on opening',
    (tester) async {
      final client = consoles();
      addTearDown(client.dispose);
      Widget overview(bool active) => MaterialApp(
        home: Scaffold(
          body: ConsoleOverview(
            client: client,
            active: active,
            onSelected: (_) {},
            onNewConsole: () {},
          ),
        ),
      );
      await tester.pumpWidget(overview(false));
      client.notifyListeners();
      await tester.pump();
      expect(find.byType(CustomScrollView), findsNothing);
      for (final session in client.sessions) {
        session['state'] = 'ready';
      }
      await tester.pumpWidget(overview(true));
      expect(
        'Show ${chosen(tester)}',
        'Show all',
      );
      await tester.pumpWidget(overview(false));
      client.notifyListeners();
      await tester.pump();
      expect(find.byType(CustomScrollView), findsNothing);
    },
  );

  testWidgets('cards expose selection and explain disabled taps', (
    tester,
  ) async {
    final client = FakeDock();
    addTearDown(client.dispose);
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ConsoleOverview(
            client: client,
            onSelected: (_) {},
            onNewConsole: () {},
          ),
        ),
      ),
    );
    final card = find.byKey(const ValueKey('console-card-one'));
    var semantics = tester.widget<Semantics>(card).properties;
    expect(semantics.button, isTrue);
    expect(semantics.selected, isTrue);
    expect(semantics.enabled, isTrue);
    expect(
      tester
          .widget<Icon>(
            find.descendant(of: card, matching: find.byIcon(Icons.check)),
          )
          .semanticLabel,
      'Open',
    );
    client.connected = false;
    client.notifyListeners();
    await tester.pump();
    semantics = tester.widget<Semantics>(card).properties;
    expect(semantics.enabled, isFalse);
    expect(semantics.hint, 'Connect to your PC to open this console.');
    expect(
      tester
          .widget<InkWell>(
            find.descendant(of: card, matching: find.byType(InkWell)),
          )
          .onTap,
      isNull,
    );
  });

  testWidgets(
    'phone overview header and menu cannot act on the hidden console',
    (tester) async {
      viewport(tester, const Size(360, 800));
      final client = consoles();
      addTearDown(client.dispose);
      client.state['capabilities'] = ['console.manage', 'code.read'];
      client.state['sessions'][0].addAll({
        'alive': true,
        'draftSupported': true,
        'switchTargets': [
          {'id': 'other', 'label': 'Other account', 'ready': true},
        ],
      });
      await tester.pumpWidget(DockApp(client: client));
      await showOverview(tester);
      final header = find.byType(AppBar);
      expect(
        find.descendant(of: header, matching: find.byType(DockMark)),
        findsOneWidget,
      );
      expect(
        find.descendant(of: header, matching: find.byType(AgentMark)),
        findsNothing,
      );
      expect(
        find.descendant(of: header, matching: find.byType(StatusDot)),
        findsNothing,
      );
      expect(
        find.descendant(of: header, matching: find.text('Paddock')),
        findsNothing,
      );
      await tester.tap(find.byTooltip('More options'));
      await tester.pumpAndSettle();
      for (final label in [
        'Close console',
        'View options',
        'Copy text',
        'Rename',
        'Project',
        'Code',
        'Switch to Other account',
        'Set up Other account',
      ]) {
        expect(find.text(label), findsNothing);
      }
      expect(find.text('App & connection'), findsOneWidget);
      expect(
        client.calls.where((call) => call.startsWith('console.')),
        isEmpty,
      );
      expect(client.inputs, isEmpty);
    },
  );

  testWidgets('offline banner offers Retry and the PC address', (tester) async {
    viewport(tester, const Size(360, 800));
    final client = consoles()..connected = false;
    addTearDown(client.dispose);
    await tester.pumpWidget(DockApp(client: client));
    await tester.pump();
    expect(find.widgetWithText(TextButton, 'Retry'), findsOneWidget);
    expect(find.byTooltip('PC address'), findsOneWidget);
    expect(find.text('Connection'), findsNothing);
  });

  testWidgets(
    'resizing preserves terminal, composer, focus and reading state',
    (tester) async {
      viewport(tester, const Size(360, 800));
      final client = FakeDock();
      addTearDown(client.dispose);
      client.screen!.terminal.write(
        List.generate(200, (i) => 'History $i\r\n').join(),
      );
      await tester.pumpWidget(DockApp(client: client));
      final terminalState = tester.state(find.byType(TerminalViewport));
      final reading = find.byKey(const ValueKey('terminal-reading-scroll'));
      await tester.drag(reading, const Offset(0, 180));
      await tester.pumpAndSettle();
      final readingScroll = find
          .descendant(of: reading, matching: find.byType(Scrollable))
          .first;
      final readingState = tester.state(readingScroll);
      await enterChat(tester);
      await tester.enterText(find.byType(TextField).last, 'Keep typing');
      final field = tester.widget<TextField>(find.byType(TextField).last);
      final controller = field.controller;
      final focus = field.focusNode!;
      final focused = focus.hasFocus;
      for (final size in [const Size(1024, 768), const Size(360, 800)]) {
        tester.view.physicalSize = size;
        await tester.pumpAndSettle();
        expect(
          tester.state(find.byType(TerminalViewport)),
          same(terminalState),
        );
        expect(tester.state(readingScroll), same(readingState));
        final resized = tester.widget<TextField>(find.byType(TextField).last);
        expect(resized.controller, same(controller));
        expect(resized.controller!.text, 'Keep typing');
        expect(resized.focusNode, same(focus));
        expect(focus.hasFocus, focused);
        expect(tester.takeException(), isNull);
      }
    },
  );

  testWidgets('phone switcher hides archived project consoles', (tester) async {
    viewport(tester, const Size(360, 800));
    final client = consoles();
    addTearDown(client.dispose);
    client.sessions[1]['projectId'] = 'archived';
    client.sessions[2].remove('projectId');

    await tester.pumpWidget(DockApp(client: client));
    await tester.tap(find.byType(ConsoleSwitcher));
    await tester.pumpAndSettle();

    final values = tester
        .widgetList<PopupMenuItem<String>>(find.byType(PopupMenuItem<String>))
        .map((item) => item.value);
    expect(values, containsAll(['one', 'three', ConsoleSwitcher.allConsoles]));
    expect(values, isNot(contains('two')));
  });

  testWidgets(
    'tablet switcher omits All consoles and resize keeps the terminal visible',
    (tester) async {
      viewport(tester, const Size(1024, 768));
      final client = FakeDock();
      addTearDown(client.dispose);
      await tester.pumpWidget(DockApp(client: client));
      await tester.tap(find.byType(ConsoleSwitcher));
      await tester.pumpAndSettle();
      final items = tester.widgetList<PopupMenuItem<String>>(
        find.byType(PopupMenuItem<String>),
      );
      expect(
        items.any((item) => item.value == ConsoleSwitcher.allConsoles),
        isFalse,
      );
      await tester.tapAt(const Offset(1000, 700));
      await tester.pumpAndSettle();
      tester.view.physicalSize = const Size(360, 800);
      await tester.pumpAndSettle();
      expect(find.byType(TerminalViewport), findsOneWidget);
      expect(find.byType(ConsoleOverview), findsNothing);
    },
  );

  testWidgets(
    'cards show identity, project color, statuses and cached output',
    (tester) async {
      viewport(tester, const Size(600, 1600));
      final client = consoles();
      addTearDown(client.dispose);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ConsoleOverview(
              client: client,
              onSelected: (_) {},
              onNewConsole: () {},
            ),
          ),
        ),
      );
      await tester.tap(find.byKey(const ValueKey('Show all')));
      await tester.pumpAndSettle();
      for (final (id, status) in [
        ('one', 'Ready'),
        ('two', 'Needs you'),
        ('three', 'Failed'),
        ('four', 'Working'),
        ('five', 'Ended'),
        ('six', 'Working'),
        ('seven', 'Open'),
      ]) {
        final card = find.byKey(ValueKey('console-card-$id'));
        await tester.scrollUntilVisible(card, 200);
        expect(
          find.descendant(of: card, matching: find.text('Console $id')),
          findsOneWidget,
        );
        final statusText = find.descendant(
          of: card,
          matching: find.text(status),
        );
        expect(statusText, findsOneWidget);
        expect(tester.widget<Text>(statusText).style!.color, isNotNull);
        expect(
          find.descendant(of: card, matching: find.byType(AgentMark)),
          findsOneWidget,
        );
        expect(
          find.descendant(of: card, matching: find.text('Paddock')),
          findsOneWidget,
        );
        expect(
          tester
              .widget<CircleAvatar>(
                find.descendant(of: card, matching: find.byType(CircleAvatar)),
              )
              .backgroundColor,
          const Color(0xff74c69a),
        );
      }
      await tester.scrollUntilVisible(
        find.byKey(const ValueKey('console-card-one')),
        -300,
      );
      expect(find.text('Test model, Work account'), findsOneWidget);
      // The last line of an agent is its status bar.
      expect(find.text('gpt-5.2-codex default'), findsNothing);
      expect(find.text('Last cached output'), findsOneWidget);
      expect(client.calls, isEmpty);
    },
  );

  testWidgets(
    'filter counts include errors and attention and default to Needs you',
    (tester) async {
      viewport(tester, const Size(360, 800));
      final client = consoles();
      addTearDown(client.dispose);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ConsoleOverview(
              client: client,
              onSelected: (_) {},
              onNewConsole: () {},
            ),
          ),
        ),
      );
      expect(counted('all', 7), findsOneWidget);
      expect(counted('needsYou', 2), findsOneWidget);
      expect(counted('working', 2), findsOneWidget);
      expect(counted('ready', 1), findsOneWidget);
      expect(
        'Show ${chosen(tester)}',
        'Show needsYou',
      );
      expect(find.byKey(const ValueKey('console-card-two')), findsOneWidget);
      expect(find.byKey(const ValueKey('console-card-three')), findsOneWidget);
      expect(find.byKey(const ValueKey('console-card-one')), findsNothing);
      for (final (filter, id) in [('working', 'four'), ('ready', 'one')]) {
        await tester.tap(find.byKey(ValueKey('Show $filter')));
        await tester.pumpAndSettle();
        expect(find.byKey(ValueKey('console-card-$id')), findsOneWidget);
        expect(find.byKey(const ValueKey('console-card-two')), findsNothing);
      }
    },
  );

  testWidgets(
    'no selected console lands on overview with All selected when none need attention',
    (tester) async {
      viewport(tester, const Size(360, 800));
      final client = FakeDock()..selected = '';
      addTearDown(client.dispose);
      await tester.pumpWidget(DockApp(client: client));
      expect(find.byType(ConsoleOverview), findsOneWidget);
      expect(
        'Show ${chosen(tester)}',
        'Show all',
      );
      await tester.tap(find.byKey(const ValueKey('console-card-one')));
      await tester.pumpAndSettle();
      expect(client.selected, 'one');
      expect(find.byType(TerminalViewport), findsOneWidget);
    },
  );

  for (final size in [const Size(360, 800), const Size(1024, 768)]) {
    testWidgets('overview retains each draft and reading position at $size', (
      tester,
    ) async {
      viewport(tester, size);
      final tablet = size.shortestSide >= 600;
      final client = consoles();
      addTearDown(client.dispose);
      client.screens['one']!.terminal.write(
        List.generate(200, (i) => 'History $i\r\n').join(),
      );
      client.screens['two']!.terminal.write(
        List.generate(200, (i) => 'Other history $i\r\n').join(),
      );
      await tester.pumpWidget(DockApp(client: client));
      await enterChat(tester);
      await tester.enterText(find.byType(TextField).last, 'First draft');
      FocusManager.instance.primaryFocus?.unfocus();
      await tester.pumpAndSettle();
      final reading = find.byKey(const ValueKey('terminal-reading-scroll'));
      await tester.drag(reading, const Offset(0, 180));
      await tester.pumpAndSettle();
      final key = ConsoleDrafts.key(client.activePC, 'one');
      final position = client.drafts.position(key, 'reading');
      expect(position, greaterThanOrEqualTo(0));
      final originalScreen = client.screen;
      final callsBeforeOverview = List<String>.of(client.calls);
      if (!tablet) await showOverview(tester);
      expect(client.calls, callsBeforeOverview);
      expect(
        find.byType(TerminalViewport),
        tablet ? findsOneWidget : findsNothing,
      );
      await tester.tap(find.byKey(const ValueKey('console-card-two')));
      await tester.pumpAndSettle();
      expect(client.selected, 'two');
      await enterChat(tester);
      await tester.enterText(find.byType(TextField).last, 'Second draft');
      FocusManager.instance.primaryFocus?.unfocus();
      await tester.pumpAndSettle();
      await tester.drag(reading, const Offset(0, 260));
      await tester.pumpAndSettle();
      final secondKey = ConsoleDrafts.key(client.activePC, 'two');
      final secondPosition = client.drafts
          .position(secondKey, 'reading')!
          .toDouble();
      expect(secondPosition, greaterThanOrEqualTo(0));
      if (!tablet) await showOverview(tester);
      await tester.tap(find.byKey(const ValueKey('Show ready')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('console-card-one')));
      await tester.pumpAndSettle();
      expect(identical(client.screen, originalScreen), isTrue);
      expect(
        client.drafts.position(key, 'reading'),
        closeTo(position!.toDouble(), 1),
      );
      final restoredScroll = tester
          .state<ScrollableState>(
            find
                .descendant(of: reading, matching: find.byType(Scrollable))
                .first,
          )
          .position;
      expect(restoredScroll.pixels, closeTo(position.toDouble(), 1));
      await enterChat(tester);
      expect(
        tester.widget<TextField>(find.byType(TextField).last).controller!.text,
        'First draft',
      );
      if (!tablet) await showOverview(tester);
      await tester.tap(find.byKey(const ValueKey('Show needsYou')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('console-card-two')));
      await tester.pumpAndSettle();
      final secondScroll = tester
          .state<ScrollableState>(
            find
                .descendant(of: reading, matching: find.byType(Scrollable))
                .first,
          )
          .position;
      expect(secondScroll.pixels, closeTo(secondPosition, 1));
      await enterChat(tester);
      expect(
        tester.widget<TextField>(find.byType(TextField).last).controller!.text,
        'Second draft',
      );
      expect(
        client.drafts.position(secondKey, 'reading'),
        closeTo(secondPosition, 1),
      );
      expect(client.inputs, isEmpty);
      expect(
        client.calls.where((call) => call.startsWith('console.')),
        isEmpty,
      );
    });
  }

  for (final size in [const Size(1024, 768), const Size(360, 800)]) {
    testWidgets('console layout at $size', (tester) async {
      viewport(tester, size);
      final client = consoles();
      addTearDown(client.dispose);
      await tester.pumpWidget(DockApp(client: client));
      final tablet = size.shortestSide >= 600;
      expect(
        find.byType(ConsoleOverview),
        tablet ? findsOneWidget : findsNothing,
      );
      expect(find.byType(TerminalViewport), findsOneWidget);
      if (tablet) {
        expect(
          tester.getRect(find.byType(ConsoleOverview)).right,
          lessThanOrEqualTo(tester.getRect(find.byType(TerminalViewport)).left),
        );
        await tester.tap(find.byKey(const ValueKey('console-card-two')));
        await tester.pumpAndSettle();
        expect(client.selected, 'two');
        expect(find.byType(ConsoleOverview), findsOneWidget);
        expect(find.byType(TerminalViewport), findsOneWidget);
      } else {
        await showOverview(tester);
        expect(find.byType(ConsoleOverview), findsOneWidget);
        expect(find.byType(TerminalViewport), findsNothing);
      }
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('320 px overview wraps large text without overflow', (
    tester,
  ) async {
    viewport(tester, const Size(320, 800));
    final client = consoles();
    addTearDown(client.dispose);
    client.state['sessions'][1]['name'] =
        'A console with a long descriptive name';
    await tester.pumpWidget(
      MaterialApp(
        home: MediaQuery(
          data: const MediaQueryData(
            size: Size(320, 800),
            textScaler: TextScaler.linear(2),
            disableAnimations: true,
          ),
          child: Scaffold(
            body: ConsoleOverview(
              client: client,
              onSelected: (_) {},
              onNewConsole: () {},
            ),
          ),
        ),
      ),
    );
    for (final filter in ConsoleFilter.values) {
      await tester.tap(find.byKey(ValueKey('Show ${filter.name}')));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    }
  });

  testWidgets('320 px app navigation and overview support large text', (
    tester,
  ) async {
    viewport(tester, const Size(320, 800));
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    final client = consoles();
    addTearDown(client.dispose);
    await tester.pumpWidget(DockApp(client: client));
    await showOverview(tester);
    expect(counted('needsYou', 2), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.tap(find.byKey(const ValueKey('console-card-two')));
    await tester.pumpAndSettle();
    expect(client.selected, 'two');
    expect(tester.takeException(), isNull);
  });

  testWidgets('workers stand below the console that started them', (tester) async {
    viewport(tester, const Size(360, 1600));
    final client = consoles();
    addTearDown(client.dispose);
    Map<String, dynamic> worker(String id, String task, String state) => {
      'id': id, 'consoleKey': id, 'name': 'Task of $id', 'provider': 'codex', 'state': state,
      'purpose': 'worker', 'taskId': task, 'modelName': 'gpt-6', 'projectId': r'C:\Projects\harbour',
    };
    client.state['sessions'] = [...client.sessions, worker('w1', 't1', 'active'), worker('w2', 't2', 'open'), worker('w3', 't1', 'needs-you')];
    client.state['tasks'] = [{'id': 't1', 'startedBy': 'one'}, {'id': 't2'}];
    String? opened;
    await tester.pumpWidget(MaterialApp(home: Scaffold(
      body: ConsoleOverview(client: client, onSelected: (id) => opened = id, onNewConsole: () {}),
    )));
    await tester.pumpAndSettle();
    // A worker counts like a console.
    expect(counted('all', 10), findsOneWidget);
    expect(counted('working', 3), findsOneWidget);
    expect(counted('needsYou', 3), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('Show all')));
    await tester.pumpAndSettle();
    double top(String id) => tester.getTopLeft(find.byKey(ValueKey('console-card-$id'))).dy;
    expect(top('w1'), allOf(greaterThan(top('one')), lessThan(top('two'))));
    expect(top('w3'), allOf(greaterThan(top('w1')), lessThan(top('two'))));
    // Nobody is known who started this one.
    expect(find.text('Workers'), findsOneWidget);
    expect(top('w2'), greaterThan(top('seven')));
    expect(find.text('Worker, gpt-6'), findsNWidgets(3));
    expect(find.text('harbour'), findsNWidgets(3));
    expect(find.text('Waiting'), findsOneWidget);
    expect(find.byIcon(Icons.smart_toy), findsNWidgets(3));
    expect(find.byType(SessionMark), findsNWidgets(10));
    await tester.tap(find.byKey(const ValueKey('console-card-w1')));
    expect(opened, 'w1');
    // Its console is not among the working ones, so the worker names it.
    await tester.tap(find.byKey(const ValueKey('Show working')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('console-card-one')), findsNothing);
    expect(find.text('Worker for Console one, gpt-6'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('the robot stays on the logo in the title bar', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: Center(child: SizedBox(
      width: 56, height: 64, child: SessionMark({'provider': 'codex', 'taskId': 't1'}, size: 24),
    ))));
    final logo = tester.getRect(find.byType(AgentMark)), robot = tester.getRect(find.byIcon(Icons.smart_toy));
    expect(logo.size, const Size(24, 24));
    expect(logo.contains(robot.topLeft), isTrue);
  });
}
