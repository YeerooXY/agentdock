import 'package:xterm/xterm.dart';

/// The terminal's viewport as separate rows, with the color of each character.
///
/// Rows are never joined. Windows marks every full-width row as wrapped, even
/// when the CLI drew two unrelated rows, and CLIs wrap their dialogs themselves.
class AgentScreen {
  final List<String> rows;

  /// Per row, one value per character. Equal values look the same on screen.
  final List<List<int>>? styles;
  const AgentScreen(this.rows, [this.styles]);

  factory AgentScreen.text(String text) => AgentScreen(text.split('\n'));

  factory AgentScreen.of(Terminal terminal) {
    final buffer = terminal.buffer;
    final rows = <String>[], styles = <List<int>>[];
    for (var i = buffer.scrollBack; i < buffer.height; i++) {
      final line = buffer.lines[i];
      final text = StringBuffer(), style = <int>[];
      for (var x = 0; x < line.length; x++) {
        final code = line.getCodePoint(x);
        // The second cell of a wide character is empty.
        if (code == 0 && x > 0 && line.getWidth(x - 1) == 2) continue;
        final char = String.fromCharCode(code == 0 ? 32 : code);
        text.write(char);
        // Bold varies inside one label; color and dimming set text apart.
        final look = Object.hash(
          line.getForeground(x),
          line.getAttributes(x) & CellAttr.faint,
        );
        for (var unit = 0; unit < char.length; unit++) {
          style.add(look);
        }
      }
      rows.add(text.toString());
      styles.add(style);
    }
    return AgentScreen(rows, styles);
  }

  /// Whether [row] goes on from the row above, because the first word did not
  /// fit there. CLIs keep a few columns free at the right edge.
  bool wrapsAbove(int row) {
    final width = styles?[row - 1].length;
    if (width == null) return false;
    final word = rows[row].replaceFirst('│', ' ').trim().split(' ').first;
    return rows[row - 1].trimRight().length + 1 + word.length > width - 6;
  }

  int? styleAt(int row, int column) {
    final line = styles?[row];
    return line != null && column < line.length ? line[column] : null;
  }
}
