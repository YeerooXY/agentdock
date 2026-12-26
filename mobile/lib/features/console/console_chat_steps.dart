import 'package:flutter/material.dart';

import '../../console_overview.dart';
import '../../dock_style.dart';
import 'console_chat_items.dart';

/// One line of the chat: a message or a step, or the row that stands for a run
/// of steps.
typedef ChatLine = ({
  Map<String, dynamic>? item,
  List<Map<String, dynamic>> folded,
  bool earlier,
});

/// A long run of steps takes one row until it is [open]. The newest two of the
/// run that is still going on stay visible. A step with [apart] never folds.
List<ChatLine> chatLines(
  List<Map<String, dynamic>> items,
  Set<String> open,
  bool Function(Map<String, dynamic> item) apart,
) {
  final lines = <ChatLine>[];
  var run = <Map<String, dynamic>>[];
  void close({required bool last}) {
    final hidden = run.length - (last ? 2 : 0);
    if (hidden >= 3) {
      final folded = run.sublist(0, hidden);
      lines.add((item: null, folded: folded, earlier: last));
      if (!open.contains(stepsId(folded))) run = run.sublist(hidden);
    }
    lines.addAll([
      for (final item in run) (item: item, folded: const [], earlier: false),
    ]);
    run = [];
  }

  for (final item in items) {
    if (item['kind'] == 'tool' && !apart(item)) {
      run.add(item);
    } else {
      close(last: false);
      lines.add((item: item, folded: const [], earlier: false));
    }
  }
  close(last: true);
  return lines;
}

String stepsId(List<Map<String, dynamic>> folded) =>
    'steps:${folded.first['id']}';

/// What a step without a result does, by the state of its console. Reading a
/// question turns "needs you" into "open", and the question is still there.
String unfinishedStep(Object? state) => switch (state) {
  'active' => 'running',
  'attention' || 'open' => 'waiting',
  _ => 'stopped',
};

/// The mark in front of a step.
class _StepMark extends StatelessWidget {
  const _StepMark(this.status, {this.done = Icons.check, this.color = muted});
  final String status;
  final IconData done;
  final Color color;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 20,
    child: Center(
      child: switch (status) {
        // Reduced motion shows a still mark in place of the spinner.
        'running' when MediaQuery.disableAnimationsOf(context) => Icon(
          Icons.pending_outlined,
          size: 18,
          color: blue,
        ),
        'running' => SizedBox.square(
          dimension: 16,
          child: CircularProgressIndicator(strokeWidth: 2, color: blue),
        ),
        'waiting' => Icon(
          Icons.pause_circle_outline,
          size: 18,
          color: consoleStateLabel(const {'state': 'attention'}).$2,
        ),
        'error' => const Icon(
          Icons.error_outline,
          size: 18,
          color: Color(0xffff8a8a),
        ),
        'stopped' => const Icon(
          Icons.stop_circle_outlined,
          size: 18,
          color: muted,
        ),
        _ => Icon(done, size: 18, color: color),
      },
    ),
  );
}

/// A row that opens: a mark, what it says, and an arrow.
class _ChatRow extends StatelessWidget {
  const _ChatRow({
    required this.label,
    required this.mark,
    required this.child,
    this.open,
    this.onTap,
    this.details,
  });
  final String label;
  final Widget mark, child;

  /// Null when there is nothing to open.
  final bool? open;
  final VoidCallback? onTap;
  final Widget? details;

  @override
  Widget build(BuildContext context) {
    final still = MediaQuery.disableAnimationsOf(context);
    final motion = still ? Duration.zero : const Duration(milliseconds: 180);
    final below = details ?? const SizedBox(width: double.infinity);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: const Color(0x14ffffff),
        borderRadius: BorderRadius.circular(DockRadius.control),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            button: onTap != null,
            expanded: open,
            label: label,
            excludeSemantics: true,
            child: InkWell(
              borderRadius: BorderRadius.circular(DockRadius.control),
              onTap: onTap,
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 44),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 8,
                  ),
                  child: Row(
                    children: [
                      mark,
                      const SizedBox(width: 10),
                      Expanded(child: child),
                      if (open != null)
                        AnimatedRotation(
                          turns: open! ? .5 : 0,
                          duration: motion,
                          child: const Icon(
                            Icons.expand_more,
                            color: muted,
                            size: 20,
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          // AnimatedSize cannot run with zero duration; reduced motion
          // shows the details at once.
          if (still)
            below
          else
            AnimatedSize(
              duration: motion,
              alignment: Alignment.topCenter,
              child: below,
            ),
        ],
      ),
    );
  }
}

/// One tool call: status, tool and target; tap for details.
class ChatToolRow extends StatelessWidget {
  const ChatToolRow({
    super.key,
    required this.item,
    required this.open,
    required this.unfinished,
    required this.onToggle,
    this.onPreview,
  });
  final Map<String, dynamic> item;
  final bool open;
  final VoidCallback onToggle;

