part of 'agent_dialog_parser.dart';

/// Where the options sit: the rows from [first] to [end], and their column.
class _OptionBlock {
  final int selected, labelCol, submitRow;
  final bool numbered;
  late int first = selected, end = selected;
  bool above = false;

  /// Null when nothing on the screen tells.
  bool? below;

  /// The screen begins with the rest of a choice whose first row, with its
  /// number and what it does, is hidden.
  bool cut = false;
  _OptionBlock(this.selected, this.labelCol, this.numbered, this.submitRow);

  /// A permission question in a low console, which is drawn from its end up: a
  /// long second choice hides everything above it, the marked row as well.
  static _OptionBlock? unmarked(List<String> lines, int footer) {
    const column = 3;
    bool starts(String line) =>
        _indent(line) == column && _numbered.hasMatch(line.trim());
    final end = footer - 1;
    if (end < 1 ||
        !_hiddenLines.hasMatch(lines[end].trim()) ||
        !lines.take(end).every((l) => _indent(l) > column || starts(l))) {
      return null;
    }
    final first = lines.take(end).toList().indexWhere(starts);
    return _OptionBlock(-1, column, true, -1)
      ..first = first < 0 ? end : first
      ..end = end - 1
      ..cut = first != 0
      ..above = true;
  }

  static _OptionBlock? find(
    List<String> lines,
    int footer,
    AgentDialogProfile profile,
  ) {
    bool marks(String line) {
      final t = line.trimLeft();
      return t.length > 1 && profile.selectors.contains(t[0]) && t[1] == ' ';
    }

    String unmarked(String line) =>
        marks(line) ? line.trimLeft().substring(1).trimLeft() : line.trim();

    // The Submit or Next row under a pick-several list is drawn deeper than
    // the options ("❯    Submit"). Redraw it in their column.
    var submitRow = -1, submitNumbered = false;
    for (var i = footer - 1; i > 0 && i > footer - 14; i--) {
      if (!const ['Submit', 'Next'].contains(unmarked(lines[i]))) continue;
      for (var j = i - 1; j >= 0 && !_rule.hasMatch(lines[j].trim()); j--) {
        if (lines[j].trim().isEmpty) continue;
        final tick = _tickRow.firstMatch(lines[j]);
        if (tick == null) continue;
        final col = tick[1]!.length, word = unmarked(lines[i]);
        final marker = _indent(lines[i]);
        lines[i] = marks(lines[i])
            ? '${lines[i].substring(0, marker + 1).padRight(col)}$word'
            : '${' ' * col}$word';
        submitRow = i;
        submitNumbered = tick[2] != null;
        break;
      }
      break;
    }

    var selected = footer - 1;
    while (selected >= 0 && !marks(lines[selected])) {
      // An empty message box ("❯" under a rule) sits between the transcript
      // and the status line, so the marked rows above it are sent messages.
      // A narrow status line cuts "esc to interrupt" short enough to pass as
      // a dialog footer.
      if (selected > 0 &&
          profile.selectors.contains(lines[selected].trim()) &&
          _rule.hasMatch(lines[selected - 1].trim())) {
        return null;
      }
      selected--;
    }
    if (selected < 0) return null;
    // The message box: a rule directly above its prompt, and one below it.
    if (selected > 0 &&
        _rule.hasMatch(lines[selected - 1].trim()) &&
        !_numbered.hasMatch(unmarked(lines[selected]))) {
      return null;
    }
    final body = unmarked(lines[selected]);
    if (_command.hasMatch(body)) return null;
    final numbered = selected == submitRow
        ? submitNumbered
        : _numbered.hasMatch(body.replaceFirst(RegExp(r'^✔\s*'), ''));
    // Unselected rows align with the marked row's label, after any check mark:
    // "❯ ✔ Dark mode" aligns with "    Light mode".
    final block = _OptionBlock(
      selected,
      lines[selected].length - body.length + (body.startsWith('✔') ? 2 : 0),
      numbered,
      submitRow,
    );
    return block._extend(lines, footer, marks) ? block : null;
  }

  bool starts(String line, int row) {
    final t = line.trim();
    if (t.isEmpty) return false;
    if (row == selected || row == submitRow) return true;
    // The current choice, when not selected, carries its check mark two
    // columns left of the labels ("  ✔ Dark mode" above "❯   Light mode").
    if (t.startsWith('✔') && _indent(line) + 2 == labelCol) return !numbered;
    if (_indent(line) != labelCol) return false;
    return !numbered || _numbered.hasMatch(t);
  }

  bool _extend(
    List<String> lines,
    int footer,
    bool Function(String line) marks,
  ) {
    int? numberAt(int row) =>
        int.tryParse(_numbered.firstMatch(lines[row].trim())?[1] ?? '');
    final own = _numbered.firstMatch(
      lines[selected].substring(labelCol).trim(),
    );
    var lowest = int.tryParse(own?[1] ?? '');
    var i = selected - 1;
    for (; i >= 0 && lowest != 1; i--) {
      final line = lines[i], text = line.trim();
      if (text.isEmpty) continue;
      if (_hiddenOptions.hasMatch(text)) {
        above = true;
        break;
      }
      // Claude draws a rule above its last option, "Chat about this".
      if (_rule.hasMatch(text)) {
        if (numbered) continue;
        break;
      }
      if (starts(line, i)) {
        first = i;
        lowest = numberAt(i) ?? lowest;
      } else if (marks(line)) {
        return false;
      } else if (_indent(line) <= labelCol) {
        break;
      }
    }
    if (numbered && lowest != null && lowest > 1) above = true;
    cut = above && i < 0 && _indent(lines.first) > labelCol;
    for (var i = selected + 1; i < footer; i++) {
      final line = lines[i], text = line.trim();
      if (text.isEmpty) continue;
      if (_hiddenOptions.hasMatch(text)) {
        // "+3 more options" counts those above the visible ones as well.
        final count = int.tryParse(_hiddenCount.firstMatch(text)?[1] ?? '');
        below = count == null || count >= (lowest ?? 1);
        continue;
      }
      if (_rule.hasMatch(text)) {
        if (numbered) continue;
        break;
      }
      if (marks(line)) return false;
      if (starts(line, i) || _indent(line) > labelCol) {
        end = i;
      } else {
        break;
      }
    }
    // Settings and search results are lists to browse, not a choice to make.
    return !lines
        .sublist(first > 12 ? first - 12 : 0, first)
        .any((l) => l.trimLeft().startsWith('⌕'));
  }
}

