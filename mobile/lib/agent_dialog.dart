import 'agent_menu.dart' show clearHintArrow;
import 'agent_profiles.dart';

export 'agent_profiles.dart' show AgentDialogProfile;

/// A choice dialog drawn by a CLI: its options and the active selection.
///
/// Parsing is structural and per provider. A screen counts only when exactly
/// one option carries the selector, the options share one text column, and an
/// Esc footer closes the screen. Anything else stays in the terminal.
class AgentDialogOption {
  /// Label with its number, selector and check mark removed.
  final String label;

  /// Wrapped description rows beneath the label.
  final String detail;

  /// The CLI's own option number, when it numbers options.
  final int? number;

  /// Choosing this row starts free typing, so Paddock only moves to it.
  final bool needsText;

  /// Ticked state in a pick-several list (`[ ]` / `[✔]`); null elsewhere.
  final bool? checked;

  /// The Submit row under a pick-several list.
  final bool submit;
  const AgentDialogOption(
    this.label, {
    this.detail = '',
    this.number,
    this.needsText = false,
    this.checked,
    this.submit = false,
  });

  AgentDialogOption withDetail(String more) => AgentDialogOption(
    label,
    detail: [detail, more].where((s) => s.isNotEmpty).join(' '),
    number: number,
    needsText: needsText,
    checked: checked,
    submit: submit,
  );
}

/// One question in a dialog that asks several behind a tab row.
class AgentDialogTab {
  final String label;
  final bool answered;
  const AgentDialogTab(this.label, {this.answered = false});
}

class AgentDialog {
  final String title;
  final List<AgentDialogOption> options;
  final int selected;
  final String footer;

  /// Null when taps can drive the dialog; otherwise why they cannot.
  final String? unsupported;

  /// The questions in the tab row, without its Submit tab. Empty when the
  /// dialog asks one question without a tab row.
  final List<AgentDialogTab> tabs;
  const AgentDialog(
    this.title,
    this.options,
    this.selected,
    this.footer, {
    this.unsupported,
    this.tabs = const [],
  });

  /// A pick-several list: rows tick on Space and a Submit row confirms.
  bool get multiple => options.any((o) => o.checked != null);

  /// Title and labels only. The selector, descriptions and previews change as
  /// the selection moves.
  String get signature =>
      '$title\n${options.map((o) => '${o.number ?? ''}${o.label}').join('\n')}';
}

/// Providers whose dialogs Paddock can read, from the active screen profiles.
Map<String, AgentDialogProfile> get agentDialogProfiles =>
    AgentProfiles.current.dialogs;

final _rule = RegExp(r'^[\s─━═╌┄┈\-_▔▁]{8,}$');
final _numbered = RegExp(r'^(\d{1,2})[.)]\s+(.*)$');
final _checkbox = RegExp(r'^(\[[ xX✓✔]\]|[☐☑☒◯◉○●])\s');
final _freeText = RegExp(
  r'^(type something|type your|other\b|enter (a|your)\b|write (a|your)\b)',
  caseSensitive: false,
);
final _scrollHint = RegExp(r'^[↑↓]\s*\d+ more');
final _tick = RegExp(r'^\[([ xX✓✔])\]\s+(.*)$');
final _tabRow = RegExp(r'^\s*(←\s+)?[☐☑☒]\s+\S');
final _tabItem = RegExp(r'([☐☑☒✔])\s+(.+?)(?=\s{2,}|\s+[☐☑☒✔→]|\s*$)');
final _escWord = RegExp(r'\besc(ape)?\b', caseSensitive: false);

