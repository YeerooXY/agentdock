import 'package:xterm/xterm.dart';

final _rule = RegExp(r'^[─━]{8,}$');

/// The next prompt Claude Code suggests: dimmed text in an otherwise empty
/// input box, which Tab accepts on the PC. Null when the box holds typed
/// text, the idle hint (`Try "…"`), or the CLI is not Claude.
String? promptSuggestion(Terminal terminal, String provider) {
  if (provider.toLowerCase() != 'claude') return null;
  final buffer = terminal.buffer;
  final top = buffer.scrollBack, bottom = buffer.height;
  String text(int row) => buffer.lines[row].getText().trimRight();
  // The input box is the last "❯" row with a rule directly above it.
  for (var row = bottom - 1; row > top; row--) {
    final line = text(row);
    if (!line.startsWith('❯ ') || !_rule.hasMatch(text(row - 1).trim())) {
      continue;
    }
    final parts = <String>[];
    for (var r = row; r < bottom; r++) {
      final current = text(r);
      if (_rule.hasMatch(current.trim())) break;
      final start = r == row ? 2 : 0;
      final cells = buffer.lines[r];
      final end = current.length < cells.length ? current.length : cells.length;
      for (var x = start; x < end; x++) {
        // Any typed (not dimmed) character means this is a draft.
        if (cells.getCodePoint(x) > 32 &&
            cells.getAttributes(x) & CellAttr.faint == 0) {
          return null;
        }
      }
      final piece = current.substring(start.clamp(0, current.length)).trim();
      if (piece.isNotEmpty) parts.add(piece);
    }
    final suggestion = parts.join(' ');
    if (suggestion.isEmpty || suggestion.startsWith('Try "')) return null;
    return suggestion.length > 2000 ? null : suggestion;
  }
  return null;
}
