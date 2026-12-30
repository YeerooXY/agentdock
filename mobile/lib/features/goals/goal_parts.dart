import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import '../../dock_client.dart';
import '../../dock_style.dart';
import '../previews/preview_picture.dart';
import 'goal.dart';

const goalGreen = Color(0xff7bd3a3), goalAmber = Color(0xfff2bd77), goalViolet = Color(0xffb9a8ff);

/// A run that says nothing any more, and lines that are gone.
const goalSilent = Color(0xffff9d6b), goalRed = Color(0xffff9aa5);

/// The surface of the cards of a goal.
const goalCard = Color(0xff141926);

/// The second button beside a main one.
final goalQuiet = FilledButton.styleFrom(
  backgroundColor: const Color(0xff222a3d),
  foregroundColor: Colors.white,
);

/// Whether a point is true, false, for the person, or not looked at yet.
class GoalMark extends StatelessWidget {
  const GoalMark(this.point, {super.key, this.size = 26, this.asking = false});
  final GoalPoint point;
  final double size;

  /// The person is asked for this point now.
  final bool asking;

  @override
  Widget build(BuildContext context) {
    final (color, icon, label) = point.isTrue
        ? (goalGreen, Icons.check_rounded, 'True')
        : point.isNow
        ? (blue, Icons.play_arrow_rounded, 'Working on this now')
        : point.failed
        ? (goalAmber, Icons.close_rounded, 'Not true yet')
        : point.check == GoalCheck.yours
        ? (goalViolet, Icons.person_rounded, asking ? 'You decide now' : 'You decide at the end')
        : (null, null, 'Not checked yet');
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: color,
        border: color == null ? Border.all(color: const Color(0xff6b7389), width: 2) : null,
        boxShadow: [if (asking) BoxShadow(color: goalViolet.withValues(alpha: .5), blurRadius: 14)],
      ),
      child: Icon(icon, size: size * .72, color: const Color(0xff0a0f16), semanticLabel: label),
    );
  }
}

/// The icon of a check on its own colour.
class GoalCheckIcon extends StatelessWidget {
  const GoalCheckIcon(this.check, {super.key});
  final GoalCheck check;

  @override
  Widget build(BuildContext context) => Container(
    width: 36,
    height: 36,
    decoration: BoxDecoration(
      color: check.color.withValues(alpha: .16),
      borderRadius: BorderRadius.circular(DockRadius.inset),
    ),
    child: ExcludeSemantics(child: Icon(check.icon, size: 21, color: check.color)),
  );
}

/// One short bar for each point.
class GoalProgress extends StatelessWidget {
  const GoalProgress(this.goal, {super.key});
  final Goal goal;

  @override
  Widget build(BuildContext context) => Semantics(
    // Read out where the words beside it name the point.
    label: goal.points.any((point) => point.isNow) ? goal.count : null,
    excludeSemantics: true,
    child: Row(
      spacing: 5,
      children: [
        for (final point in goal.points)
          Expanded(
            child: AnimatedContainer(
              duration: Duration(milliseconds: MediaQuery.disableAnimationsOf(context) ? 0 : 300),
              height: 6,
              decoration: BoxDecoration(
                color: point.isTrue
                    ? goalGreen
                    : point.isNow
                    ? blue
                    : point.failed
                    ? goalAmber
                    : const Color(0xff2b3245),
                borderRadius: BorderRadius.circular(3),
              ),
            ),
          ),
      ],
    ),
  );
}

/// When the agent last did something, and what it does.
class GoalPulseLine extends StatelessWidget {
  const GoalPulseLine(this.pulse, {super.key});
  final GoalPulse pulse;