/// Reads [screen] (the viewport text) for [provider]'s dialog, or null.
AgentDialog? parseAgentDialog(
  String screen,
  String provider, {
  AgentProfiles? profiles,
}) {
  final profile = (profiles ?? AgentProfiles.current).dialogs[provider];
  if (profile == null) return null;
  final lines = screen
      .split('\n')
      .map((l) => clearHintArrow(l.trimRight()))
      .toList();
  var last = lines.length - 1;
  while (last >= 0 && lines[last].trim().isEmpty) {
    last--;
  }
  if (last < 0 ||
      RegExp(r'interrupt', caseSensitive: false).hasMatch(lines[last])) {
    return null;
  }
  // Claude's answer review ends at its options, without an Esc footer.
  final review =
      !_escWord.hasMatch(lines[last]) &&
      lines.any((l) => l.trim() == 'Review your answers');
  if (!review && !_escWord.hasMatch(lines[last])) return null;
  // A narrow terminal wraps the footer; rows ending in a separator continue it.
  var footerStart = review ? last + 1 : last;
  while (!review &&
      footerStart > 0 &&
      RegExp(r'[·|,]$').hasMatch(lines[footerStart - 1]) &&
      lines[footerStart - 1].trim().isNotEmpty) {
    footerStart--;
  }
  final footer = review
      ? ''
      : lines.sublist(footerStart, last + 1).map((l) => l.trim()).join(' ');

  int indent(String line) => line.length - line.trimLeft().length;
  String stripSelector(String line) {
    final t = line.trimLeft();
    return profile.selectors.contains(t.isEmpty ? '' : t[0])
        ? t.substring(1).trimLeft()
        : t;
  }

  // The Submit row under a pick-several list is drawn deeper than the options
  // ("❯    Submit"). Redraw it in the option column so it reads as a row.
  var submitRow = -1, submitNumbered = false;
  for (var i = footerStart - 1; i > 0 && submitRow < 0; i--) {
    if (stripSelector(lines[i]).trim() != 'Submit') continue;
    for (var j = i - 1; j >= 0 && j >= i - 4; j--) {
      final ref = RegExp(
        r'^(\s*(?:\S\s+)?)(\d{1,2}[.)]\s+)?\[[ xX✓✔]\]\s',
      ).firstMatch(lines[j]);
      if (ref == null) continue;
      final col = ref[1]!.length;
      final head = lines[i].trimLeft();
      final marked = profile.selectors.contains(head[0]);
      lines[i] = marked
          ? '${head[0]}${' ' * (col - 1)}Submit'
          : '${' ' * col}Submit';
      submitRow = i;
      submitNumbered = ref[2] != null;
      break;
    }
  }

  // The single selected row above the footer.
  var selectedRow = -1;
  for (var i = footerStart - 1; i >= 0; i--) {
    final t = lines[i].trimLeft();
    if (t.length > 1 && profile.selectors.contains(t[0]) && t[1] == ' ') {
      if (selectedRow != -1) return null;
      selectedRow = i;
    }
  }
  if (selectedRow < 0) return null;

  // Option text starts one selector width after the marker, past any check.
  final markerCol = indent(lines[selectedRow]);
  final afterMarker = lines[selectedRow].substring(markerCol + 1);
  final textCol =
      markerCol + 1 + (afterMarker.length - afterMarker.trimLeft().length);
  final markedBody = stripSelector(lines[selectedRow]);
  final markedChecked = markedBody.startsWith('✔');
  final checkWidth = markedChecked ? 2 : 0;

  // Unselected rows align with the marked row's label, which sits after any
  // check mark: "❯ ✔ Dark mode" aligns with "    Light mode".
  final labelCol = textCol + checkWidth;
  final numbered = selectedRow == submitRow
      ? submitNumbered
      : _numbered.hasMatch(markedBody.replaceFirst(RegExp(r'^✔\s*'), ''));

  bool optionStart(String line) {
    final t = line.trim();
    if (t.isEmpty || _scrollHint.hasMatch(t)) return false;
    // The current choice, when not selected, carries its check mark two
    // columns left of where labels start ("  ✔ Dark mode" above "❯   Light").
    if (t.startsWith('✔') && indent(line) + 2 == labelCol) return !numbered;
    if (indent(line) != labelCol) return false;
    return !numbered || _numbered.hasMatch(t) || t == 'Submit';
  }

  // Extend to the first and last option; descriptions are deeper rows, and
  // blank rows or rules may sit between groups (Claude's "Chat about this").
  var first = selectedRow, end = selectedRow;
  for (var i = selectedRow - 1; i >= 0; i--) {
    final line = lines[i];
    if (line.trim().isEmpty || _rule.hasMatch(line.trim())) {
      continue;
    }
    if (optionStart(line)) {
      first = i;
    } else if (indent(line) > labelCol) {
      continue;
    } else {
      break;
    }
  }
  for (var i = selectedRow + 1; i < footerStart; i++) {
    final line = lines[i];
    if (line.trim().isEmpty || _rule.hasMatch(line.trim())) continue;
    if (optionStart(line)) {
      end = i;
    } else if (indent(line) > labelCol) {
      // A description belongs to the option above it, even the last one.
      end = i;
    } else {
      break;
    }
  }

  final options = <AgentDialogOption>[];
  var selected = -1, lastNumber = 0;
  for (var i = first; i <= end; i++) {
    final raw = lines[i];
    final line = raw.trim();
    if (line.isEmpty || _rule.hasMatch(line)) continue;
    final starts = i == selectedRow || optionStart(raw);
    if (!starts) {
      if (options.isEmpty) continue;
      options[options.length - 1] = options.last.withDetail(line);
      continue;
    }
    var body = i == selectedRow ? markedBody : line;
    body = body.replaceFirst(RegExp(r'^✔\s*'), '');
    int? number;
    final m = _numbered.firstMatch(body);
    if (m != null) {
      number = int.parse(m[1]!);
      if (number <= lastNumber) return null;
      lastNumber = number;
      body = m[2]!;
    } else if (numbered && i != submitRow) {
      return null;
    }
    bool? checked;
    final tick = _tick.firstMatch(body);
    if (tick != null) {
      checked = tick[1] != ' ';
      body = tick[2]!;
    } else if (_checkbox.hasMatch(body)) {
      return AgentDialog(
        _title(lines, first, profile),
        const [],
        0,
        footer,
        unsupported: 'This dialog allows several choices. Use Terminal keys.',
      );
    }
    // Columns after two or more spaces hold a description, as in /model.
    final parts = body.split(RegExp(r'\s{2,}'));
    final label = parts.first.replaceFirst(RegExp(r'\s*✔$'), '').trim();
    final inline = parts.skip(1).join(' ').trim();
    if (i == selectedRow) selected = options.length;
    options.add(
      AgentDialogOption(
        label,
        detail: inline,
        number: number,
        needsText: i != submitRow && _freeText.hasMatch(label),
        checked: checked,
        submit: i == submitRow,
      ),
    );
  }
  if (selected < 0 || options.length < 2 || options.length > 30) return null;
  final title = _title(lines, first, profile);
  // Several questions share one dialog behind a tab row: "← ☒ Size ☐ Extras
  // ✔ Submit →". Enter on an answer moves to the next question by itself.
  final tabs = <AgentDialogTab>[];
  for (final line in lines.sublist(0, first).reversed.take(12)) {
    if (!_tabRow.hasMatch(line)) continue;
    for (final m in _tabItem.allMatches(line)) {
      final label = m[2]!.trim();
      if (m[1] == '✔' && label == 'Submit') continue;
      tabs.add(AgentDialogTab(label, answered: m[1] == '☒' || m[1] == '☑'));
    }
    break;
  }
  return AgentDialog(title, options, selected, footer, tabs: tabs);
}

/// The question above the options: up to three paragraphs, nearest last,
/// stopping at a rule or the CLI's banner.
String _title(List<String> lines, int first, AgentDialogProfile profile) {
  final nearest = <String>[]; // nearest paragraph first
  var current = <String>[];
  void flush() {
    if (current.isNotEmpty) nearest.add(current.join(' '));
    current = [];
  }

  for (var i = first - 1; i >= 0 && nearest.length < 3; i--) {
    final t = lines[i].trim();
    if (t.isEmpty) {
      flush();
    } else if (_rule.hasMatch(t) ||
        _tabRow.hasMatch(t) ||
        RegExp(r'^[▔▁]+$').hasMatch(t) ||
        profile.banner.hasMatch(t)) {
      current = [];
      break;
    } else {
      current.insert(0, t);
    }
  }
  flush();
  final text = nearest.reversed.join(' ');
  return text.length > 400 ? '${text.substring(0, 399)}…' : text;
}

/// Whether [terminalText] holds a dialog Paddock can drive for [provider].
AgentDialog? activeAgentDialog(String terminalText, String provider) {
  return parseAgentDialog(terminalText, provider);
}
