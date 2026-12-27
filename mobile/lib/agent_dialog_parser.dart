import 'package:xterm/xterm.dart';

import 'agent_dialog.dart';
import 'agent_menu.dart' show clearHintArrow;
import 'agent_profiles.dart';
import 'agent_screen.dart';

export 'agent_dialog.dart';
export 'agent_profiles.dart' show AgentDialogProfile;

part 'agent_dialog_options.dart';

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
  r'^(type something|type your|other\b|(enter|write) (a|your)\b|tell claude\b)',
  caseSensitive: false,
);
final _tick = RegExp(r'^\[([ xX✓✔])\]\s+(.*)$');
final _tickRow = RegExp(r'^(\s*(?:\S\s+)?)(\d{1,2}[.)]\s+)?\[[ xX✓✔]\]\s');

/// "↑ 2 more", "↓ 4 more", "+1 more option" and Codex's bare arrow stand in
/// for hidden options; "↑ 2 more lines" for a question that does not fit
/// either. "↑ 2 more lines · +3 more options" says both.
final _hiddenOptions = RegExp(
  r'^(?:[↑↓+]\s*\d+ more( options?)?|[↑↓]|[↑↓]\s*\d+ more lines? · \+.*)$',
);
final _hiddenCount = RegExp(r'\+(\d+) more options?$');
final _hiddenLines = RegExp(
  r'^[↑↓]\s*\d+ more lines?(?: · \+\d+ more options?)?$',
);
final _moreItems = RegExp(r'^…\s*\+\d+ ');

/// "… +3 lines (ctrl+o to see more)" in the middle of a long path.
final _foldedLines = RegExp(r'^… \+\d+ lines? \(');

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

/// A question of Codex ends with "enter to submit answer | esc to interrupt".
/// A low console adds "option 1/4" and can cut off the part about Esc.
final _submits = RegExp(r'\benter to submit\b', caseSensitive: false);
final _position = RegExp(r'\boption \d+/(\d+)\b');

/// "Question 1/3 (2 unanswered)" above a question of Codex, in a low console
/// "page 1/2 · Q1/3". The brackets change with every key, and a single question
/// needs no number.
final _counter = RegExp(
  r'^(?:((?:Question|Field) \d+/(\d+))(?: \(.*\))?|page \d+/\d+ · Q\d+/\d+)$',
);

/// "[… 11 lines] ctrl+a view all": Codex left out part of a request. That key
/// opens a view of its own, with "/ E X E C / / /" on top and how far it is
/// scrolled in the last rule.
final _viewAll = RegExp(r'^\[… \d+ lines?\] ctrl\+a view all$');
final _viewTop = RegExp(r'^/( [A-Z]){3,} /');
final _viewEnd = RegExp(r'^─+ (\d+)% ─+$');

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

/// Claude's question about its plan. A low console shows one choice at a time
/// without a hint, and cuts off the closing line.
final _planQuestion = RegExp(
  r'^would you like to proceed\?$',
  caseSensitive: false,
);

/// The closing line of Claude's permission questions, whose last choice is
/// "No". "tab to amend" stands there while the first or the last is marked.
final _permission = RegExp(
  r'^(?:(tab to amend) · .*|(enter to confirm) · )?esc to cancel$',
  caseSensitive: false,
);
final _no = RegExp(r'^No\b');

/// The start of a row that goes on with a sentence.
final _lowerCase = RegExp(r'^\p{Ll}', unicode: true);
final _claude = RegExp(r'\bClaude$');
final _code = RegExp(r'^Code\b');
final _address = RegExp(r'^\S+@');

/// "shift+tab to approve with this feedback" under a choice.
final _keyHint = RegExp(r'^(shift|ctrl|alt)\+\S+ to ');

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
  if (_fullView(lines, provider) case final view?) return view;
  final footer = _footer(lines, profile);
  if (footer == null) return null;
  final asks = _permission.firstMatch(footer.text);
  final block =
      _OptionBlock.find(lines, footer.start, profile) ??
      (asks == null || asks[2] != null
          ? null
          : _OptionBlock.unmarked(lines, footer.start));
  if (block == null) return null;
  final (:title, :clipped, :cutOff) = block.cut
      ? (title: '', clipped: null, cutOff: false)
      : _title(screen, lines, block.first, profile);
  final options = _options(screen, lines, block);
  if (options == null) return null;
  if (block.cut) {
    final next = options.firstOrNull?.number;
    options.insert(0, _Row(-1, '', number: next == null ? null : next - 1));
  }
  if (block.selected < 0 && asks?[1] != null) {
    options.insert(0, _Row(-1, 'Yes', number: 1));
    block.above = false;
  }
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
  // Without a closing line only the question tells a dialog from a message.
  if (footer.text.isEmpty && title.isEmpty) return null;
  final count = int.tryParse(_position.firstMatch(footer.text)?[1] ?? '');
  final closing = footer.start > 0 ? lines[footer.start - 1].trim() : '';
  final hidden = lines
      .skip(footer.start > 0 ? footer.start - 1 : 0)
      .any((l) => _hiddenLines.hasMatch(l.trim()));
  if (count != null) {
    block.below = (options.last.number ?? count) < count;
  } else if (asks != null &&
      hidden &&
      (title.isEmpty || title.contains('Do you want to '))) {
    block.below ??= !_no.hasMatch(options.last.label);
  } else if (_planQuestion.hasMatch(title)
      ? hidden || options.length == 1
      : hidden && options.length == 1) {
    // Claude Code counts all hidden rows. Only the last choice takes own words.
    block.below ??= !options.last.option.needsText;
  } else if (provider == 'codex' &&
      closing.isNotEmpty &&
      !_submits.hasMatch(footer.text)) {
    // Codex gives no hint, but drops the empty row at the end.
    block.below ??= true;
  }
  final below = block.below ?? false;
  if (options.length < 2 && !block.above && !below) return null;
  return AgentDialog(
    title,
    [for (final o in options) o.option],
    selected,
    footer.text,
    tabs: _tabs(lines, block.first),
    moreAbove: block.above,
    moreBelow: below,
    // Claude Code draws a rule above everything that belongs to its question.
    clipped: provider == 'codex' ? clipped == true : clipped != false,
    cutOff: cutOff,
  );
}