  @override
  Widget build(BuildContext context) {
    final color = pulse.asks ? goalViolet : pulse.quiet ? goalSilent : goalGreen, doing = pulse.doing;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      color: pulse.asks || pulse.quiet ? color.withValues(alpha: .14) : null,
      child: Row(
        spacing: 21,
        children: [
          Padding(
            padding: const EdgeInsets.only(left: 9),
            child: Container(width: 12, height: 12, decoration: BoxDecoration(color: color, shape: BoxShape.circle)),
          ),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(pulse.words(context), style: TextStyle(fontWeight: FontWeight.w600, color: pulse.quiet ? const Color(0xffffc3a3) : null)),
                if (doing.isNotEmpty) Text(doing, maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(color: muted, fontSize: 13)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// A name with its new and gone lines beside it, "+12 −3". Large letters take a
/// line of their own.
class GoalLines extends StatelessWidget {
  const GoalLines({super.key, required this.child, this.added = 0, this.removed = 0});
  final Widget child;
  final int added, removed;

  @override
  Widget build(BuildContext context) {
    final lines = Semantics(
      label: [if (added > 0) '$added lines added', if (removed > 0) '$removed lines removed'].join(', '),
      excludeSemantics: true,
      child: Text.rich(
        TextSpan(
          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, fontFeatures: [ui.FontFeature.tabularFigures()]),
          children: [
            if (added > 0) TextSpan(text: '+$added', style: const TextStyle(color: goalGreen)),
            if (added > 0 && removed > 0) const TextSpan(text: '  '),
            if (removed > 0) TextSpan(text: '\u2212$removed', style: const TextStyle(color: goalRed)),
          ],
        ),
      ),
    );
    final some = added > 0 || removed > 0;
    return MediaQuery.textScalerOf(context).scale(10) > 14
        ? Column(crossAxisAlignment: CrossAxisAlignment.start, children: [child, if (some) lines])
        : Row(spacing: 12, children: [Expanded(child: child), if (some) lines]);
  }
}

/// The pictures of a result beside each other, with their real shape.
class GoalPictures extends StatelessWidget {
  const GoalPictures({super.key, required this.client, required this.point, this.height = 220, this.centered = false});
  final DockClient client;
  final GoalPoint point;
  final double height;
  final bool centered;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final wide = (box.maxWidth - 10 * (point.pictures.length - 1)) / point.pictures.length;
      return Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: centered ? MainAxisAlignment.center : MainAxisAlignment.start,
        spacing: 10,
        children: [
          for (final (index, picture) in point.pictures.indexed)
            SizedBox(
              width: (height * picture.ratio).clamp(40, wide),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(DockRadius.small),
                child: AspectRatio(
                  aspectRatio: picture.ratio,
                  child: PreviewPicture(
                    key: ValueKey(picture.id),
                    client: client,
                    id: picture.id,
                    label: '${point.text}, picture ${index + 1}',
                    fit: BoxFit.cover,
                  ),
                ),
              ),
            ),
        ],
      );
    },
  );
}

/// Asks for a few words. Returns null when it was closed.
Future<String?> askGoalWords(
  BuildContext context, {
  required String title,
  required String action,
  String text = '',
  String hint = '',
  String? remove,
}) => showDialog<String>(
  context: context,
  builder: (context) => _WordsDialog(title: title, action: action, text: text, hint: hint, remove: remove),
);

class _WordsDialog extends StatefulWidget {
  const _WordsDialog({required this.title, required this.action, required this.text, required this.hint, this.remove});
  final String title, action, text, hint;

  /// The label of a second button that returns an empty text.
  final String? remove;

  @override
  State<_WordsDialog> createState() => _WordsDialogState();
}

class _WordsDialogState extends State<_WordsDialog> {
  late final words = TextEditingController(text: widget.text);

  @override
  void dispose() {
    words.dispose();
    super.dispose();
  }

  void done() {
    final text = words.text.trim();
    if (text.isNotEmpty) Navigator.pop(context, text);
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.title),
    scrollable: true,
    content: TextField(
      controller: words,
      autofocus: true,
      minLines: 1,
      maxLines: 5,
      textCapitalization: TextCapitalization.sentences,
      decoration: InputDecoration(hintText: widget.hint, hintMaxLines: 2),
    ),
    actions: [
      if (widget.remove != null)
        TextButton(onPressed: () => Navigator.pop(context, ''), child: Text(widget.remove!)),
      TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
      ListenableBuilder(
        listenable: words,
        builder: (context, _) => FilledButton(
          onPressed: words.text.trim().isEmpty ? null : done,
          child: Text(widget.action),
        ),
      ),
    ],
  );
}
