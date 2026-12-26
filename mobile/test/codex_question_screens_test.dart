import 'dart:io';

import 'package:agent_dock_mobile/agent_dialog_parser.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:xterm/xterm.dart';

String captured(String name) =>
    File('test/fixtures/codex-0.179/$name.ansi')
        .readAsStringSync()
        .replaceAll('\r', '')
        .replaceAll('\n', '\r\n');

/// Screens of Codex 0.179, with their colors, captured from the CLI.
AgentDialog screen(String name) {
  final size = RegExp(r'(\d+)x(\d+)').firstMatch(name)!;
  final terminal = Terminal()
    ..resize(int.parse(size[1]!), int.parse(size[2]!))
    ..write(captured(name));
  return activeAgentDialog(terminal, 'codex')!;
}

List<String> labels(AgentDialog d) => [for (final o in d.options) o.label];

void main() {
  test('a command to approve', () {
    final d = screen('command-46x30--shown');
    expect(
      d.title,
      'Would you like to run the following command?\n\n'
      'Reason: Do you want to publish the finished pages?\n\n'
      r'$ git push origin main',
    );
    expect(labels(d), [
      'Yes, proceed (y)',
      "Yes, and don't ask again for commands that start with `git push origin main` (p)",
      'No, and tell Codex what to do differently (esc)',
    ]);
    expect(d.partial, isFalse);
    expect(screen('command-46x30--down').sameAs(d), isTrue);
    // A low console hides answers without a word about it.
    final low = screen('command-46x14--shown');
    expect((low.options.length, low.moreBelow), (2, true));
    final last = screen('command-46x14--down2');
    expect(labels(last), [d.options.last.label]);
    expect((last.moreAbove, last.sameAs(low)), (true, true));
  });

  test(
    'a command that a low console leaves out, and the view with all of it',
    () {
      for (final size in ['47x9', '47x14']) {
        final d = screen('request-$size--shown');
        expect((d.clipped, d.moreBelow, d.fullView), (true, true, false));
        expect(d.title, isNot(contains('lines]')));
        final view = screen('request-$size--view');
        expect((view.fullView, view.options.length), (true, 0));
        expect(
          view.title,
          startsWith(
            'npm run publish -- --tag next --access public\n--registry',
          ),
        );
        expect(view.moreBelow, size == '47x9');
        expect(view.sameAs(d), isFalse);
      }
      final end = screen('request-47x9--view-down');
      expect(end.moreBelow, isFalse);
      expect(end.title, endsWith('--follow-tags && echo finished'));
      expect(end.sameAs(screen('request-47x9--view')), isFalse);
      expect(screen('command-46x30--shown').clipped, isFalse);
    },
  );

  test('a plan to carry out', () {
    final d = screen('plan-47x14--shown');
    expect(d.title, 'Implement this plan?');
    expect(labels(d), [
      'Yes, implement this plan',
      'Yes, clear context and implement',
      'No, stay in Plan mode',
    ]);
    expect(d.partial, isFalse);
  });

  test('a tool to allow', () {
    final d = screen('tool-46x30--shown');
    expect(
      d.title,
      'Allow the notes MCP server to run tool "add_note"?\n\ntext: Buy flour',
    );
    expect(labels(d), [
      'Allow',
      'Allow for this session',
      'Always allow',
      'Cancel',
    ]);
    expect(d.options.last.detail, 'Cancel this tool call');
    expect(d.partial, isFalse);
    // The line above the question changes with the first key.
    expect(screen('tool-46x30--down').sameAs(d), isTrue);
    final low = screen('tool-46x9--shown'), next = screen('tool-46x9--down');
    expect((labels(low).join(', '), low.moreBelow), ('Allow', true));
    expect(labels(next), ['Allow for this session']);
    expect((next.moreAbove, next.moreBelow), (true, true));
    expect(next.sameAs(low), isTrue);
  });

  test('a question in Plan mode', () {
    final d = screen('question-46x30--shown');
    expect(d.title, 'Which colour do you want?');
    expect(labels(d), ['Blue', 'Green', 'None of the above']);
    expect(d.options.first.detail, 'Like the sky');
    expect(d.options.map((o) => o.needsText), [false, false, true]);
    expect(d.partial, isFalse);
    final last = screen('question-46x30--down2');
    expect((last.selected, last.sameAs(d)), (2, true));
    final low = screen('question-46x9--shown');
    expect((labels(low).join(', '), low.moreBelow), ('Blue', true));
  });

  test('two questions, also in a console that cuts off the part about Esc', () {
    expect(
      screen('questions-46x30--shown').title,
      'Question 1/2\n'
      'Which colour do you want for the start page of the bakery?',
    );
    final low = screen('questions-46x12--shown');
    expect(low.title, 'Which colour do you want for the start');
    expect((labels(low).join(', '), low.moreBelow), ('Blue, Green', true));
    final last = screen('questions-46x12--down2');
    expect(last.options.single.needsText, isTrue);
    expect(last.sameAs(low), isTrue);
    final second = screen('questions-46x12--second');
    expect(second.title, 'Question 2/2\nWhich size?');
    expect(second.sameAs(low), isFalse);
  });

  test('the sandbox at the first start', () {
    final d = screen('sandbox-46x30--shown');
    expect(d.title, startsWith('Set up the Codex agent sandbox'));
    expect(labels(d).last, 'Quit');
    expect(d.partial, isFalse);
    final low = screen('sandbox-46x12--shown');
    expect((low.moreAbove, low.moreBelow), (false, true));
    final next = screen('sandbox-46x12--down');
    expect((next.moreAbove, next.moreBelow), (true, false));
    expect(next.sameAs(low), isTrue);
  });
}
