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
    this.split = false,
    this.showsModel = true,
    this.open = false,
    this.onEffort,
    this.effortNode,
  });

  /// The effort is a button of its own, because the open chat can change it.
  final bool split;

  /// Without it only the effort can be changed, and stands alone.
  final bool showsModel;

  /// What [onEffort] shows is open.
  final bool open;
  final VoidCallback? onEffort;
  final FocusNode? effortNode;

  /// Null while no model is known.
  final String? model;
  final String? effort;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    followTheme(context);
    if (split) return _Halves(this);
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
              key: const ValueKey('composer-model'),
              radius: DockRadius.control,
              glow: _glow(level),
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

Color? _glow(String? level) =>
    level == null ? null : effortColor(level, .2).withValues(alpha: .28);

/// The model on the left and its effort on the right, in one frame.
class _Halves extends StatelessWidget {
  const _Halves(this.button);
  final ModelButton button;

  @override
  Widget build(BuildContext context) {
    final level = button.effort, name = button.model ?? 'Choose model';
    final word = level == null ? 'Default' : effortLabel(level);
    return Opacity(
      opacity: button.onPressed == null ? .5 : 1,
      child: LayoutBuilder(
        builder: (context, room) {
          // A little smaller is better than cut. Then the word goes, and the
          // sign and the frame still show the effort.
          const least = .88;
          final edges = 9 + 12 + (button.showsModel ? 12 + 9 + 1 : 3);
          final letters =
              (button.showsModel ? textWidth(context, name, _name) : 0) +
              _sign +
              textWidth(context, word, _word);
          final size = (room.maxWidth - edges - 5) / letters;
          final full = size >= least, scale = full && size < 1 ? size : 1.0;
          TextStyle sized(TextStyle style) =>
              style.copyWith(fontSize: style.fontSize! * scale);
          return EffortMotion(
            level: level,
            builder: (context, turn) => DecoratedBox(
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(DockRadius.control),
                boxShadow: [
                  if (_glow(level) case final glow?)
                    BoxShadow(color: glow, blurRadius: 24),
                ],
              ),
              child: CustomPaint(
                painter: _Frame(level, turn, blue),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (button.showsModel) ...[
                      Flexible(
                        child: _half(
                          const ValueKey('composer-model'),
                          onTap: button.onPressed,
                          label: button.model == null ? name : 'Model, $name',
                          padding: const EdgeInsets.only(left: 12, right: 9),
                          child: Text(
                            name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: sized(_name),
                          ),
                        ),
                      ),
                      // Its place stays, so that nothing moves.
                      Container(
                        width: 1,
                        height: 22,
                        color: button.open
                            ? null
                            : effortColor(level, .2).withValues(alpha: .4),
                      ),
                    ],
                    _half(
                      const ValueKey('composer-effort'),
                      onTap: button.onEffort,
                      node: button.effortNode,
                      open: button.open,
                      label: 'Effort, $word',
                      padding: EdgeInsets.only(
                        left: button.showsModel ? 9 : 12,
                        right: 12,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          if (level != null)
                            EffortSign(level, size: _sign * scale, turn: turn)
                          else
                            Icon(
                              Icons.tune,
                              size: _sign * scale,
                              color: effortColor(null),
                            ),
                          if (full) ...[
                            const SizedBox(width: 5),
                            if (level != null)
                              EffortWord(level, style: sized(_word), turn: turn)
                            else
                              Text(
                                word,
                                maxLines: 1,
                                style: sized(_word)
                                    .copyWith(color: effortColor(null)),
                              ),
                          ],
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }

  Widget _half(
    Key key, {
    required VoidCallback? onTap,
    required String label,
    required EdgeInsets padding,
    required Widget child,
    FocusNode? node,
    bool? open,
  }) => GlowTap(
    key: key,
    radius: DockRadius.control,
    focusNode: node,
    onTap: onTap,
    ground: open == true
        ? ColoredBox(
            color: effortColor(button.effort, .2).withValues(alpha: .18),
          )
        : null,
    child: Semantics(
      label: label,
      expanded: open,
      excludeSemantics: true,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minWidth: 44, minHeight: 44),
        child: Padding(
          padding: padding,
          child: Center(widthFactor: 1, heightFactor: 1, child: child),
        ),
      ),
    ),
  );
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
