import 'package:flutter/material.dart';

import 'agent_dialog.dart';
import 'dock_style.dart';
import 'features/console/console_chat_items.dart' show ChatCode;

const _label = TextStyle(
  fontSize: 15,
  height: 1.3,
  fontWeight: FontWeight.w600,
  color: consoleText,
);
const _detail = TextStyle(fontSize: 13, height: 1.35, color: muted);

/// What is being asked. Anything before the question itself, such as the
/// command a permission prompt is about, is drawn quieter above it.
class AgentDialogTitle extends StatelessWidget {
  final String title;

  /// The command, file or plan in full. It takes the place of what the screen
  /// shows above the question, when that is only a part of it.
  final String request;

  /// See [AgentDialog.cutOff].
  final bool cutOff;
  const AgentDialogTitle(
    this.title, {
    super.key,
    this.request = '',
    this.cutOff = false,
  });

  static String _plain(String text) => text.replaceAll(RegExp(r'\s'), '');

  @override
  Widget build(BuildContext context) {
    final title = cutOff && request.isEmpty ? '… ${this.title}' : this.title;
    // The question itself can be off the screen.
    final cut = title.lastIndexOf('\n\n');
    final before = cut > 0 ? title.substring(0, cut) : '';
    final whole = _plain(before).contains(_plain(request));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (!whole)
          AgentDialogText(request, key: ValueKey(request))
        else if (before.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: Text(before, style: _detail),
          ),
        if (title.isNotEmpty)
          Text(cut > 0 ? title.substring(cut + 2) : title, style: _label),
      ],
    );
  }
}

/// The text a question is about: its first rows, and all of it on request.
class AgentDialogText extends StatefulWidget {
  final String text;
  const AgentDialogText(this.text, {super.key});

  @override
  State<AgentDialogText> createState() => _AgentDialogTextState();
}

class _AgentDialogTextState extends State<AgentDialogText> {
  bool _all = false;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      // The question and its answers stay in reach, also on a phone's side.
      final rows = MediaQuery.sizeOf(context).height < 600 ? 3 : 6;
      final long = ChatCode.exceeds(context, widget.text, box.maxWidth, rows);
      return Padding(
        padding: EdgeInsets.only(bottom: long ? 2 : 10),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ChatCode(
              text: widget.text,
              wrap: true,
              maxLines: _all ? null : rows,
            ),
            if (long)
              TextButton.icon(
                onPressed: () => setState(() => _all = !_all),
                icon: Icon(
                  _all ? Icons.unfold_less : Icons.unfold_more,
                  size: 20,
                ),
                label: Text(_all ? 'Show less' : 'Show all'),
              ),
          ],
        ),
      );
    },
  );
}

/// One row of a dialog: its number or tick box, label and description. The row
/// the CLI's selector is on grows and glows. A row nobody can read says so and
/// cannot be chosen.
class AgentDialogChoice extends StatelessWidget {
  static const unreadable =
      'This choice is too long for this console. Make it larger on the PC to read it.';
  final AgentDialogOption option;
  final bool selected;
  final VoidCallback onTap;
  final FocusNode? focusNode;
  const AgentDialogChoice({
    super.key,
    required this.option,
    required this.selected,
    required this.onTap,
    this.focusNode,
  });

