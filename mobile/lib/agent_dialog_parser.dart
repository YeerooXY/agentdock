import 'package:xterm/xterm.dart';

import 'agent_dialog.dart';
import 'agent_menu.dart' show clearHintArrow;
import 'agent_profiles.dart';
import 'agent_screen.dart';

export 'agent_dialog.dart';
export 'agent_profiles.dart' show AgentDialogProfile;

// Parsing is structural and per provider. A screen counts only when an Esc
// footer closes it, the nearest selector above the footer marks an option, and
// the options around that row share one text column. Anything else stays in the
// terminal. Earlier prompts in the conversation also start with the selector,
// so nothing above the first option is ever read as a choice.

final _rule = RegExp(r'^[\s─━═╌┄┈\-_▔▁]{8,}$');
final _dashes = RegExp(r'^[╌┄┈]{8,}$');
final _numbered = RegExp(r'^(\d{1,2})[.)]\s+(.*)$');
final _checkbox = RegExp(r'^(\[[ xX✓✔]\]|[☐☑☒◯◉○●])\s');
final _freeText = RegExp(
  r'^(type something|type your|other\b|enter (a|your)\b|write (a|your)\b)',
  caseSensitive: false,
);
final _tick = RegExp(r'^\[([ xX✓✔])\]\s+(.*)$');
final _tickRow = RegExp(r'^(\s*(?:\S\s+)?)(\d{1,2}[.)]\s+)?\[[ xX✓✔]\]\s');

/// "↑ 2 more", "↓ 4 more" and "+1 more option" stand in for hidden options;
/// "↑ 2 more lines" for a question that does not fit either.
final _hiddenOptions = RegExp(r'^([↑↓+])\s*\d+ more( options?)?$');
final _hiddenLines = RegExp(r'^[↑↓]\s*\d+ more lines?$');
final _moreItems = RegExp(r'^…\s*\+\d+ ');

/// "← ☒ Size  ☐ Extras  ✔ Submit →", and since Claude Code 2.1.35x
/// "Ask  Size ✔   Extras   Submit" or "Ask · Size" for one question.
final _tabRow = RegExp(r'^\s*(←\s+)?[☐☑☒]\s+\S');
final _tabItem = RegExp(r'([☐☑☒✔])\s+(.+?)(?=\s{2,}|\s+[☐☑☒✔→]|\s*$)');
final _askRow = RegExp(r'^\s{0,3}Ask(\s+·\s|\s{2,})(\S.*)$');

final _esc = RegExp(r'\besc(ape)?\b', caseSensitive: false);
final _wrapsEsc = RegExp(
  r'(\besc(ape)?( to( go)?)?|\besc\b.*[·|,])$',
  caseSensitive: false,
);
final _notDialog = RegExp(
  r'interrupt|\besc(ape)?\s+(esc|again|twice|to (clear|edit))\b',
  caseSensitive: false,
);

/// Panels to read, such as the answer to "/btw": Esc closes them and no key
/// chooses anything. The message box is gone while one is open, so the rows
/// marked above it are messages that were sent.
final _readOnly = RegExp(r'\b(dismiss|scroll)\b', caseSensitive: false);
final _closes = RegExp(r'\bclose\b', caseSensitive: false);
final _chooses = RegExp(
  r'\b(enter|select|choose|confirm|navigate)\b',
  caseSensitive: false,
);

/// "/btw what is this": a command that was sent, never an option.
final _command = RegExp(r'^/[a-z][\w:-]*(\s|$)', caseSensitive: false);
final _answerReview = RegExp(r'^review your answers$', caseSensitive: false);

int _indent(String line) => line.length - line.trimLeft().length;

/// Providers whose dialogs Paddock can read, from the active screen profiles.
Map<String, AgentDialogProfile> get agentDialogProfiles =>
    AgentProfiles.current.dialogs;

/// The dialog [terminal] shows for [provider], or null.
AgentDialog? activeAgentDialog(Terminal terminal, String provider) =>
    parseAgentScreen(AgentScreen.of(terminal), provider);

/// Reads plain [screen] text, without colors to tell a wrapped label from a
/// description.
AgentDialog? parseAgentDialog(
  String screen,
  String provider, {
  AgentProfiles? profiles,
}) => parseAgentScreen(AgentScreen.text(screen), provider, profiles: profiles);

AgentDialog? parseAgentScreen(
  AgentScreen screen,
  String provider, {
  AgentProfiles? profiles,
}) {
  final profile = (profiles ?? AgentProfiles.current).dialogs[provider];
  if (profile == null) return null;
  final lines = [for (final r in screen.rows) clearHintArrow(r.trimRight())];
  final footer = _footer(lines, profile);
  if (footer == null) return null;
  final block = _OptionBlock.find(lines, footer.start, profile);
  if (block == null) return null;
  final title = _title(screen, lines, block.first, profile);
  final options = _options(screen, lines, block);
  if (options == null) return null;
  if (options.isEmpty) {
    return AgentDialog(
      title,
      const [],
      0,
      footer.text,
      unsupported: 'This dialog allows several choices. Use Terminal keys.',
    );
  }
  final selected = options.indexWhere((o) => o.row == block.selected);
  if (selected < 0 || options.length > 30) return null;
  if (options.length < 2 && !block.above && !block.below) return null;
  return AgentDialog(
    title,
    [for (final o in options) o.option],
    selected,
    footer.text,
    tabs: _tabs(lines, block.first),
    moreAbove: block.above,
    moreBelow: block.below,
  );
}

