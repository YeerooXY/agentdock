import 'dart:io';

import 'package:agent_dock_mobile/agent_dialog_choice.dart';
import 'package:agent_dock_mobile/agent_dialog_parser.dart';
import 'package:agent_dock_mobile/agent_dialog_panel.dart';
import 'package:agent_dock_mobile/agent_question.dart';
import 'package:agent_dock_mobile/agent_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:xterm/xterm.dart';

import 'agent_menu_test.dart' show paint;
import 'widget_test.dart' show FakeDock;

/// Screens of Claude Code, with their colors, captured from the CLI.
AgentDialog? screen(String name, {String version = '2.1.353'}) {
  final size = RegExp(r'(\d+)x(\d+)').firstMatch(name)!;
  final terminal = Terminal()
    ..resize(int.parse(size[1]!), int.parse(size[2]!))
    ..write(
      File('test/fixtures/claude-$version/$name.ansi')
          .readAsStringSync()
          .replaceAll('\r', '')
          .replaceAll('\n', '\r\n'),
    );
  return activeAgentDialog(terminal, 'claude');
}

const longLabels = [
  'Keep the current parser and patch only the broken rows (Recommended)',
  'Rewrite the reader so it uses the transcript instead of the screen',
  'Show the terminal only',
  'Ask again later',
];
const longQuestion =
    'How should Paddock handle questions whose options are too long for a phone screen and wrap over several lines?';

AgentQuestion question(String text, {bool multiple = false}) => AgentQuestion(
  text,
  [for (final label in longLabels) (label: label, description: 'About $label')],
  multiple: multiple,
);

