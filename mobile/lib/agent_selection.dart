class AgentSelection {
  final String? model, effort;
  final int at;
  final bool pending;
  const AgentSelection({this.model, this.effort, this.at = 0, this.pending = false});
  factory AgentSelection.fromSession(Map session) {
    final requested = session['requestedSettings'];
    if (requested is Map && requested['status'] == 'awaiting-provider' &&
        ((requested['at'] as num?)?.toInt() ?? 0) > ((session['settingsAt'] as num?)?.toInt() ?? 0)) {
      return AgentSelection(model: requested['model'] as String?, effort: requested['effort'] as String?,
        at: (requested['at'] as num?)?.toInt() ?? 0, pending: true);
    }
    return AgentSelection(
    model: session['model'] as String?,
    effort: session['effort'] as String?,
    at: (session['settingsAt'] as num?)?.toInt() ?? 0,
    );
  }
}

String effortLabel(String value) => value == 'xhigh'
    ? 'Extra high'
    : value.isEmpty
    ? value
    : '${value[0].toUpperCase()}${value.substring(1)}';

String modelLabel(String value) {
  final gpt = RegExp(r'^gpt-(\d+(?:\.\d+)?)-(sol|terra|astra|luna)$')
      .firstMatch(value);
  if (gpt != null) return '${gpt[1]} ${effortLabel(gpt[2]!)}';
  final gemini = RegExp(r'^gemini-(?:[\d.]+-)?([a-z]+)$').firstMatch(value);
  if (gemini != null) return 'Gemini ${effortLabel(gemini[1]!)}';
  // A model has one number or two, and sometimes the day it was made.
  final claude = RegExp(
    r'^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$',
  ).firstMatch(value);
  if (claude == null) return value;
  final version = [claude[2]!, ?claude[3]].join('.');
  return '${effortLabel(claude[1]!)} $version';
}

// A menu disappearing does not confirm a setting. Read the explicit CLI response.
AgentSelection? selectionConfirmation(String text) {
  final matches = RegExp(
    r'(?:Model changed to|Switched to model|Set model to)\s+`?([a-zA-Z0-9][a-zA-Z0-9._:/\[\]@+-]*)`?([^\n]*)',
    caseSensitive: false,
  ).allMatches(text);
  if (matches.isEmpty) return null;
  final last = matches.last;
  final effort = RegExp(
    r'\b(none|minimal|low|medium|high|xhigh|max|ultra)\b',
    caseSensitive: false,
  ).firstMatch(last[2] ?? '')?[1]?.toLowerCase();
  return AgentSelection(model: last[1], effort: effort);
}

/// Claude names the effort beside its status ("◐ medium · /effort") and in
/// command replies ("Set effort level to low ..."). Either order counts.
bool claudeShowsEffort(String screen, String effort) {
  final level = RegExp.escape(effort);
  return RegExp('effort[^\\n]{0,30}\\b$level\\b', caseSensitive: false)
          .hasMatch(screen) ||
      RegExp('\\b$level\\b[^\\n]{0,12}/effort').hasMatch(screen);
}
