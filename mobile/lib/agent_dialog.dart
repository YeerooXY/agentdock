/// A choice dialog drawn by a CLI: its options and the active selection.
class AgentDialogOption {
  /// Label with its number, selector and check mark removed.
  final String label;

  /// Description beside or beneath the label.
  final String detail;

  /// The CLI's own option number, when it numbers options.
  final int? number;

  /// Choosing this row starts free typing, so Paddock only moves to it.
  final bool needsText;

  /// Ticked state in a pick-several list (`[ ]` / `[✔]`); null elsewhere.
  final bool? checked;

  /// The Submit or Next row under a pick-several list.
  final bool submit;
  const AgentDialogOption(
    this.label, {
    this.detail = '',
    this.number,
    this.needsText = false,
    this.checked,
    this.submit = false,
  });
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

  /// A short screen left options out above or below the visible ones.
  final bool moreAbove, moreBelow;
  const AgentDialog(
    this.title,
    this.options,
    this.selected,
    this.footer, {
    this.unsupported,
    this.tabs = const [],
    this.moreAbove = false,
    this.moreBelow = false,
  });

  AgentDialog select(int row) => AgentDialog(
    title,
    options,
    row,
    footer,
    unsupported: unsupported,
    tabs: tabs,
    moreAbove: moreAbove,
    moreBelow: moreBelow,
  );

  bool get partial => moreAbove || moreBelow;

  /// A pick-several list: rows tick on Space and a Submit row confirms.
  bool get multiple => options.any((o) => o.checked != null);

  /// Title and labels only. The selector, descriptions and previews change as
  /// the selection moves.
  String get signature =>
      '$title\n${options.map((o) => '${o.number ?? ''}${o.label}').join('\n')}';

  /// Whether [other] shows the same dialog, read at another moment. Moving the
  /// selector scrolls a short screen, which cuts the start off the title and
  /// hides options, and shortens the label of a row that can be edited.
  bool sameAs(AgentDialog other) {
    if (!title.endsWith(other.title) && !other.title.endsWith(title)) {
      return false;
    }
    if (!partial && !other.partial && options.length != other.options.length) {
      return false;
    }
    String plain(String label) => label.replaceAll(RegExp(r'[\s…]'), '');
    for (final (i, o) in other.options.indexed) {
      final row = partial || other.partial || o.number != null ? indexOf(o) : i;
      if (row < 0) {
        if (!partial && !other.partial) return false;
        continue;
      }
      final a = plain(options[row].label), b = plain(o.label);
      if (!a.startsWith(b) && !b.startsWith(a)) return false;
    }
    return true;
  }

  /// The row of [option] in this view, or -1 while the screen hides it.
  int indexOf(AgentDialogOption option) => options.indexWhere(
    (o) => option.submit
        ? o.submit
        : option.number != null
        ? o.number == option.number
        : !o.submit && o.label == option.label,
  );
}
