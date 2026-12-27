import 'dart:io';

import 'package:agent_dock_mobile/agent_dialog_parser.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:xterm/xterm.dart';

/// Claude Code 2.1.358 asks this when a chat goes on in another account.
void main() {
  AgentDialog? read(int cols, int rows) {
    final screen = File(
      'test/fixtures/claude-2.1.358/other-account-${cols}x$rows--shown.ansi',
    ).readAsStringSync().replaceAll('\r', '').replaceAll('\n', '\r\n');
    final terminal = Terminal()..resize(cols, rows);
    terminal.write('\x1b[2J\x1b[H$screen');
    return activeAgentDialog(terminal, 'claude');
  }

  test('the question of another account offers its three answers', () {
    final dialog = read(47, 14)!;
    expect(dialog.options.map((o) => o.label), [
      'Exit Claude Code',
      'Change login',
      'Copy to persons.name@gmail.com and continue',
    ]);
    expect(dialog.selected, 0);
  });

  test('a very narrow console does not split an answer in two', () {
    final labels = read(20, 24)!.options.map((o) => o.label).toList();
    expect(labels, hasLength(3));
    expect(labels.take(2), ['Exit Claude Code', 'Change login']);
    expect(labels.last, allOf(startsWith('Copy to '), endsWith('continue')));
  });
}