({int start, String text})? _footer(
  List<String> lines,
  AgentDialogProfile profile,
) {
  var last = lines.length - 1;
  while (last >= 0 && lines[last].trim().isEmpty) {
    last--;
  }
  if (last < 0) return null;
  // A narrow terminal wraps the footer, sometimes inside "esc to cancel".
  var start = last;
  while (start > 0 && last - start < 3) {
    final above = lines[start - 1], text = above.trim();
    if (text.isEmpty ||
        _indent(above) != _indent(lines[last]) ||
        _rule.hasMatch(text) ||
        _hiddenOptions.hasMatch(text) ||
        _hiddenLines.hasMatch(text) ||
        _numbered.hasMatch(text) ||
        profile.selectors.contains(text[0])) {
      break;
    }
    start--;
  }
  final text = lines.sublist(start, last + 1).map((l) => l.trim()).join(' ');
  if (_notDialog.hasMatch(text) ||
      _readOnly.hasMatch(text) ||
      (_closes.hasMatch(text) && !_chooses.hasMatch(text))) {
    return null;
  }
  if (_esc.hasMatch(lines[last]) ||
      (start < last && _wrapsEsc.hasMatch(lines[last - 1]))) {
    return (start: start, text: text);
  }
  // Claude's older answer review ends at its options, without a footer.
  return lines.any((l) => _answerReview.hasMatch(l.trim()))
      ? (start: last + 1, text: '')
      : null;
}

/// Where the options sit: the rows from [first] to [end], and their column.
class _OptionBlock {
  final int selected, labelCol, submitRow;
  final bool numbered;
  late int first = selected, end = selected;
  bool above = false, below = false;
  _OptionBlock(this.selected, this.labelCol, this.numbered, this.submitRow);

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
    for (var i = selected - 1; i >= 0 && lowest != 1; i--) {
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
    for (var i = selected + 1; i < footer; i++) {
      final line = lines[i], text = line.trim();
      if (text.isEmpty) continue;
      if (_hiddenOptions.hasMatch(text)) {
        below = true;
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
    needsText: !submit && _freeText.hasMatch(label),
  );
}

String _join(String a, String b) => a.isEmpty ? b : '$a $b';

/// The options in [block]; empty for check boxes Paddock cannot drive, null
/// when the rows are not a list of choices.
List<_Row>? _options(
  AgentScreen screen,
  List<String> lines,
  _OptionBlock block,
) {
  final options = <_Row>[];
  int? lastNumber;
  for (var i = block.first; i <= block.end; i++) {
    final raw = lines[i], line = raw.trim();
    if (line.isEmpty ||
        _rule.hasMatch(line) ||
        _hiddenOptions.hasMatch(line) ||
        _moreItems.hasMatch(line)) {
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

/// The questions of a dialog that asks several.
List<AgentDialogTab> _tabs(List<String> lines, int first) {
  for (var i = first - 1; i >= 0 && i > first - 14; i--) {
    if (_tabRow.hasMatch(lines[i])) {
      return [
        for (final m in _tabItem.allMatches(lines[i]))
          if (m[1] != '✔' || m[2]!.trim() != 'Submit')
            AgentDialogTab(
              m[2]!.trim(),
              answered: m[1] == '☒' || m[1] == '☑',
            ),
      ];
    }
    final ask = _askRow.firstMatch(lines[i]);
    if (ask == null) continue;
    if (ask[1]!.contains('·')) return [AgentDialogTab(ask[2]!.trim())];
    // A narrow terminal wraps the tabs onto the next rows.
    final items = ask[2]!.trim().split(RegExp(r'\s{2,}'));
    for (var j = i + 1; j < first && lines[j].trim().isNotEmpty; j++) {
      items.addAll(lines[j].trim().split(RegExp(r'\s{2,}')));
    }
    return [
      for (final item in items)
        if (item != 'Submit')
          AgentDialogTab(
            item.replaceFirst(RegExp(r'\s*✔$'), ''),
            answered: item.endsWith('✔'),
          ),
    ];
  }
  return const [];
}

/// The question above the options: up to three paragraphs, nearest last,
/// stopping at a rule, the dialog's header or the CLI's banner. Paragraphs are
/// separated by a blank line, and a row that did not wrap keeps its own line.
String _title(
  AgentScreen screen,
  List<String> lines,
  int first,
  AgentDialogProfile profile,
) {
  final nearest = <String>[]; // nearest paragraph first
  var current = <String>[];
  void flush() {
    if (current.isNotEmpty) nearest.add(current.join().trim());
    current = [];
  }

  for (var i = first - 1; i >= 0 && nearest.length < 3; i--) {
    // Long questions and commands have a bar down their left side.
    final t = lines[i].trim().replaceFirst(RegExp(r'^│\s*'), '');
    if (t.isEmpty) {
      flush();
    } else if (_hiddenOptions.hasMatch(t)) {
      continue;
    } else if (_dashes.hasMatch(t)) {
      // A permission prompt draws its command between dashed rules.
      flush();
    } else if (_askRow.hasMatch(lines[i])) {
      // Rows between the header and the blank under it are wrapped tabs.
      current = [];
      break;
    } else if (profile.banner.hasMatch(t)) {
      // The rows under the banner name the folder and mode.
      current = [];
      break;
    } else if (_rule.hasMatch(t) || _tabRow.hasMatch(t)) {
      break;
    } else {
      final own = screen.styles != null && i > 0 && !screen.wrapsAbove(i);
      final text = t.replaceAll(RegExp(r'\s{2,}'), ' ');
      current.insert(0, '${own ? '\n' : ' '}$text');
    }
  }
  flush();
  if (nearest.isEmpty) return '';
  String cut(String text, int limit) =>
      text.length > limit ? '${text.substring(0, limit - 1)}…' : text;
  final context = cut(nearest.skip(1).toList().reversed.join('\n\n'), 400);
  return [if (context.isNotEmpty) context, cut(nearest.first, 600)].join('\n\n');
}