  @override
  Widget build(BuildContext context) {
    final ticked = option.needsText ? null : option.checked;
    final still = MediaQuery.disableAnimationsOf(context);
    final radius = BorderRadius.circular(DockRadius.inset);
    final tap = option.hidden ? null : onTap;
    return Semantics(
      button: ticked == null && tap != null,
      checked: ticked,
      selected: selected,
      label: [
        option.hidden ? unreadable : option.label,
        if (option.needsText) 'type your answer',
        if (option.detail.isNotEmpty) option.detail,
      ].join(', '),
      excludeSemantics: true,
      onTap: tap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 3),
        child: AnimatedScale(
          scale: selected && !still ? 1.01 : 1,
          duration: still ? Duration.zero : const Duration(milliseconds: 160),
          child: AnimatedContainer(
            duration: still ? Duration.zero : const Duration(milliseconds: 160),
            decoration: BoxDecoration(
              borderRadius: radius,
              gradient: option.submit ? dockGradient : null,
              color: option.submit
                  ? null
                  : Color.alphaBlend(
                      blue.withValues(alpha: selected ? .26 : 0),
                      const Color(0xff1b1e2c),
                    ),
              boxShadow: [
                BoxShadow(
                  color: blue.withValues(alpha: selected ? .38 : 0),
                  blurRadius: 10,
                ),
              ],
            ),
            child: Material(
              type: MaterialType.transparency,
              child: InkWell(
                onTap: tap,
                focusNode: focusNode,
                borderRadius: radius,
                child: Container(
                  constraints: const BoxConstraints(minHeight: 48),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 10,
                  ),
                  child: option.submit
                      ? Center(
                          heightFactor: 1,
                          child: Text(
                            option.label,
                            style: _label.copyWith(color: ink),
                          ),
                        )
                      : Row(
                          crossAxisAlignment: option.detail.isEmpty
                              ? CrossAxisAlignment.center
                              : CrossAxisAlignment.start,
                          children: [
                            if (_lead(ticked) case final lead?) ...[
                              SizedBox(width: 22, child: lead),
                              const SizedBox(width: 10),
                            ],
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  option.hidden
                                      ? const Text(unreadable, style: _detail)
                                      : Text(option.label, style: _label),
                                  if (option.detail.isNotEmpty)
                                    Padding(
                                      padding: const EdgeInsets.only(top: 3),
                                      child: Text(
                                        option.detail,
                                        style: _detail,
                                      ),
                                    ),
                                ],
                              ),
                            ),
                          ],
                        ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget? _lead(bool? ticked) {
    if (option.needsText) {
      return const Icon(Icons.edit_outlined, size: 20, color: muted);
    }
    if (ticked != null) {
      return Icon(
        ticked ? Icons.check_box : Icons.check_box_outline_blank,
        size: 22,
        color: ticked ? pink : muted,
      );
    }
    final number = option.number;
    return number == null
        ? null
        : Text(
            '$number',
            textAlign: TextAlign.center,
            style: _label.copyWith(color: selected ? pink : muted),
          );
  }
}

/// Stands in for options a short terminal hides; a tap scrolls to them.
class AgentDialogMore extends StatelessWidget {
  final bool down;
  final String? label;
  final VoidCallback onTap;
  const AgentDialogMore({
    super.key,
    required this.down,
    this.label,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) => TextButton.icon(
    onPressed: onTap,
    icon: Icon(down ? Icons.expand_more : Icons.expand_less, size: 20),
    label: Text(label ?? (down ? 'More choices below' : 'More choices above')),
  );
}

/// Which questions of a several-question dialog are answered.
class AgentDialogProgress extends StatelessWidget {
  final List<AgentDialogTab> tabs;
  const AgentDialogProgress({super.key, required this.tabs});

  @override
  Widget build(BuildContext context) {
    final done = tabs.where((t) => t.answered).length;
    return Semantics(
      label: '$done of ${tabs.length} questions answered',
      excludeSemantics: true,
      child: Wrap(
        spacing: 6,
        runSpacing: 6,
        children: [
          for (final tab in tabs)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(DockRadius.small),
                color: tab.answered
                    ? blue.withValues(alpha: .26)
                    : const Color(0xff1b1e2c),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (tab.answered) ...[
                    Icon(Icons.check, size: 14, color: pink),
                    const SizedBox(width: 4),
                  ],
                  Text(
                    tab.label,
                    style: TextStyle(
                      fontSize: 12,
                      color: tab.answered ? consoleText : muted,
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
