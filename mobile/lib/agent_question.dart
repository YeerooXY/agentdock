import 'agent_dialog.dart';

/// One question Claude is waiting on, as the PC reads it from the agent's own
/// record. The terminal hides options that do not fit; this has all of them.
class AgentQuestion {
  final String question, header;
  final bool multiple;

  /// An answer in the person's own words counts too.
  final bool typed;
  final List<({String label, String description})> options;
  const AgentQuestion(
    this.question,
    this.options, {
    this.header = '',
    this.multiple = false,
    this.typed = true,
  });

  static List<AgentQuestion> parse(Object? value) {
    if (value is! List) return const [];
    final result = <AgentQuestion>[];
    for (final q in value) {
      if (q is! Map || q['question'] is! String || q['options'] is! List) {
        return const [];
      }
      result.add(
        AgentQuestion(
          q['question'] as String,
          [
            for (final o in q['options'] as List)
              if (o is Map && o['label'] is String)
                (
                  label: o['label'] as String,
                  description: '${o['description'] ?? ''}',
                ),
          ],
          header: '${q['header'] ?? ''}',
          multiple: q['multiple'] == true,
          typed: q['typed'] != false,
        ),
      );
    }
    return result;
  }
}

/// Completes what the screen shows with the question from the PC.
///
/// The screen stays the authority on whether a dialog is open, which row is
/// selected and what is ticked. Ticks are remembered while their rows are
/// scrolled out of sight.
class AgentQuestionReader {
  List<AgentQuestion> questions = const [];
  final _ticks = <AgentQuestion, Map<int, bool>>{};

  void clear() {
    questions = const [];
    _ticks.clear();
  }

  /// [seen] with every option, or [seen] itself when no question fits it.
  AgentDialog complete(AgentDialog seen) {
    final q = questions.where((q) => _fits(q, seen)).firstOrNull;
    if (q == null) return seen;
    final ticks = _ticks[q] ??= {};
    final byNumber = <int, AgentDialogOption>{};
    AgentDialogOption? submit;
    for (final o in seen.options) {
      if (o.submit) submit = o;
      if (o.number == null) continue;
      byNumber[o.number!] = o;
      if (o.checked != null) ticks[o.number!] = o.checked!;
    }
    final count = q.options.length, typed = byNumber[count + 1];
    bool? tick(int number) => q.multiple ? ticks[number] ?? false : null;
    final options = [
      for (var i = 0; i < count; i++)
        AgentDialogOption(
          q.options[i].label,
          detail: q.options[i].description,
          number: i + 1,
          checked: tick(i + 1),
        ),
      // Claude adds this row to every question.
      AgentDialogOption(
        typed?.label ?? 'Type something else',
        number: count + 1,
        needsText: true,
        checked: tick(count + 1),
      ),
      if (q.multiple)
        submit ??
            AgentDialogOption(
              q == questions.last ? 'Submit' : 'Next',
              submit: true,
            ),
      for (final o in seen.options)
        if ((o.number ?? 0) > count + 1) o,
    ];
    final result = AgentDialog(
      q.question,
      options,
      0,
      seen.footer,
      tabs: questions.length < 2
          ? const []
          : [
              for (final (i, q) in questions.indexed)
                AgentDialogTab(
                  q.header.isEmpty ? '${i + 1}' : q.header,
                  answered: seen.tabs.any(
                    (t) => t.answered && t.label == q.header,
                  ),
                ),
            ],
    );
    final selected = result.indexOf(seen.options[seen.selected]);
    return selected < 0 ? seen : result.select(selected);
  }

  // Wrapping adds spaces and can break long words, so compare without them.
  static String _plain(String text) =>
      text.replaceAll(RegExp(r'[\s│]'), '').toLowerCase();

  static bool _fits(AgentQuestion q, AgentDialog seen) {
    // A short screen cuts the start off a long question.
    final title = _plain(seen.title), asked = _plain(q.question);
    if (title.isEmpty || !(asked.endsWith(title) || title.endsWith(asked))) {
      return false;
    }
    return seen.options.every((o) {
      final n = o.number;
      return n == null ||
          n > q.options.length ||
          _plain('${o.label}${o.detail}')
              .startsWith(_plain(q.options[n - 1].label));
    });
  }
}
