import 'package:flutter/material.dart';

import '../../agent_selection.dart';
import '../../dock_style.dart';
import 'effort_look.dart';
import 'glow_tap.dart';

const _name = TextStyle(
  fontSize: 15,
  height: 1.2,
  letterSpacing: 0,
  fontWeight: FontWeight.w500,
  color: Colors.white,
);
const _word = TextStyle(
  fontSize: 15,
  height: 1.2,
  letterSpacing: 0,
  fontWeight: FontWeight.w700,
);
const _sign = 17.0, _arrow = 18.0;

/// The model of a chat with its effort, in a frame that has the colors of that
/// effort. A tap opens the list.
class ModelButton extends StatelessWidget {
  const ModelButton({
    super.key,
    required this.model,
    required this.effort,
    required this.onPressed,
  });

  /// Null while no model is known.
  final String? model;
  final String? effort;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    followTheme(context);
    final level = effort, name = model ?? 'Choose model';
    return Opacity(
      opacity: onPressed == null ? .5 : 1,
      child: LayoutBuilder(
        builder: (context, room) {
          final names = textWidth(context, name, _name);
          final words = level == null
              ? 0.0
              : textWidth(context, effortLabel(level), _word);
          double width({required bool word, required bool arrow}) =>
              12 +
              names +
              (level == null ? 0 : 7 + _sign + (word ? 5 + words : 0)) +
              (arrow ? 2 + _arrow + 6 : 12);
          // In a narrow box the arrow goes first, then the word. The sign and
          // the frame still show the effort.
          final (
            word,
            arrow,
          ) = [(true, true), (true, false), (false, true), (false, false)]
              .firstWhere(
                (parts) =>
                    width(word: parts.$1, arrow: parts.$2) * .92 <=
                    room.maxWidth,
                orElse: () => (false, false),
              );
          final least = width(word: word, arrow: arrow);
          return EffortMotion(
            level: level,
            builder: (context, turn) => GlowTap(
              radius: DockRadius.control,
              glow: level == null
                  ? null
                  : effortColor(level, .2).withValues(alpha: .28),
              ground: CustomPaint(painter: _Frame(level, turn, blue)),
              onTap: onPressed,
              child: Semantics(
                label: [
                  if (model != null) 'Model',
                  name,
                  if (level != null) effortLabel(level),
                ].join(', '),
                excludeSemantics: true,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: 44),
                  child: Padding(
                    padding: EdgeInsets.only(left: 12, right: arrow ? 6 : 12),
                    child: _Fit(
                      // A little smaller is better than cut.
                      shrink:
                          least > room.maxWidth && least * .92 <= room.maxWidth,
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Flexible(
                            child: Text(
                              name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: _name,
                            ),
                          ),
                          if (level != null) ...[
                            const SizedBox(width: 7),
                            EffortSign(level, size: _sign, turn: turn),
                            if (word) ...[
                              const SizedBox(width: 5),
                              EffortWord(level, style: _word, turn: turn),
                            ],
                          ],
                          if (arrow) ...[
                            const SizedBox(width: 2),
                            const Icon(
                              Icons.expand_more,
                              size: _arrow,
                              color: Color(0xff99a1ba),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

/// Makes the content smaller where it is a little too wide.
class _Fit extends StatelessWidget {
  const _Fit({required this.shrink, required this.child});
  final bool shrink;
  final Widget child;

  @override
  Widget build(BuildContext context) =>
      shrink ? FittedBox(fit: BoxFit.scaleDown, child: child) : child;
}

class _Frame extends CustomPainter {
  const _Frame(this.level, this.turn, this.quiet);
  final String? level;
  final double turn;

  /// The frame while no effort is known.
  final Color quiet;

  @override
  void paint(Canvas canvas, Size size) {
    final all = Offset.zero & size;
    RRect box(double inset) => RRect.fromRectAndRadius(
      all.deflate(inset),
      Radius.circular(DockRadius.control - inset),
    );
    canvas.drawRRect(box(0), Paint()..color = const Color(0xff0e111c));
    final edge = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.5;
    if (level == null) {
      edge.color = quiet.withValues(alpha: .4);
    } else {
      edge.shader = effortShader(level, all, turn);
    }
    canvas.drawRRect(box(.75), edge);
  }

  @override
  bool shouldRepaint(_Frame old) =>
      old.level != level || old.turn != turn || old.quiet != quiet;
}
