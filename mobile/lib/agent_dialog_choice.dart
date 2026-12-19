import 'package:flutter/material.dart';

import 'agent_dialog.dart';
import 'dock_style.dart';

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
  const AgentDialogTitle(this.title, {super.key});

  @override
  Widget build(BuildContext context) {
    final cut = title.lastIndexOf('\n\n');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (cut > 0)
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: Text(title.substring(0, cut), style: _detail),
          ),
        Text(cut > 0 ? title.substring(cut + 2) : title, style: _label),
      ],
    );
  }
}

/// One row of a dialog: its number or tick box, label and description. The row
/// the CLI's selector is on grows and glows.
class AgentDialogChoice extends StatelessWidget {
  final AgentDialogOption option;
  final bool selected;
  final VoidCallback onTap;
  const AgentDialogChoice({
    super.key,
    required this.option,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final ticked = option.needsText ? null : option.checked;
    final still = MediaQuery.disableAnimationsOf(context);
    final radius = BorderRadius.circular(DockRadius.inset);
    return Semantics(
      button: ticked == null,
      checked: ticked,
      selected: selected,
      label: [
        option.label,
        if (option.needsText) 'type your answer',
        if (option.detail.isNotEmpty) option.detail,
      ].join(', '),
      excludeSemantics: true,
      onTap: onTap,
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
                onTap: onTap,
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
                                  Text(option.label, style: _label),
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
  final VoidCallback onTap;
  const AgentDialogMore({super.key, required this.down, required this.onTap});

  @override
  Widget build(BuildContext context) => TextButton.icon(
    onPressed: onTap,
    icon: Icon(down ? Icons.expand_more : Icons.expand_less, size: 20),
    label: Text(down ? 'More choices below' : 'More choices above'),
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