void main() {
  group('reads', () {
    test('wrapped labels apart from their descriptions', () {
      for (final (i, name) in [
        'long-46x30--shown',
        'long-46x30--down',
      ].indexed) {
        final d = screen(name)!;
        expect(d.title, longQuestion);
        expect(d.options.map((o) => o.label), [
          ...longLabels,
          'Type something else',
        ]);
        expect(d.options[2].detail, 'Removes the panel.');
        expect(d.options.last.needsText, isTrue);
        expect(d.selected, i);
        expect(d.partial, isFalse);
      }
    });

    // The offer to make auto mode the default, asked once at the start.
    test('answers without numbers whose second row looks like an answer', () {
      const yes = 'Yes, set auto mode as my default permission mode';
      const no = 'No, keep manual mode';
      (AgentDialog, AgentDialog) offer(String size) => (
        screen('default-mode-$size--shown', version: '2.1.358')!,
        screen('default-mode-$size--down', version: '2.1.358')!,
      );
      for (final size in ['60x12', '46x14', '40x16']) {
        final (first, second) = offer(size);
        for (final d in [first, second]) {
          expect(d.options.map((o) => o.label), [yes, no], reason: size);
          expect(d.partial, isFalse, reason: size);
        }
        expect((first.selected, second.selected), (0, 1));
        expect(second.sameAs(first), isTrue);
      }
      // Below ten rows, Claude Code shows only the selected answer.
      for (final size in ['50x9', '46x8']) {
        final (first, second) = offer(size);
        expect(first.options.single.label, yes, reason: size);
        expect(second.options.single.label, no, reason: size);
        expect((first.moreBelow, second.moreBelow), (true, true));
        expect(second.sameAs(first), isTrue);
      }
      final low = screen('default-mode-46x10--shown', version: '2.1.358')!;
      expect(low.options.length, 2);
      expect(low.partial, isFalse, reason: 'only the question is cut off');
      expect(low.cutOff, isTrue);
      expect(offer('60x12').$1.cutOff, isFalse, reason: 'it is all there');
    });

    testWidgets('a question that begins above the screen says so', (
      tester,
    ) async {
      final low = screen('default-mode-46x10--shown', version: '2.1.358')!;
      Future<void> show(String request) => tester.pumpWidget(
        MaterialApp(
          home: AgentDialogTitle(
            low.title,
            request: request,
            cutOff: low.cutOff,
          ),
        ),
      );
      await show('');
      expect(find.textContaining('… injection before'), findsOneWidget);
      await show('npm run publish');
      expect(find.textContaining('…'), findsNothing);
    });

    test('a label over three rows', () {
      const rows = [
        '  Keep it?',
        '',
        '  ❯ Yes, keep the',
        '    current one and',
        '    ask again',
        '    No',
        '',
        '  enter to confirm · esc to cancel',
      ];
      final d = parseAgentScreen(
        AgentScreen(rows, [
          for (final (i, _) in rows.indexed)
            List.filled(22, i > 1 && i < 5 ? 2 : 1),
        ]),
        'claude',
      )!;
      expect(d.options.map((o) => o.label), [
        'Yes, keep the current one and ask again',
        'No',
      ]);
    });

    test('several questions, ticks and the Next row', () {
      final second = screen('flow-46x30--second')!;
      expect(second.title, 'Which size?');
      expect(second.options.map((o) => o.label), [
        'Small',
        'Large',
        'Type something else',
      ]);
      expect(second.tabs.map((t) => t.label), ['Colour', 'Size', 'Extras']);
      expect(second.tabs.map((t) => t.answered), [true, false, false]);
      final ticked = screen('flow-46x30--ticked')!;
      expect(ticked.options.map((o) => o.checked), [
        true, false, false, false, false, null, //
      ]);
      expect(ticked.options.last.label, 'Next');
      expect(ticked.options.last.submit, isTrue);
      final submit = screen('flow-46x30--submit')!;
      expect(submit.selected, 5);
      expect(submit.sameAs(ticked), isTrue);
    });

    test('the answer review', () {
      final d = screen('flow-46x30--review')!;
      expect(d.options.map((o) => o.label), ['Submit answers', 'Cancel']);
      expect(d.title, contains('\nSize: Large\n'));
      expect(d.tabs.every((t) => t.answered), isTrue);
    });

    test('permission prompts with the command they are about', () {
      final d = screen('perm-bash-46x30--shown')!;
      expect(d.title, endsWith('\n\nDo you want to proceed?'));
      expect(d.title, contains('curl https://example.com'));
      expect(d.options[1].label, endsWith('-o output.txt'));
      expect(d.options[2].label, 'Yes, and switch to auto mode');
      expect(d.options[2].detail, startsWith('auto mode handles'));
      // The selected rule turns into a text field with a shortened label.
      expect(screen('perm-bash-46x30--down')!.sameAs(d), isTrue);
      final write = screen('perm-write-46x30--shown')!;
      expect(write.options.length, 3);
      expect(write.options[1].label, endsWith('(shift+tab)'));
    });

    test('a plan to carry out, also without its closing line', () {
      const version = '2.1.358';
      final d = screen('plan-47x14--shown', version: version)!;
      expect(d.title, 'Would you like to proceed?');
      expect(d.options.map((o) => o.label), [
        'Yes, and use auto mode',
        'Yes, manually approve edits',
        'Tell Claude what to change',
      ]);
      expect(d.options.map((o) => o.needsText), [false, false, true]);
      expect(d.partial, isFalse);
      // 47 by 9 characters show one choice at a time and give no hint.
      final low = [
        for (final step in ['shown', 'down1', 'down2'])
          screen('plan-47x9--$step', version: version)!,
      ];
      expect(
        [
          for (final d in low)
            (d.options.single.number, d.moreAbove, d.moreBelow),
        ],
        [(1, false, true), (2, true, true), (3, true, false)],
      );
      expect(low.every((d) => d.sameAs(low.first)), isTrue);
    });

    test('a question whose command or file does not fit is cut off', () {
      for (final name in ['command-47x9--shown', 'edit-47x9--down']) {
        final d = screen(name, version: '2.1.358')!;
        expect((d.clipped, d.moreBelow), (true, true), reason: name);
      }
      // Both lines around it are there, so only the heading is missing.
      for (final name in ['edit-47x9--shown', 'read-47x9--shown']) {
        final d = screen(name, version: '2.1.358')!;
        expect((d.clipped, d.moreBelow), (false, true), reason: name);
      }
      final path = screen('read-47x14--long', version: '2.1.358')!;
      expect(path.clipped, isTrue, reason: 'cut in its middle');
      expect(path.title, contains('+3 lines (ctrl+o to see more)'));
      expect(screen('perm-bash-46x30--shown')!.clipped, isFalse);
      expect(screen('long-46x30--shown')!.clipped, isFalse);
    });

    // Claude Code draws a low console from its end up. The second answer to a
    // command of several lines takes eight rows.
    test('answers that a low console hides, or cuts at their beginning', () {
      AgentDialog low(String name) => screen(name, version: '2.1.358')!;
      String seen(String name) {
        final d = low(name);
        return [
          if (d.moreAbove) '↑',
          for (final (i, o) in d.options.indexed)
            '${i == d.selected ? '❯' : ''}${o.hidden ? 'cut' : ''}${o.number ?? (o.submit ? 'Submit' : '')}',
          if (d.moreBelow) '↓',
        ].join(' ');
      }

      const screens = {
        'steps-47x14--shown': '❯1 2 3 4',
        'steps-47x11--shown': '❯1 cut2 3 ↓',
        'steps-47x11--down1': '↑ ❯cut2 3 ↓',
        'steps-47x11--down2': '↑ cut2 ❯3 ↓',
        'steps-47x11--down3': '↑ cut2 3 ❯4',
        'steps-47x10--shown': '❯1 2 ↓',
        'steps-47x10--down2': '↑ cut2 ❯3 ↓',
        'steps-47x9--shown': '❯1 ↓',
        'steps-47x9--down1': '↑ ❯cut ↓',
        'steps-47x9--down2': '↑ ❯3 ↓',
        'steps-47x9--down3': '↑ ❯4',
        // An arrow beside the last visible answer, or none when it is marked.
        'short-47x11--shown': '❯1 2 3 ↓',
        'short-47x10--down1': '1 ❯2 ↓',
        'fetch-47x10--down2': '↑ 2 ❯3',
        // "+4 more options" counts the answers above the visible ones too.
        'reader-47x9--shown': '❯1 ↓',
        'reader-47x9--down1': '↑ ❯2 ↓',
        'reader-47x9--last': '↑ ❯5',
        'reader-47x12--shown': '❯1 2 ↓',
        'reader-47x12--last': '↑ 4 ❯5',
        'colour-47x9--last': '↑ ❯3',
        'extras-47x9--shown': '❯1 Submit ↓',
        'extras-47x9--last': '↑ ❯4 Submit',
        // A plan's last answer takes own words, and no arrow points to it.
        'proceed-47x9--shown': '❯1 ↓',
        'proceed-47x9--last': '↑ ❯3',
        'proceed-47x10--down1': '1 ❯2 ↓',
        'proceed-47x6--last': '↑ ❯3',
      };
      expect({for (final name in screens.keys) name: seen(name)}, screens);
      for (final name in screens.keys.where((n) => n.startsWith('steps'))) {
        final d = low(name), first = low('steps-47x9--shown');
        expect((d.clipped, d.sameAs(first)), (true, true), reason: name);
        expect(d.title, anyOf('', endsWith('Do you want to proceed?')));
      }
      expect(low('steps-47x11--shown').options.first.label, 'Yes');
      // A panel to read has no answers.
      const status = '  Version: 2.1.358\n  Session: bakery\n ↑ 4 more lines';
      for (final end in ['esc to cancel', 'tab to amend · esc to cancel']) {
        expect(parseAgentDialog('$status\n $end', 'claude'), isNull);
      }
    });

    test('a short screen says that options are hidden', () {
      final simple = screen('short-simple-46x14--shown')!;
      expect(simple.options.length, 3);
      expect((simple.moreAbove, simple.moreBelow), (false, true));
      final middle = screen('short-long-46x14--down2')!;
      expect(middle.options.single.label, longLabels[2]);
      expect((middle.moreAbove, middle.moreBelow), (true, true));
      final model = screen('menu-model-60x16--shown')!;
      expect(model.options.single.number, 4);
      expect(middle.sameAs(screen('short-long-46x14--shown')!), isTrue);
      expect(middle.sameAs(simple), isFalse);
    });
  });

  // A side question replaces the message box, so nothing separates its panel
  // from the messages above it (reported on 25 December 2026).
  test('a side question is not a choice', () {
    const turn =
        '  Do you want me to push this fix to GitHub?\n\n'
        '✻ Churned for 9m 17s · done 9:33 PM · 2 shells\n  still running\n\n';
    const asked = '/btw home alone 2 has 4k picture rate which';
    for (final (name, text) in [
      (
        'answering',
        '$turn❯ $asked\n\n  $asked …\n\n    ✻ Answering…\n\n  esc to close',
      ),
      (
        'answered',
        '$turn❯ $asked\n\n  $asked …\n\n    The first one.\n\n  esc to close',
      ),
      (
        'scrolling',
        '$turn❯ $asked\n\n  $asked …\n\n    The first one.\n\n  ↑/↓ to scroll · esc to close',
      ),
      (
        'older footer',
        '$turn❯ $asked\n\n  $asked\n\n    The first one.\n\n  Space, Enter, or Escape to dismiss',
      ),
      (
        'below an earlier message',
        '$turn❯ push it\n\n  $asked …\n\n    ✻ Answering…\n\n  esc to close',
      ),
      (
        'another command panel',
        '$turn❯ /usage\n\n  Current session\n  19% used\n\n  Esc to cancel',
      ),
    ]) {
      expect(parseAgentDialog(text, 'claude'), isNull, reason: name);
    }
    // A list that closes with Esc still offers its rows.
    const list =
        ' Background tasks\n\n ❯ Dev server\n   Tests\n\n ↑/↓ to select · Enter to view · Esc to close';
    expect(parseAgentDialog(list, 'claude')!.options.map((o) => o.label), [
      'Dev server',
      'Tests',
    ]);
  });

  test('screens without a choice show none', () {
    for (final name in [
      'idle-60x24--prose',
      'draft-60x16--typed',
      'draft-60x16--esc',
      'draft-60x16--slash',
      'flow-46x30--sent',
      // A message just sent, while a narrow status line cuts
      // "esc to interrupt" short.
      'sent-38x30--enter5',
      'menu-config-60x16--shown',
    ]) {
      expect(screen(name), isNull, reason: name);
    }
    // An older layout put "Esc again to clear" under a drafted list.
    const draft =
        '────────────────────\n❯ 1. Fix it\n  2. Ship it\n'
        '────────────────────\n  Esc again to clear';
    expect(parseAgentDialog(draft, 'claude'), isNull);
    // A prompt sent earlier is not part of the dialog below it.
    const sent =
        '❯ my earlier prompt\n\n Pick one\n ❯ 1. A\n   2. B\n\n Esc to cancel';
    expect(parseAgentDialog(sent, 'claude')!.options.map((o) => o.label), [
      'A',
      'B',
    ]);
  });

  group('completes a short screen from the question on the PC', () {
    test('all options, whichever row is visible', () {
      final reader = AgentQuestionReader()
        ..questions = [question(longQuestion)];
      final first = reader.complete(screen('short-long-46x14--shown')!);
      final third = reader.complete(screen('short-long-46x14--down2')!);
      expect(first.partial, isFalse);
      expect(first.options.map((o) => o.label), [
        ...longLabels,
        'Type something else',
      ]);
      expect(first.options[3].detail, 'About ${longLabels[3]}');
      expect((first.selected, third.selected), (0, 2));
      expect(first.sameAs(third), isTrue);
    });

    test('a question whose beginning does not fit either', () {
      const text =
          'How should the reader handle questions whose options are too long for a phone screen and wrap over several lines?';
      const labels = [
        'Keep the current reader and patch only the broken rows',
        'Rewrite the reader',
        'Show the terminal only',
        'Ask again later',
      ];
      final reader = AgentQuestionReader()
        ..questions = [
          AgentQuestion(text, [
            for (final label in labels) (label: label, description: ''),
          ]),
        ];
      for (final (name, selected) in [
        ('reader-47x9--shown', 0),
        ('reader-47x9--down1', 1),
        ('reader-47x9--last', 4),
      ]) {
        final d = reader.complete(screen(name, version: '2.1.358')!);
        expect(d.title, text);
        expect(d.options.map((o) => o.label), [
          ...labels,
          'Type something else',
        ]);
        expect((d.selected, d.partial), (selected, false), reason: name);
      }
    });

    test('a cut-off question and ticks of hidden rows', () {
      const text = 'Which checks should run before the release goes out?';
      final reader = AgentQuestionReader()
        ..questions = [question(text, multiple: true)];
      reader.complete(screen('short-multi-46x14--shown')!);
      final last = reader.complete(screen('short-multi-46x14--last')!);
      expect(last.title, text);
      expect(last.options.length, 6);
      expect(last.options.last.label, 'Submit');
      expect(last.selected, 4);
      expect(last.options.take(5).every((o) => o.checked == false), isTrue);
    });

    test('another question leaves the screen as it is', () {
      final seen = screen('short-long-46x14--shown')!;
      final reader = AgentQuestionReader()..questions = [question('Other?')];
      expect(identical(reader.complete(seen), seen), isTrue);
      expect(AgentQuestion.parse('bad'), isEmpty);
      expect(AgentQuestion.parse([1]), isEmpty);
    });
  });

  group('a short screen in the panel', () {
    const labels = ['One', 'Two', 'Three', 'Four'];
    late FakeDock c;
    late int selected;
    late Set<int> ticks;

    String draw(bool multiple) {
      final mark = multiple ? '[${ticks.contains(selected) ? '✔' : ' '}] ' : '';
      final count = labels.length + 1, onSubmit = selected == count;
      final row = onSubmit ? count - 1 : selected;
      final label = row < labels.length ? labels[row] : 'Type something else';
      return [
        '  Pick some?',
        if (row > 0) '    ↑ $row more',
        '  ${onSubmit ? ' ' : '❯'} ${row + 1}. $mark$label',
        if (row < count - 1) '    ↓ ${count - 1 - row} more',
        '',
        if (multiple) '  ${onSubmit ? '❯' : ' '}    Submit',
        '',
        '  enter to select · esc to cancel',
      ].join('\r\n');
    }

    Future<void> open(
      WidgetTester tester, {
      bool multiple = false,
      bool record = true,
    }) async {
      selected = 0;
      ticks = {};
      c = FakeDock();
      addTearDown(c.dispose);
      c.state['sessions'][0]
        ..['provider'] = 'Claude'
        ..['chat'] = true;
      if (record) {
        c.state['capabilities'] = ['console.question'];
        c.questions = [
          {
            'question': 'Pick some?',
            'multiple': multiple,
            'options': [
              for (final l in labels) {'label': l, 'description': 'About $l'},
            ],
          },
        ];
      }
      c.onInput = (input) async {
        switch (input['data']) {
          case '\x1b[B':
            if (selected < labels.length + (multiple ? 1 : 0)) selected++;
          case '\x1b[A':
            if (selected > 0) selected--;
          case ' ':
            if (!ticks.remove(selected)) ticks.add(selected);
          case '\r' || '\x1b':
            paint(c, '● Thanks');
            return;
        }
        paint(c, draw(multiple));
      };
      paint(c, draw(multiple));
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(child: AgentDialogPanel(client: c)),
          ),
        ),
      );
      await tester.pumpAndSettle();
    }

    Future<void> tap(WidgetTester tester, String label) async {
      await tester.ensureVisible(find.text(label));
      await tester.tap(find.text(label));
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pumpAndSettle();
    }

    testWidgets('shows every option and reaches a hidden one', (tester) async {
      await open(tester);
      for (final label in labels) {
        expect(find.text(label), findsOneWidget);
        expect(find.text('About $label'), findsOneWidget);
      }
      expect(find.textContaining('More choices'), findsNothing);
      await tap(tester, 'Four');
      expect(c.inputs.map((x) => x['data']), [
        '\x1b[B', '\x1b[B', '\x1b[B', '\r', //
      ]);
      expect(find.text('One'), findsNothing);
      await tester.pump(const Duration(seconds: 2));
    });

    testWidgets('ticks hidden rows and submits', (tester) async {
      await open(tester, multiple: true);
      await tap(tester, 'Three');
      await tap(tester, 'One');
      expect(ticks, {0, 2});
      expect(find.byIcon(Icons.check_box), findsNWidgets(2));
      await tap(tester, 'Submit');
      expect(c.inputs.last['data'], '\r');
      expect(selected, labels.length + 1);
      await tester.pump(const Duration(seconds: 2));
    });

    testWidgets('without the record it scrolls to the hidden rows', (
      tester,
    ) async {
      await open(tester, record: false);
      expect(find.text('One'), findsOneWidget);
      expect(find.text('Two'), findsNothing);
      await tap(tester, 'More choices below');
      expect(find.text('Two'), findsOneWidget);
      expect(find.text('More choices above'), findsOneWidget);
      expect(c.inputs.map((x) => x['data']), ['\x1b[B']);
      expect(c.calls, isNot(contains('console.question')));
      await tap(tester, 'More choices above');
      await tap(tester, 'One');
      expect(c.inputs.last['data'], '\r');
      await tester.pump(const Duration(seconds: 2));
    });
  });
}
