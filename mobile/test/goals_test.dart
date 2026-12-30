import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/features/goals/goal_round_card.dart';
import 'package:agent_dock_mobile/features/previews/preview_picture.dart';
import 'package:agent_dock_mobile/main.dart';

import 'console_chat_test.dart' show fonts;
import 'widget_test.dart' show FakeDock;

const capture = bool.fromEnvironment('CAPTURE_GOALS');
const _pixel =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const wish = 'People can save recipes as favourites.';
List<Map<String, dynamic>> pictures(List<String> ids) => [for (final id in ids) {'id': id, 'ratio': .462}];

/// The list, as far as it is true.
List<Map<String, dynamic>> points([Map<String, Map<String, dynamic>> found = const {}]) => [
  for (final (id, check, text) in const [
    ('p1', 'try', 'The star saves a recipe'),
    ('p2', 'try', 'It is still saved after a restart'),
    ('p3', 'try', 'Favourites have their own page'),
    ('p4', 'look', 'It fits small phones, light and dark'),
    ('p5', 'test', 'Everything old still works'),
    ('p6', 'you', 'You like how it looks'),
  ])
    {'id': id, 'text': text, 'check': check, if (check == 'test') 'command': 'npm test', 'status': 'wait', 'note': '', 'pictures': [], ...?found[id]},
];
final half = points({
  'p1': {'status': 'ok', 'note': 'I pressed the star of Pancakes and it filled.', 'pictures': pictures(['on'])},
  'p2': {'status': 'bad', 'note': 'The star was empty after a restart.', 'pictures': pictures(['on', 'off'])},
  'p3': {'status': 'ok', 'pictures': pictures(['page'])},
  'p5': {'status': 'ok'},
});
final all = points({
  for (final id in ['p1', 'p2']) id: {'status': 'ok', 'pictures': pictures(['on'])},
  'p3': {'status': 'ok', 'pictures': pictures(['page'])},
  'p4': {'status': 'ok', 'pictures': pictures(['dark'])},
  'p5': {'status': 'ok'},
});

/// Who can check, best first.
const checkers = [
  {'id': 'codex:default', 'label': 'Codex', 'provider': 'codex'},
  {'id': 'second', 'label': 'Antigravity (Second account)', 'provider': 'antigravity'},
  {'id': 'local', 'label': 'Qwen3.8-Flash-Next-125B-Q2 (local)', 'provider': 'opencode'},
];

/// One point after the other, as with a model on the PC: the fourth has its turn.
final steps = [
  for (final point in half) {...point, if (point['status'] != 'wait') 'wrote': 'src/favourites.js keeps them in one file.\nRun: npm test -- favourites'},
];
String task(String text) => 'Your task in this chat:\n$text\n\nIt is one part of this request:\n\n$wish\n\nHow this works:\n- Save each check as a test file.';

class GoalDock extends FakeDock {
  GoalDock() {
    state['capabilities'] = ['console.chat.v2', 'console.goals'];
    state['goals'] = <Map<String, dynamic>>[];
    (state['sessions'] as List).first.addAll({
      'name': 'Recipe app', 'provider': 'claude', 'consoleKey': 'key', 'launchId': 'l', 'alive': true, 'chat': true, 'keepGoing': true,
      'purpose': 'agent', 'switchMethod': 'resume', 'model': 'claude-opus-5-6', 'modelName': 'Opus 5.6', 'effort': 'medium', 'state': 'open',
    });
  }
  String? refuse;
  List<Map<String, dynamic>> chat = [];
  int cursor = 0;

  void show(String goalState, {String session = 'open', Map<String, dynamic> more = const {}, List<Map<String, dynamic>>? list}) {
    // The PC sends a new state each time.
    final [first as Map<String, dynamic>, ...others] = state['sessions'] as List;
    state = {
      ...state,
      'sessions': [{...first, 'state': session}, ...others],
      'goals': goalState.isEmpty ? [] : [
        {
          'id': 'g', 'consoleKey': 'key', 'text': wish, 'state': goalState, 'minutes': 240, 'round': 4, 'questions': [], 'points': list ?? [],
          'app': {'url': 'http://localhost:5173/', 'start': 'npm run dev'}, 'helper': {'label': 'Codex', 'provider': 'codex'},
          'startedAt': DateTime.now().subtract(const Duration(minutes: 72)).millisecondsSinceEpoch, ...more,
        },
      ],
    };
    notifyListeners();
  }