class _Row {
  final int row;
  final int? number, labelStyle;
  final bool? checked;
  final bool submit;
  final int detailCol;
  String label, detail;
  _Row(
    this.row,
    this.label, {
    this.detail = '',
    this.number,
    this.checked,
    this.submit = false,
    this.labelStyle,
    this.detailCol = 0,
  });

  AgentDialogOption get option => AgentDialogOption(
    label.replaceFirst(RegExp(r'\s*✔$'), ''),
    detail: detail,
    number: number,
    checked: checked,
    submit: submit,
    // Codex: "None of the above   Optionally, add details in notes (tab)".
    needsText:
        !submit &&
        (_freeText.hasMatch(label) || detail.startsWith('Optionally, add')),
  );
}

String _join(String a, String b) => a.isEmpty ? b : '$a $b';

/// Whether [row] goes on with the label above it in a list without numbers,
/// where it starts in the same column as the next choice. Being the selected
/// choice colors all its rows, so the answer never depends on the selector.
bool _goesOn(AgentScreen screen, int row, int column, int? labelStyle) =>
    labelStyle != null &&
    screen.wrapsAbove(row) &&
    screen.styleAt(row, column) == labelStyle &&
    !screen.rows[row - 1].trimRight().endsWith('…') &&
    (_lowerCase.hasMatch(screen.rows[row].trim()) ||
        // "Exit Claude Code" and "Copy to A.Person@example.com and continue".
        _claude.hasMatch(screen.rows[row - 1].trimRight()) &&
            _code.hasMatch(screen.rows[row].trim()) ||
        _address.hasMatch(screen.rows[row].trim()));

/// The options in [block]; empty for check boxes Paddock cannot drive, null
/// when the rows are not a list of choices.
List<_Row>? _options(
  AgentScreen screen,
  List<String> lines,
  _OptionBlock block,
) {
  final options = <_Row>[];
  // The last row of the label read before.
  var labelEnd = -2;
  int? lastNumber;
  for (var i = block.first; i <= block.end; i++) {
    final raw = lines[i], line = raw.trim();
    if (line.isEmpty ||
        _rule.hasMatch(line) ||
        _hiddenOptions.hasMatch(line) ||
        _moreItems.hasMatch(line)) {
      continue;
    }
    if (!block.numbered &&
        i == labelEnd + 1 &&
        _indent(raw) == block.labelCol &&
        _goesOn(screen, i, block.labelCol, options.last.labelStyle)) {
      options.last.label = _join(options.last.label, line);
      labelEnd = i;
      continue;
    }
    if (!block.starts(raw, i)) {
      final option = options.last, col = _indent(raw);
      if (option.detailCol > 0) {
        // Two columns, as in /model: each wraps under itself.
        if (col >= option.detailCol) {
          option.detail = _join(option.detail, line);
        } else {
          final cut = option.detailCol.clamp(0, raw.length);
          option.label = _join(option.label, raw.substring(0, cut).trim());
          option.detail = _join(option.detail, raw.substring(cut).trim());
        }
      } else if (option.detail.isEmpty &&
          option.labelStyle != null &&
          !_keyHint.hasMatch(line) &&
          screen.wrapsAbove(i) &&
          screen.styleAt(i, col) == option.labelStyle) {
        option.label = _join(option.label, line);
      } else {
        option.detail = _join(option.detail, line);
      }
      continue;
    }
    var body = i == block.selected ? raw.substring(_indent(raw) + 1) : raw;
    body = body.trimLeft().replaceFirst(RegExp(r'^✔\s*'), '');
    int? number;
    final m = _numbered.firstMatch(body);
    if (m != null) {
      number = int.parse(m[1]!);
      if (lastNumber != null && number != lastNumber + 1) return null;
      lastNumber = number;
      body = m[2]!;
    }
    bool? checked;
    final tick = _tick.firstMatch(body);
    if (tick != null) {
      checked = tick[1] != ' ';
      body = tick[2]!;
    } else if (_checkbox.hasMatch(body)) {
      return [];
    }
    // Columns after two or more spaces hold a description, as in /model.
    final labelCol = raw.length - body.length;
    final labelStyle = screen.styleAt(i, labelCol);
    final gap = RegExp(r'\s{2,}').firstMatch(body);
    // "Yes, and switch to auto mode · what it does", the second part dimmed.
    final note = body.indexOf(' · ');
    final split = gap != null
        ? (gap.start, gap.end)
        : note > 0 && screen.styleAt(i, labelCol + note + 3) != labelStyle
        ? (note, note + 3)
        : (body.length, body.length);
    labelEnd = i;
    options.add(
      _Row(
        i,
        body.substring(0, split.$1),
        detail: body.substring(split.$2),
        number: number,
        checked: checked,
        submit: i == block.submitRow,
        labelStyle: labelStyle,
        detailCol: gap == null ? 0 : labelCol + gap.end,
      ),
    );
  }
  return options;
}
