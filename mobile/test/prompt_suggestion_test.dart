import 'package:flutter_test/flutter_test.dart';
import 'package:xterm/xterm.dart';
import 'package:agent_dock_mobile/prompt_suggestion.dart';

/// Draws Claude's input box (layout from captured screens) with [prompt]
/// already styled.
Terminal box(String prompt) {
  final t = Terminal(maxLines: 100)..resize(60, 12);
  final rule = '─' * 60;
  t.write(
    '\x1b[2J\x1b[H● Done.\r\n\r\n$rule\r\n❯ $prompt\x1b[0m\r\n$rule\r\n  ⏵⏵ auto mode on',
  );
  return t;
}

void main() {
  test('a dimmed prompt is a suggestion', () {
    expect(
      promptSuggestion(box('\x1b[2mrun the tests and fix failures'), 'claude'),
      'run the tests and fix failures',
    );
  });
  test('typed text, the idle hint, an empty box and Codex are not', () {
    expect(promptSuggestion(box('run the tests'), 'claude'), isNull);
    expect(
      promptSuggestion(box('\x1b[2mrun \x1b[0mthe tests'), 'claude'),
      isNull,
    );
    expect(
      promptSuggestion(box('\x1b[2mTry "fix typecheck errors"'), 'claude'),
      isNull,
    );
    expect(promptSuggestion(box(''), 'claude'), isNull);
    expect(promptSuggestion(box('\x1b[2mrun the tests'), 'codex'), isNull);
  });
  test('a wrapped suggestion is joined', () {
    final t = Terminal(maxLines: 100)..resize(30, 12);
    final rule = '─' * 30;
    t.write(
      '$rule\r\n❯ \x1b[2mcommit these changes\r\n  \x1b[2mwith a clear message\x1b[0m\r\n$rule',
    );
    expect(
      promptSuggestion(t, 'Claude'),
      'commit these changes with a clear message',
    );
  });
}