  /// What it does while it has no result, see [unfinishedStep].
  final String unfinished;

  /// Set for a row that leads to pictures or ideas.
  final VoidCallback? onPreview;

  @override
  Widget build(BuildContext context) {
    final recorded = item['status'] as String? ?? 'done';
    final status = recorded == 'running' ? unfinished : recorded;
    final name = item['name'] as String? ?? 'Tool';
    final summary = item['summary'] as String? ?? '';
    final detail = item['detail'] as String? ?? '';
    final output = item['output'] as String? ?? '';
    final expandable =
        onPreview == null && (detail.isNotEmpty || output.isNotEmpty);
    final said = switch (status) {
      'running' || 'waiting' || 'stopped' => status,
      'error' => 'failed',
      _ => 'done',
    };
    return _ChatRow(
      label: [name, if (summary.isNotEmpty) summary, said].join(', '),
      open: expandable ? open : null,
      onTap: onPreview ?? (expandable ? onToggle : null),
      mark: onPreview == null
          ? _StepMark(status)
          : _StepMark(status, done: Icons.image_outlined, color: blue),
      details: !open || !expandable
          ? null
          : Padding(
              padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (detail.isNotEmpty)
                    ChatCode(
                      text: detail,
                      wrap: const {
                        'Bash',
                        'PowerShell',
                        'Shell',
                      }.contains(name),
                    ),
                  if (detail.isNotEmpty && output.isNotEmpty)
                    const SizedBox(height: 8),
                  if (output.isNotEmpty) ChatCode(text: output, quiet: true),
                ],
              ),
            ),
      child: Text.rich(
        TextSpan(
          children: [
            TextSpan(
              text: name,
              style: const TextStyle(
                color: consoleText,
                fontWeight: FontWeight.w600,
              ),
            ),
            TextSpan(text: '  $summary'),
          ],
        ),
        maxLines: 2,
        overflow: TextOverflow.ellipsis,
        style: const TextStyle(color: muted, fontSize: 14, height: 1.35),
      ),
    );
  }
}

/// Stands for a run of steps; tap to see each of them.
class ChatStepsRow extends StatelessWidget {
  const ChatStepsRow({
    super.key,
    required this.line,
    required this.open,
    required this.unfinished,
    required this.onToggle,
  });
  final ChatLine line;
  final bool open;
  final String unfinished;
  final VoidCallback onToggle;

  @override
  Widget build(BuildContext context) {
    int count(String status) =>
        line.folded.where((x) => x['status'] == status).length;
    final failed = count('error');
    final label =
        '${line.folded.length} ${line.earlier ? 'earlier steps' : 'steps'}${failed == 0 ? '' : ', $failed failed'}';
    return _ChatRow(
      label: label,
      open: open,
      onTap: onToggle,
      mark: _StepMark(
        count('running') > 0 && unfinished != 'stopped' ? unfinished : 'done',
        done: Icons.done_all,
      ),
      child: Text(
        label,
        style: const TextStyle(color: muted, fontSize: 14, height: 1.35),
      ),
    );
  }
}

/// Above the first message that the phone has.
class ChatEarlier extends StatelessWidget {
  const ChatEarlier({super.key});

  @override
  Widget build(BuildContext context) => const Padding(
    padding: EdgeInsets.only(bottom: 14),
    child: Text(
      'Earlier messages are on the PC.',
      textAlign: TextAlign.center,
      style: TextStyle(color: muted, fontSize: 13),
    ),
  );
}

/// Below a command that the program answers on its own screen, such as /status,
/// and below a step whose [question] the phone cannot read.
class ChatElsewhere extends StatelessWidget {
  const ChatElsewhere({
    super.key,
    required this.onShowTerminal,
    this.question = false,
  });
  final VoidCallback onShowTerminal;
  final bool question;

  @override
  Widget build(BuildContext context) => Align(
    alignment: Alignment.centerRight,
    child: Semantics(
      liveRegion: true,
      child: Wrap(
        alignment: WrapAlignment.end,
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 12,
        children: [
          Text(
            'The ${question ? 'question' : 'answer'} is in the terminal.',
            style: const TextStyle(color: muted, fontSize: 14),
          ),
          OutlinedButton.icon(
            onPressed: onShowTerminal,
            icon: const Icon(Icons.terminal),
            label: const Text('Show terminal'),
          ),
        ],
      ),
    ),
  );
}

/// The agent works and has not said what it does.
class ChatWorking extends StatelessWidget {
  const ChatWorking({super.key});

  @override
  Widget build(BuildContext context) => const Padding(
    padding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
    child: Row(
      children: [
        _StepMark('running'),
        SizedBox(width: 10),
        Text('Working', style: TextStyle(color: muted, fontSize: 14)),
      ],
    ),
  );
}