AgentDialog? _fullView(List<String> lines, String provider) {
  final last = lines.lastWhere((l) => l.trim().isNotEmpty, orElse: () => '');
  if (provider != 'codex' || !last.endsWith('q close')) return null;
  final top = lines.indexWhere(_viewTop.hasMatch);
  final end = lines.lastIndexWhere(_viewEnd.hasMatch);
  if (top < 0 || end < top) return null;
  return AgentDialog(
    // "~" stands for a row under the end of the text.
    lines.sublist(top + 1, end).where((l) => l != '~').join('\n').trimRight(),
    const [],
    0,
    last.trim(),
    moreBelow: _viewEnd.firstMatch(lines[end])![1] != '100',
    fullView: true,
  );
}

({int start, String text})? _footer(
  List<String> lines,
  AgentDialogProfile profile,
) {
  // Moving the selector can leave the count of hidden rows under this line.
  final last = lines.lastIndexWhere(
    (l) => l.trim().isNotEmpty && !_hiddenLines.hasMatch(l.trim()),
  );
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
  if ((_notDialog.hasMatch(text) && !_submits.hasMatch(text)) ||
      _readOnly.hasMatch(text) ||
      (_closes.hasMatch(text) && !_chooses.hasMatch(text))) {
    return null;
  }
  if (_esc.hasMatch(lines[last]) ||
      _submits.hasMatch(text) ||
      (start < last && _wrapsEsc.hasMatch(lines[last - 1]))) {
    return (start: start, text: text);
  }
  // Claude's older answer review ends at its options, without a footer.
  return lines.any(
        (l) =>
            _answerReview.hasMatch(l.trim()) ||
            _planQuestion.hasMatch(l.trim()),
      )
      ? (start: last + 1, text: '')
      : null;
}

/// The questions of a dialog that asks several.
List<AgentDialogTab> _tabs(List<String> lines, int first) {
  for (var i = first - 1; i >= 0 && i > first - 14; i--) {
    if (_tabRow.hasMatch(lines[i])) {
      return [
        for (final m in _tabItem.allMatches(lines[i]))
          if (m[1] != '✔' || m[2]!.trim() != 'Submit')
            AgentDialogTab(m[2]!.trim(), answered: m[1] == '☒' || m[1] == '☑'),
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
/// `clipped` tells whether part of it is missing, null when nothing shows it.
/// `cutOff` tells whether the screen begins in the middle of it.
({String title, bool? clipped, bool cutOff}) _title(
  AgentScreen screen,
  List<String> lines,
  int first,
  AgentDialogProfile profile,
) {
  final nearest = <String>[]; // nearest paragraph first
  var current = <String>[];
  bool? clipped;
  void flush() {
    if (current.isNotEmpty) nearest.add(current.join().trim());
    current = [];
  }

  var i = first - 1, dashes = 0;
  for (; i >= 0 && nearest.length < 3; i--) {
    // Long questions and commands have a bar down their left side.
    final t = lines[i].trim().replaceFirst(RegExp(r'^│\s*'), '');
    if (t.isEmpty) {
      flush();
    } else if (_hiddenOptions.hasMatch(t)) {
      continue;
    } else if (_viewAll.hasMatch(t)) {
      clipped = true;
    } else if (_dashes.hasMatch(t)) {
      // A permission prompt draws its command between dashed rules.
      if (++dashes == 2) clipped ??= false;
      flush();
    } else if (_askRow.hasMatch(lines[i])) {
      // Rows between the header and the blank under it are wrapped tabs.
      current = [];
      clipped = false;
      break;
    } else if (_counter.firstMatch(t) case final counter?) {
      if (current.isNotEmpty) current.first = '\n${current.first.trimLeft()}';
      if ((counter[2] ?? '1') != '1') current.insert(0, '\n${counter[1]}');
      break;
    } else if (t == 'Environment: local') {
      continue;
    } else if (profile.banner.hasMatch(t)) {
      // The rows under the banner name the folder and mode.
      current = [];
      break;
    } else if (_rule.hasMatch(t) || _tabRow.hasMatch(t)) {
      clipped ??= false;
      break;
    } else {
      if (_foldedLines.hasMatch(t)) clipped = true;
      final own = screen.styles != null && i > 0 && !screen.wrapsAbove(i);
      final text = t.replaceAll(RegExp(r'\s{2,}'), ' ');
      current.insert(0, '${own ? '\n' : ' '}$text');
    }
  }
  final cutOff =
      i < 0 && current.isNotEmpty && _lowerCase.hasMatch(current.first.trim());
  flush();
  if (nearest.isEmpty) return (title: '', clipped: clipped, cutOff: false);
  String cut(String text, int limit) =>
      text.length > limit ? '${text.substring(0, limit - 1)}…' : text;
  final before = nearest.skip(1).toList().reversed.join('\n\n');
  final context = cut(before, 400);
  return (
    title: [
      if (context.isNotEmpty) context,
      cut(nearest.first, 600),
    ].join('\n\n'),
    clipped: before.length > 400 ? true : clipped,
    cutOff: cutOff,
  );
}