  @override
  Future<dynamic> request(String method, [Map<String, dynamic> payload = const {}]) async {
    if (method == 'images.preview') {
      final file = File('../.build/goal-app/${payload['id']}.png');
      return {'image': 'data:image/png;base64,${capture ? base64Encode(file.readAsBytesSync()) : _pixel}'};
    }
    if (method == 'console.chat') {
      return {'available': true, 'epoch': 'e${chat.length}', 'cursor': ++cursor, 'reset': true, 'items': chat};
    }
    final value = await super.request(method, payload);
    if (method.startsWith('goals.') && refuse != null) throw StateError(refuse!);
    return value;
  }
}

const questions = {
  'questions': [
    {'question': 'Where should favourites show?', 'options': ['On their own page', 'On top of the recipe list', 'Both']},
    {'question': 'Do favourites stay on this phone only?', 'options': ['Yes, on this phone', 'No, on all my devices']},
  ],
};

void main() {
  setUp(PreviewPicture.clearCache);

  Future<GoalDock> open(WidgetTester tester) async {
    final c = GoalDock();
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    return c;
  }
  // The dots and the spinner never settle.
  Future<void> wait(WidgetTester tester) async {
    for (var i = 0; i < 6; i++) {
      await tester.pump(const Duration(milliseconds: 120));
    }
  }

  testWidgets('one sentence, two taps and the list is agreed', (tester) async {
    final c = await open(tester);
    await tester.tap(find.byKey(const ValueKey('composer-goal')));
    await wait(tester);
    expect(find.text('What should be finished?'), findsOneWidget);
    expect(tester.widget<EditableText>(find.byType(EditableText).last).focusNode.hasFocus, isTrue);
    await tester.enterText(find.byType(TextField).last, wish);
    await tester.pump();

    // A refusal keeps the words and the switch.
    c.refuse = 'This console is already working on something.';
    await tester.tap(find.byTooltip('Send to console'));
    await wait(tester);
    expect(find.text('This console is already working on something.'), findsOneWidget);
    expect(find.text(wish), findsOneWidget);
    c.refuse = null;
    // The message about the refusal goes away by itself.
    await tester.pump(const Duration(seconds: 5));
    await wait(tester);
    await tester.tap(find.byTooltip('Send to console'));
    await wait(tester);
    expect(c.payloads.last, {'consoleId': 'one', 'text': wish});
    expect(c.calls.where((x) => x == 'input'), isEmpty);
    expect(find.text('Message'), findsOneWidget);

    c.show('planning', more: {'helper': null});
    await wait(tester);
    expect(find.text('Writing down when it is finished'), findsOneWidget);
    expect(find.byKey(const ValueKey('composer-goal')), findsNothing);

    c.show('asking', more: questions);
    await wait(tester);
    expect(find.text('Where should favourites show?'), findsOneWidget);
    expect(find.text('1 of 2'), findsOneWidget);
    await tester.tap(find.text('Both'));
    await wait(tester);
    expect(find.text('Do favourites stay on this phone only?'), findsOneWidget);
    await tester.tap(find.byTooltip('Question before'));
    await wait(tester);
    await tester.tap(find.text('Something else'));
    await wait(tester);
    await tester.enterText(find.byType(TextField).last, 'In the menu');
    await tester.pump();
    await tester.tap(find.text('Use this'));
    await wait(tester);
    await tester.tap(find.text('Decide for me'));
    await wait(tester);
    expect(c.payloads.last, {'id': 'g', 'answers': ['In the menu', null]});
  });

  testWidgets('the list is changed, timed and started, and says what will run', (tester) async {
    final c = await open(tester);
    c.show('draft', list: points());
    await wait(tester);
    expect(find.text('npm test'), findsOneWidget);
    expect(find.text('Paddock opens the app with npm run dev'), findsOneWidget);
    await tester.tap(find.text('The star saves a recipe'));
    await wait(tester);
    await tester.enterText(find.byType(TextField).last, 'The star is easy to find');
    await tester.pump();
    await tester.tap(find.text('Save'));
    await wait(tester);
    expect((c.payloads.last['points'] as List).first, {'id': 'p1', 'text': 'The star is easy to find'});
    await tester.tap(find.text('It is still saved after a restart'));
    await wait(tester);
    await tester.tap(find.text('Remove'));
    await wait(tester);
    expect([for (final x in c.payloads.last['points'] as List) x['id']], ['p1', 'p3', 'p4', 'p5', 'p6']);
    await tester.ensureVisible(find.byKey(const ValueKey('goal-time')));
    await tester.tap(find.byKey(const ValueKey('goal-time')));
    await wait(tester);
    await tester.tap(find.text('8 hours'));
    await wait(tester);
    expect(c.payloads.last, {'id': 'g', 'minutes': 480});
    await tester.tap(find.byKey(const ValueKey('goal-start')));
    await wait(tester);
    expect(c.calls.last, 'goals.begin');
    c.show('failed', more: {'reason': 'No account is free for the second agent.'});
    await wait(tester);
    expect(find.text('No account is free for the second agent.'), findsOneWidget);
    await tester.tap(find.text('Try again'));
    await wait(tester);
    expect(c.calls.last, 'goals.retry');
    await tester.tap(find.byTooltip('Close this list'));
    await wait(tester);
    expect(c.calls.last, 'goals.close');
  });

  testWidgets('the bar shows the state and opens the proof', (tester) async {
    final c = await open(tester);
    c.show('working', session: 'active', list: half);
    await wait(tester);
    expect(find.text('3 of 6 are true'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('goal-bar-action')));
    await wait(tester);
    expect(c.calls.last, 'goals.pause');
    c.show('checking', list: half, more: {'stage': 'app'});
    await wait(tester);
    expect(find.text('Trying it in the app'), findsOneWidget);
    c.show('paused', list: half, more: {'reason': '4 hours are over.'});
    await wait(tester);
    expect(find.text('4 hours are over.'), findsOneWidget);
    await tester.tap(find.byTooltip('Go on'));
    await wait(tester);
    expect(c.calls.last, 'goals.resume');

    c.show('yours', list: all);
    await wait(tester);
    await tester.tap(find.text('Ready for you to look at'));
    await wait(tester);
    expect(find.text('Round 4, 1 h 12 min'), findsOneWidget);
    await tester.ensureVisible(find.byKey(const ValueKey('goal-proof-p1')));
    await wait(tester);
    await tester.tap(find.byKey(const ValueKey('goal-proof-p1')));
    await wait(tester);
    expect(find.text('Paddock tries it'), findsOneWidget);
    await tester.tapAt(const Offset(200, 20));
    await wait(tester);
    await tester.tap(find.text('Change'));
    await wait(tester);
    await tester.enterText(find.byType(TextField).last, 'The star is too small');
    await tester.pump();
    await tester.tap(find.text('Send'));
    await wait(tester);
    expect(c.payloads.last, {'id': 'g', 'text': 'The star is too small'});
    await tester.tap(find.text('Looks right'));
    await wait(tester);
    expect(c.calls.last, 'goals.approve');
    c.show('done', list: all);
    await wait(tester);
    await tester.tap(find.text('End'));
    await wait(tester);
    expect(c.calls.last, 'goals.close');
    expect(find.text('Keep going'), findsNothing);
  });

  testWidgets('who checks is chosen in the list and while it works, and a PC without the choice shows none', (tester) async {
    final c = await open(tester);
    final row = find.byKey(const ValueKey('goal-checker'));
    c.show('draft', list: points());
    await wait(tester);
    expect(row, findsNothing);

    c.show('draft', list: points(), more: {'checker': '', 'checkers': checkers});
    await wait(tester);
    await tester.scrollUntilVisible(row, 200, scrollable: find.byType(Scrollable).last);
    expect(find.descendant(of: row, matching: find.text('Any agent')), findsOneWidget);
    await tester.tap(row);
    await wait(tester);
    await tester.tap(find.text('Codex').last);
    await wait(tester);
    expect(c.calls.last, 'goals.checker');
    expect(c.payloads.last, {'id': 'g', 'checker': 'codex:default'});

    c.show('working', session: 'active', list: half, more: {'checker': 'codex:default', 'checkers': checkers});
    await wait(tester);
    await tester.tap(find.byKey(const ValueKey('goal-bar')));
    await wait(tester);
    await tester.scrollUntilVisible(row, 200, scrollable: find.byType(Scrollable).last);
    expect(find.descendant(of: row, matching: find.text('Codex')), findsOneWidget);
    // The one that is chosen already changes nothing, and the way back is there too.
    final before = c.calls.length;
    await tester.tap(row);
    await wait(tester);
    await tester.tap(find.widgetWithText(ListTile, 'Codex'));
    await wait(tester);
    expect(c.calls.skip(before).where((call) => call == 'goals.checker'), isEmpty);
    await tester.tap(row);
    await wait(tester);
    await tester.tap(find.widgetWithText(ListTile, 'Any agent'));
    await wait(tester);
    expect(c.payloads.last, {'id': 'g', 'checker': ''});
  });

  testWidgets('a console or PC that cannot do it has no button', (tester) async {
    final c = await open(tester);
    expect(find.byKey(const ValueKey('composer-goal')), findsOneWidget);
    (c.state['sessions'] as List).first['keepGoing'] = false;
    c.show('');
    await wait(tester);
    expect(find.byKey(const ValueKey('composer-goal')), findsNothing);
  });

  testWidgets('a check is a card in the chat, and the rules for the agent stay out', (tester) async {
    final c = GoalDock()..chat = chat;
    addTearDown(c.dispose);
    c.show('working', session: 'active', list: half);
    await tester.pumpWidget(DockApp(client: c));
    await wait(tester);
    expect(find.byType(GoalRoundCard), findsOneWidget);
    expect(find.text('The star was empty after a restart.'), findsOneWidget);
    expect(find.textContaining('Neither of us'), findsNothing);
    expect(find.textContaining('True so far'), findsNothing);
  });

  testWidgets('with one point at a time the bar names it, and a point has the notes of the agent', (tester) async {
    // Tall enough for the whole chat.
    tester.view.physicalSize = const Size(393, 1100);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final names = tester.ensureSemantics();
    final c = GoalDock()
      ..chat = [
        {'id': 'u1', 'n': 1, 'kind': 'user', 'text': task('Favourites have their own page')},
        {'id': 'a1', 'n': 2, 'kind': 'assistant', 'text': 'It is there.'},
        {'id': 'u2', 'n': 3, 'kind': 'user', 'text': 'The time for this task is over. Save what you have now.'},
        {'id': 'a2', 'n': 4, 'kind': 'assistant', 'text': 'Saved.'},
        {'id': 'u3', 'n': 5, 'kind': 'user', 'text': task('It fits small phones, light and dark')},
      ];
    addTearDown(c.dispose);
    c.show('working', session: 'active', list: steps, more: {'now': 'p4'});
    await tester.pumpWidget(DockApp(client: c));
    await wait(tester);
    expect(find.byType(GoalTaskCard), findsNWidgets(3));
    expect(find.text('Favourites have their own page'), findsOneWidget);
    expect(find.text('The time for this task is over.'), findsOneWidget);
    expect(find.text('It fits small phones, light and dark'), findsNWidgets(2), reason: 'the bar and the newest task');
    expect(find.textContaining('one part of this request'), findsNothing);
    expect(find.bySemanticsLabel(RegExp('3 of 6 are true')), findsOneWidget, reason: 'the short bars say it aloud');

    await tester.tap(find.byKey(const ValueKey('goal-bar')));
    await wait(tester);
    expect(find.text('3 of 6 are true'), findsOneWidget);
    await tester.scrollUntilVisible(find.byKey(const ValueKey('goal-row-p4')), 200, scrollable: find.byType(Scrollable).last);
    expect(find.bySemanticsLabel(RegExp('Working on this now')), findsOneWidget);
    await tester.scrollUntilVisible(find.byKey(const ValueKey('goal-row-p5')), 200, scrollable: find.byType(Scrollable).last);
    await tester.tap(find.byKey(const ValueKey('goal-row-p5')));
    await wait(tester);
    expect(find.text('Notes of the agent'), findsOneWidget);
    expect(find.textContaining('npm test -- favourites'), findsOneWidget);
    names.dispose();

    // While it is checked, the point is not in work.
    await tester.tapAt(const Offset(200, 20));
    await wait(tester);
    c.show('checking', list: steps, more: {'now': 'p4', 'stage': 'code'});
    await wait(tester);
    expect(find.text('Reading the code'), findsWidgets);
  });

  testWidgets('keys reach every control of the setup', (tester) async {
    final c = await open(tester);
    c.show('asking', more: questions);
    await wait(tester);
    FocusManager.instance.highlightStrategy = FocusHighlightStrategy.alwaysTraditional;
    addTearDown(() => FocusManager.instance.highlightStrategy = FocusHighlightStrategy.automatic);
    await tester.tap(find.text('Both'));
    await wait(tester);
    // The question that was answered is gone, so the first answer of the next one has the focus.
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await wait(tester);
    expect(c.payloads.last, {'id': 'g', 'answers': ['Both', 'Yes, on this phone']});
  });

  for (final (name, size, scale) in [
    ('phone', const Size(393, 852), 1.0),
    ('small', const Size(320, 640), 1.6),
    ('side', const Size(852, 393), 1.0),
    ('tablet', const Size(900, 1200), 1.0),
  ]) {
    testWidgets('every state fits at $name', (tester) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      if (capture) await fonts(tester);
      final c = GoalDock()..chat = chat;
      addTearDown(c.dispose);
      final boundary = GlobalKey();
      await tester.pumpWidget(RepaintBoundary(key: boundary, child: DockApp(client: c)));
      await wait(tester);
      Future<void> shot(String step) async {
        // Reading a picture and decoding it each need real time.
        for (var i = 0; i < (capture ? 3 : 1); i++) {
          await tester.runAsync(() => Future<void>.delayed(Duration(milliseconds: capture ? 150 : 0)));
          await wait(tester);
        }
        expect(tester.takeException(), isNull, reason: step);
        if (!capture) return;
        await tester.runAsync(() async {
          final image = await (boundary.currentContext!.findRenderObject()! as RenderRepaintBoundary).toImage();
          final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
          final file = File('../verification/goals/$name-$step.png')..parent.createSync(recursive: true);
          file.writeAsBytesSync(bytes!.buffer.asUint8List());
          image.dispose();
        });
      }

      await tester.tap(find.byKey(const ValueKey('composer-goal')));
      await shot('1-on');
      await tester.enterText(find.byType(TextField).last, wish);
      await tester.pump();
      await tester.tap(find.byTooltip('Send to console'));
      await shot('1-sent');
      c.show('planning', more: {'helper': {'label': 'Codex', 'provider': 'codex'}});
      await shot('1-writes');
      c.show('asking', more: questions);
      await shot('2-asking');
      c.show('draft', list: points(), more: {'checker': '', 'checkers': checkers});
      await shot('3-list');
      c.show('working', session: 'active', list: half);
      await shot('4-working');
      await tester.tap(find.byKey(const ValueKey('goal-bar')));
      await shot('5-page');
      c.show('yours', list: all);
      await shot('6-yours');
      c.show('working', session: 'active', list: steps, more: {'now': 'p4', 'checker': 'local', 'checkers': checkers});
      await shot('6-steps');
      await tester.scrollUntilVisible(find.byKey(const ValueKey('goal-checker')), 200, scrollable: find.byType(Scrollable).last);
      await shot('6-checker');
      await tester.tap(find.byKey(const ValueKey('goal-checker')));
      await shot('6-choices');
      await tester.tapAt(const Offset(20, 20));
      await wait(tester);
      final rows = find.byKey(const ValueKey('goal-row-p6'));
      await tester.scrollUntilVisible(rows, 200, scrollable: find.byType(Scrollable).last);
      await shot('7-end');
      await tester.tap(find.byKey(const ValueKey('goal-row-p5')));
      await shot('8-notes');
      c.chat = [
        {'id': 'u1', 'n': 1, 'kind': 'user', 'text': task('Favourites have their own page')},
        {'id': 'a1', 'n': 2, 'kind': 'assistant', 'text': 'The page is there. `src/favourites.js` keeps them in one file.'},
        {'id': 'u3', 'n': 5, 'kind': 'user', 'text': task('It fits small phones, light and dark')},
      ];
      await tester.tapAt(const Offset(20, 20));
      await wait(tester);
      await tester.tap(find.byTooltip('Back'));
      c.show('checking', list: steps, more: {'now': 'p3'});
      await wait(tester);
      c.show('working', session: 'active', list: steps, more: {'now': 'p4'});
      // The chat is read again a moment after the console changed.
      await tester.pump(const Duration(seconds: 3));
      await wait(tester);
      await shot('9-tasks');
    });
  }
}

const chat = [
  {'id': 'a', 'n': 1, 'kind': 'user', 'text': 'People can save recipes as favourites.\n\nIt is finished when all of this is true:\n1. The star saves a recipe\n2. It is still saved after a restart\n\nPaddock checks this list each time you stop, and a second agent tries it for itself. Neither of us takes your word for it.'},
  {'id': 'b', 'n': 2, 'kind': 'assistant', 'text': 'The star works, and every old test passes.'},
  {'id': 'c', 'n': 3, 'kind': 'user', 'text': 'Paddock checked the work. Not true yet:\n- It is still saved after a restart: The star was empty after a restart.\n\nTrue so far: 3 of 6. Find the cause, fix it and go on.'},
  {'id': 'd', 'n': 4, 'kind': 'assistant', 'text': 'The star was only kept in memory. I write it to the recipe file now.'},
];
