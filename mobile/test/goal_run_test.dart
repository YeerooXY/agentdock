import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/features/goals/changed_lines.dart';
import 'package:agent_dock_mobile/features/previews/preview_picture.dart';
import 'package:agent_dock_mobile/main.dart';

import 'console_chat_test.dart' show fonts;
import 'goals_test.dart' show GoalDock, half, points, steps;

const capture = bool.fromEnvironment('CAPTURE_GOALS');
const _pixel =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

final files = [
  {'file': 'src/favourites.js', 'kind': 'added', 'added': 9, 'removed': 0},
  {'file': 'src/recipe-list.js', 'kind': 'changed', 'added': 3, 'removed': 2},
  {'file': 'src/pages/favourites-page.js', 'was': 'src/pages/saved.js', 'kind': 'renamed', 'added': 14, 'removed': 6},
  {'file': 'tests/favourites.test.js', 'kind': 'added', 'added': 412, 'removed': 0},
  {'file': 'public/star.png', 'kind': 'changed', 'binary': true},
  {'file': '.env', 'kind': 'changed', 'why': 'private'},
  {'file': 'docs/how-favourites-are-kept-and-why-they-survive-a-restart.md', 'kind': 'added', 'added': 38, 'removed': 0},
  {'file': 'src/old/bookmark.js', 'kind': 'removed', 'added': 0, 'removed': 57},
];
const lines = [
  '@@ -1,4 +1,5 @@', " import { loadRecipes } from './recipes.js';", " import { showRecipe } from './recipe-page.js';", "+import { favourites, toggleFavourite } from './favourites.js';", ' ', " const list = document.querySelector('#recipes');",
  '@@ -25,5 +26,6 @@ export async function drawList() {', '   const recipes = await loadRecipes();', '-  list.replaceChildren(...recipes.map(drawRecipe));', '-  list.hidden = false;',
  '+  list.replaceChildren(...[...recipes].sort((a, b) => favourites.has(b.id) - favourites.has(a.id)).map(drawRecipe));', '+  list.hidden = true;', ' }',
];

/// A PC that keeps the changed files of a run.
class RunDock extends GoalDock {
  RunDock() {
    state['capabilities'] = [...state['capabilities'] as List, 'console.goals.v2'];
  }
  Map<String, dynamic>? answer;

  @override
  Future<dynamic> request(String method, [Map<String, dynamic> payload = const {}]) async {
    final value = await super.request(method, payload);
    final now = DateTime.now().millisecondsSinceEpoch;
    if (method == 'goals.files') {
      return {
        'round': payload['round'],
        'rounds': [
          {'round': 3, 'from': now - 600000, 'until': null},
          {'round': 2, 'from': now - 1800000, 'until': now - 600000, 'point': 'p2'},
          {'round': 1, 'from': now - 3600000, 'until': now - 1800000},
        ],
        'files': payload['round'] == 1 ? [] : files,
        'more': 0,
        'shared': payload['round'] == null,
      };
    }
    if (method == 'goals.file') {
      final file = files.firstWhere((item) => item['file'] == payload['file']);
      if (file['why'] != null) return file;
      if (file['binary'] == true) return {...file, 'picture': true, 'before': 'data:image/png;base64,$_pixel', 'after': 'data:image/png;base64,$_pixel'};
      return {...file, 'lines': lines, 'more': file['added'] == 412 ? 90 : 0};
    }
    return value;
  }

  static int ago(int minutes) => DateTime.now().subtract(Duration(minutes: minutes)).millisecondsSinceEpoch;
  static Map<String, dynamic> run(Map<String, dynamic> more) => {
    'stopAt': ago(-168),
    'changes': {'files': 8, 'added': 476, 'removed': 65},
    ...more,
  };
}

void main() {
  setUp(PreviewPicture.clearCache);
  // The dots and the spinner never settle.
  Future<void> wait(WidgetTester tester) async {
    for (var i = 0; i < 6; i++) {
      await tester.pump(const Duration(milliseconds: 120));
    }
  }

  Future<RunDock> open(WidgetTester tester) async {
    final c = RunDock();
    addTearDown(c.dispose);
    await tester.pumpWidget(DockApp(client: c));
    await tester.pumpAndSettle();
    return c;
  }

  Finder row(String key) => find.byKey(ValueKey(key));
  Future<void> openPage(WidgetTester tester) async {
    await tester.tap(row('goal-bar'));
    await wait(tester);
  }

  test('the lines are counted, and only lines that were altered mark their words', () {
    final read = readChangedLines(lines);
    expect([for (final line in read) '${line.sign}${line.number}'], ['@1', ' 1', ' 2', '+3', ' 4', ' 5', '@26', ' 26', '-26', '-27', '+27', '+28', ' 29']);
    expect(read[6].text, 'export async function drawList() {');
    expect(read[3].words, isNull, reason: 'a new line has nothing to compare with');
    expect([read[9].words!.textInside(read[9].text), read[11].words!.textInside(read[11].text)], ['false', 'true']);
    expect(readChangedLines(['@@ -1 +1 @@', '-one', '+quite another line']).last.words, isNull);
    expect(readChangedLines(['@@ -1 +1 @@', '-the same line', '+the same line too']).last.words, const TextRange(start: 13, end: 17));
    expect(readChangedLines([]), isEmpty);
  });

  testWidgets('the time takes every length on one slider, before the start and while it works', (tester) async {
    final c = await open(tester);
    c.show('draft', list: points(), more: {'startedAt': null});
    await wait(tester);
    await tester.ensureVisible(row('goal-time'));
    expect(find.descendant(of: row('goal-time'), matching: find.textContaining(RegExp(r'^4 hours, until \d'))), findsOneWidget);
    await tester.tap(row('goal-time'));
    await wait(tester);
    final slider = tester.getRect(row('goal-time-slider'));
    final hand = await tester.startGesture(slider.center);
    await hand.moveTo(slider.centerRight);
    await tester.pump();
    expect(find.text('No limit'), findsNWidgets(2), reason: 'the words follow the finger');
    expect(c.calls, isNot(contains('goals.time')), reason: 'and nothing is saved below it');
    await hand.up();
    await tester.pump(const Duration(milliseconds: 500));
    expect(c.payloads.last, {'id': 'g', 'minutes': 0});
    // A choice right before the sheet closes counts as well.
    await tester.tapAt(slider.centerLeft + const Offset(10, 0));
    await tester.pump();
    await tester.tapAt(const Offset(200, 20));
    await wait(tester);
    expect(c.calls.where((call) => call == 'goals.time'), hasLength(2));
    expect(c.payloads.last['minutes'], 30);

    c.show('working', session: 'active', list: half, more: RunDock.run({}));
    await wait(tester);
    await openPage(tester);
    await tester.scrollUntilVisible(row('goal-time'), 200, scrollable: find.byType(Scrollable).last);
    expect(find.descendant(of: row('goal-time'), matching: find.textContaining(RegExp(r'^2 h 48 min, until \d'))), findsOneWidget);
    await tester.tap(row('goal-time'));
    await wait(tester);
    // Several steps of the keys are one choice.
    FocusManager.instance.highlightStrategy = FocusHighlightStrategy.alwaysTraditional;
    addTearDown(() => FocusManager.instance.highlightStrategy = FocusHighlightStrategy.automatic);
    await tester.sendKeyEvent(LogicalKeyboardKey.tab);
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowRight);
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowRight);
    await tester.pump(const Duration(milliseconds: 500));
    expect(c.calls.where((call) => call == 'goals.time'), hasLength(3));
    expect(c.payloads.last['minutes'], 300);
    await tester.tapAt(const Offset(200, 20));
    await wait(tester);
    c.show('paused', list: half, more: RunDock.run({'stopAt': null, 'left': 131 * 60000, 'endedAt': RunDock.ago(48)}));
    await wait(tester);
    expect(find.text('2 h 11 min'), findsOneWidget, reason: 'nothing ends while it is paused');
  });

  testWidgets('the last sign of life is always there, and a silence stands out', (tester) async {
    final c = await open(tester);
    void show(Map<String, dynamic> pulse, [Map<String, dynamic> more = const {}]) => c.show('working', session: 'active', list: half, more: RunDock.run({'pulse': pulse, ...more}));
    show({'at': RunDock.ago(0), 'model': {'state': 'reading', 'read': 34210, 'total': 80400}});
    await wait(tester);
    await openPage(tester);
    expect(find.text('Active just now'), findsOneWidget);
    expect(find.text('Reads the chat, 34,210 of 80,400 tokens'), findsOneWidget);
    show({'at': RunDock.ago(3), 'step': {'name': 'Bash', 'summary': 'npm test', 'since': RunDock.ago(3)}});
    await wait(tester);
    expect(find.text('Active 3 min ago'), findsOneWidget);
    expect(find.text('npm test, 3 min'), findsOneWidget);
    show({'at': RunDock.ago(17), 'quiet': true}, {'stuck': {'at': RunDock.ago(40), 'times': 1}});
    await wait(tester);
    expect(find.textContaining('Nothing new since'), findsOneWidget);
    expect(find.textContaining(RegExp(r'^It got stuck at .*\. Paddock sent the task again\.$')), findsOneWidget);
    await tester.tap(find.byTooltip('Back'));
    await wait(tester);
    expect(find.descendant(of: row('goal-bar'), matching: find.textContaining('Nothing new since')), findsOneWidget, reason: 'the bar says it too');
    c.show('waiting', list: half, more: RunDock.run({'reason': 'The model on this PC does not answer.'}));
    await wait(tester);
    await openPage(tester);
    expect(find.text('Waiting for the model on this PC'), findsOneWidget);
    expect(find.text('It goes on by itself once the model answers.'), findsOneWidget);
  });

  testWidgets('the changed files of a run open one after the other', (tester) async {
    tester.view.physicalSize = const Size(393, 1100);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final c = await open(tester);
    c.show('working', session: 'active', list: half, more: RunDock.run({}));
    await wait(tester);
    await openPage(tester);
    expect(c.calls.last, 'goals.files', reason: 'the page asks what has changed by now');
    expect(find.text('8 changed files'), findsOneWidget);
    await tester.tap(row('goal-files'));
    await wait(tester);
    expect(find.text('recipe-list.js'), findsOneWidget);
    expect(find.textContaining('Another console worked in this folder'), findsOneWidget);
    await tester.tap(row('goal-round'));
    await wait(tester);
    expect(find.textContaining('Round 2: It is still saved after a restart, '), findsOneWidget);
    await tester.tap(find.textContaining('Round 1, '));
    await wait(tester);
    expect(c.payloads.last, {'id': 'g', 'round': 1});
    expect(find.text('This round changed no files.'), findsOneWidget);
    await tester.tap(row('goal-round'));
    await wait(tester);
    await tester.tap(find.text('Since the start'));
    await wait(tester);
    await tester.tap(find.text('recipe-list.js'));
    await wait(tester);
    expect(find.text('2 of 8'), findsOneWidget);
    expect(find.text('src/recipe-list.js'), findsOneWidget);
    expect(find.byType(ChangedLineRow), findsNWidgets(12), reason: 'the first part needs no line above it');
    expect(c.payloads.last, {'id': 'g', 'file': 'src/recipe-list.js'});
    await tester.fling(find.byType(PageView), const Offset(-300, 0), 1200);
    await wait(tester);
    expect(find.text('3 of 8'), findsOneWidget);
    expect(find.text('src/pages/saved.js is now src/pages/favourites-page.js'), findsOneWidget);
    for (var i = 0; i < 3; i++) {
      await tester.tap(find.byTooltip('Next file'));
      await wait(tester);
    }
    expect(find.textContaining('can hold keys or passwords'), findsOneWidget);
    await tester.tap(find.byTooltip('File before'));
    await wait(tester);
    expect(find.byType(Image), findsNWidgets(2), reason: 'a picture before and now');
    await tester.tap(find.byTooltip('Back'));
    await wait(tester);

    // A problem says so and can be tried again.
    c.refuse = 'This folder has too many files to compare.';
    await tester.tap(row('goal-round'));
    await wait(tester);
    await tester.tap(find.textContaining('Round 1, '));
    await wait(tester);
    expect(find.text('This folder has too many files to compare.'), findsOneWidget);
    c.refuse = null;
    await tester.tap(find.text('Try again'));
    await wait(tester);
    expect(find.text('This round changed no files.'), findsOneWidget);
  });

  testWidgets('an older PC keeps its fixed times and shows no files', (tester) async {
    final c = await open(tester);
    (c.state['capabilities'] as List).remove('console.goals.v2');
    c.show('draft', list: points());
    await wait(tester);
    await tester.ensureVisible(row('goal-time'));
    await tester.tap(row('goal-time'));
    await wait(tester);
    await tester.tap(find.text('8 hours'));
    await wait(tester);
    expect(c.payloads.last, {'id': 'g', 'minutes': 480});
    c.show('working', session: 'active', list: half);
    await wait(tester);
    await openPage(tester);
    expect(c.calls, isNot(contains('goals.files')));
    expect(find.textContaining('hanged files'), findsNothing);
    expect(row('goal-time'), findsNothing);
  });

  for (final (name, size, scale) in [
    ('phone', const Size(393, 852), 1.0),
    ('small', const Size(320, 640), 1.6),
    ('side', const Size(852, 393), 1.0),
    ('tablet', const Size(900, 1200), 1.0),
  ]) {
    testWidgets('a run and its files fit at $name', (tester) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      if (capture) await fonts(tester);
      final c = RunDock();
      addTearDown(c.dispose);
      final boundary = GlobalKey();
      await tester.pumpWidget(RepaintBoundary(key: boundary, child: DockApp(client: c)));
      await wait(tester);
      Future<void> shot(String step) async {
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

      c.show('draft', list: points(), more: {'startedAt': null});
      await wait(tester);
      await tester.ensureVisible(row('goal-time'));
      await tester.tap(row('goal-time'));
      await shot('run-1-time');
      await tester.tapAt(const Offset(20, 20));
      c.show('working', session: 'active', list: steps, more: RunDock.run({'now': 'p4', 'pulse': {'at': RunDock.ago(17), 'quiet': true, 'step': {'name': 'Bash', 'summary': 'npm test -- favourites', 'since': RunDock.ago(17)}}, 'stuck': {'at': RunDock.ago(40), 'times': 1}}));
      await shot('run-2-bar');
      await openPage(tester);
      await shot('run-3-quiet');
      c.show('working', session: 'active', list: steps, more: RunDock.run({'now': 'p4', 'pulse': {'at': RunDock.ago(0), 'model': {'state': 'reading', 'read': 34210, 'total': 80400}}}));
      await shot('run-4-alive');
      await tester.scrollUntilVisible(row('goal-files'), 100, scrollable: find.byType(Scrollable).last);
      await tester.ensureVisible(row('goal-files'));
      await wait(tester);
      await tester.tap(row('goal-files'));
      await shot('run-5-files');
      await tester.tap(row('goal-round'));
      await shot('run-6-rounds');
      await tester.tapAt(const Offset(20, 20));
      await wait(tester);
      await tester.scrollUntilVisible(row('goal-file-src/recipe-list.js'), 100, scrollable: find.byType(Scrollable).last);
      await tester.ensureVisible(row('goal-file-src/recipe-list.js'));
      await wait(tester);
      await tester.tap(row('goal-file-src/recipe-list.js'));
      await shot('run-7-lines');
    });
  }
}
