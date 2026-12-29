import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/foundation.dart' show listEquals;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../agent_identity.dart';
import '../../agent_selection.dart';
import '../../console_surface.dart' show consoleMotionReduced;
import '../../dock_style.dart';
import 'effort_look.dart';

const _knob = 34.0, _track = 16.0, _labelTop = 42.0;

/// How strongly a model thinks, as one line that fills with the colors of the
/// levels. The first step leaves the choice to the agent.
class EffortSlider extends StatefulWidget {
  const EffortSlider({
    super.key,
    required this.provider,
    required this.levels,
    required this.value,
    required this.none,
    required this.onChanged,
    this.onSettled,
    this.offersDefault = true,
    this.autofocus = false,
  });

  /// Its logo stands on the knob while the agent decides.
  final String provider;
  final List<String> levels;
  final String? value;

  /// Stands below the empty line when the chosen model has no levels.
  final String none;
  final ValueChanged<String?>? onChanged;

  /// The finger left the line, or no other key came for a moment.
  final ValueChanged<String?>? onSettled;

  /// Whether the first step leaves the choice to the agent.
  final bool offersDefault;

  /// Takes the focus when it was opened with the keyboard.
  final bool autofocus;

  @override
  State<EffortSlider> createState() => _EffortSliderState();
}

class _EffortSliderState extends State<EffortSlider> {
  final _node = FocusNode(debugLabel: 'effort');
  bool _focused = false, _hovered = false;

  /// Where the finger holds the knob.
  double? _drag;

  /// What the keys chose last.
  Timer? _keys;

  @override
  void initState() {
    super.initState();
    if (!widget.autofocus) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted &&
          FocusManager.instance.highlightMode ==
              FocusHighlightMode.traditional) {
        _node.requestFocus();
      }
    });
  }

  List<String?> get _steps {
    final levels = [...widget.levels]
      ..sort(
        (a, b) => effortLevels.indexOf(a).compareTo(effortLevels.indexOf(b)),
      );
    return [if (widget.offersDefault) null, ...levels];
  }

  int get _at => math.max(0, _steps.indexOf(widget.value));

  static String name(String? level) =>
      level == null ? 'Default' : effortLabel(level);

  @override
  void dispose() {
    _keys?.cancel();
    _node.dispose();
    super.dispose();
  }

  void _choose(int step) {
    final to = step.clamp(0, _steps.length - 1);
    if (to == _at || widget.onChanged == null) return;
    HapticFeedback.selectionClick();
    widget.onChanged!(_steps[to]);
  }

  @override
  Widget build(BuildContext context) {
    final steps = _steps, at = _at, on = widget.onChanged != null;
    const style = TextStyle(fontSize: 12.5, height: 1.25, letterSpacing: 0);
    final height =
        _labelTop + MediaQuery.textScalerOf(context).scale(12.5) * 1.25;
    if (widget.levels.isEmpty) {
      return ConstrainedBox(
        constraints: BoxConstraints(minHeight: height),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const SizedBox(
              height: _knob,
              child: CustomPaint(painter: _Track([null], 0, 0, 0)),
            ),
            const SizedBox(height: _labelTop - _knob),
            Text(widget.none, style: style.copyWith(color: muted)),
          ],
        ),
      );
    }
    void move(int by) {
      _choose(at + by);
      _keys?.cancel();
      _keys = Timer(const Duration(milliseconds: 450), () {
        if (mounted) widget.onSettled?.call(widget.value);
      });
    }

    return Semantics(
      container: true,
      slider: true,
      enabled: on,
      label: 'Effort',
      value: name(steps[at]),
      increasedValue: name(steps[math.min(at + 1, steps.length - 1)]),
      decreasedValue: name(steps[math.max(at - 1, 0)]),
      onIncrease: on ? () => move(1) : null,
      onDecrease: on ? () => move(-1) : null,
      child: FocusableActionDetector(
        focusNode: _node,
        enabled: on,
        mouseCursor: SystemMouseCursors.click,
        onShowFocusHighlight: (value) => setState(() => _focused = value),
        onShowHoverHighlight: (value) => setState(() => _hovered = value),
        shortcuts: const {
          SingleActivator(LogicalKeyboardKey.arrowLeft): _Step(-1),
          SingleActivator(LogicalKeyboardKey.arrowDown): _Step(-1),
          SingleActivator(LogicalKeyboardKey.arrowRight): _Step(1),
          SingleActivator(LogicalKeyboardKey.arrowUp): _Step(1),
          SingleActivator(LogicalKeyboardKey.home): _Step(-99),
          SingleActivator(LogicalKeyboardKey.end): _Step(99),
        },
        actions: {
          _Step: CallbackAction<_Step>(onInvoke: (step) => move(step.by)),
        },
        child: ExcludeSemantics(
          child: Opacity(
            opacity: on ? 1 : .5,
            child: SizedBox(
              height: height,
              child: LayoutBuilder(
                builder: (context, room) =>
                    _scale(steps, at, room.maxWidth, style),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _scale(List<String?> steps, int at, double width, TextStyle style) {
    final gap = (width - _knob) / (steps.length - 1);
    int nearest(double x) =>
        ((x - _knob / 2) / gap).round().clamp(0, steps.length - 1);
    void hold(double x) {
      setState(() => _drag = x.clamp(_knob / 2, width - _knob / 2));
      _choose(nearest(x));
    }

    final still = consoleMotionReduced(context), lit = _focused || _hovered;
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapUp: widget.onChanged == null
          ? null
          : (tap) {
              // A message being written keeps its keyboard.
              final writes = primaryFocus?.context
                  ?.findAncestorStateOfType<EditableTextState>();
              if (writes == null) {
                _node.requestFocus();
              }
              final step = nearest(tap.localPosition.dx);
              _choose(step);
              widget.onSettled?.call(steps[step]);
            },
      onHorizontalDragStart: widget.onChanged == null
          ? null
          : (drag) => hold(drag.localPosition.dx),
      onHorizontalDragUpdate: widget.onChanged == null
          ? null
          : (drag) => hold(drag.localPosition.dx),
      onHorizontalDragEnd: (_) {
        final step = _drag == null ? at : nearest(_drag!);
        setState(() => _drag = null);
        widget.onSettled?.call(steps[step]);
      },
      onHorizontalDragCancel: () => setState(() => _drag = null),
      child: TweenAnimationBuilder<double>(
        tween: Tween(end: _drag ?? _knob / 2 + gap * at),
        duration: Duration(milliseconds: still || _drag != null ? 0 : 200),
        curve: Curves.easeOutCubic,
        builder: (context, x, _) => EffortMotion(
          level: steps[at],
          always: true,
          builder: (context, turn) => Stack(
            clipBehavior: Clip.none,
            children: [
              Positioned(
                left: 0,
                right: 0,
                top: 0,
                height: _knob,
                child: CustomPaint(painter: _Track(steps, x, at, turn)),
              ),
              Positioned(
                left: x - _knob / 2,
                top: 0,
                child: AnimatedScale(
                  scale: lit && !still ? 1.1 : 1,
                  duration: const Duration(milliseconds: 160),
                  child: _knobOf(steps[at], turn, lit),
                ),
              ),
              ..._labels(steps, at, width, gap, style, turn),
            ],
          ),
        ),
      ),
    );
  }

  Widget _knobOf(String? level, double turn, bool lit) {
    // The glow of the rainbow goes through its colors as well.
    final glow = effortColor(level, .5, turn);
    return Container(
      width: _knob,
      height: _knob,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: const Color(0xff0b0d16),
        border: Border.all(color: Colors.white, width: 2),
        boxShadow: [
          BoxShadow(
            color: glow.withValues(alpha: lit ? .85 : .55),
            blurRadius: lit ? 26 : 20,
            spreadRadius: 1,
          ),
        ],
      ),
      child: level == null
          ? AgentMark(widget.provider, size: 19)
          : EffortSign(level, size: 20, turn: turn),
    );
  }

  /// The chosen name is always there. The others follow where they have room,
  /// the two ends first.
  List<Widget> _labels(
    List<String?> steps,
    int at,
    double width,
    double gap,
    TextStyle style,
    double turn,
  ) {
    final bold = style.copyWith(fontWeight: FontWeight.w700);
    final taken = <Rect>[], shown = <Widget>[];
    for (final step in {
      at,
      0,
      steps.length - 1,
      ...steps.indexed.map((s) => s.$1),
    }) {
      final wide =
          textWidth(context, name(steps[step]), step == at ? bold : style) + 1;
      final left = (_knob / 2 + gap * step - wide / 2).clamp(
        0.0,
        math.max<double>(0, width - wide),
      );
      final place = Rect.fromLTWH(left, 0, wide, 1);
      if (taken.any((other) => other.inflate(5).overlaps(place))) continue;
      taken.add(place);
      shown.add(
        Positioned(
          left: left,
          top: _labelTop,
          child: step == at && steps[step] != null
              ? EffortWord(steps[step]!, style: bold, turn: turn)
              : Text(
                  name(steps[step]),
                  maxLines: 1,
                  softWrap: false,
                  style: step == at
                      ? bold.copyWith(color: Colors.white)
                      : style.copyWith(color: const Color(0xff99a1ba)),
                ),
        ),
      );
    }
    return shown;
  }
}

class _Step extends Intent {
  const _Step(this.by);
  final int by;
}

/// The line with a dot for each step, filled up to the knob.
class _Track extends CustomPainter {
  const _Track(this.steps, this.knob, this.at, this.turn);
  final List<String?> steps;
  final double knob, turn;
  final int at;

  @override
  void paint(Canvas canvas, Size size) {
    final line = RRect.fromLTRBR(
      0,
      (size.height - _track) / 2,
      size.width,
      (size.height + _track) / 2,
      const Radius.circular(_track / 2),
    );
    canvas.drawRRect(line, Paint()..color = const Color(0xff1d2132));
    if (steps.length < 2) return;
    final gap = (size.width - _knob) / (steps.length - 1);
    final colors = <Color>[], stops = <double>[];
    void color(double x, Color value) {
      colors.add(value);
      stops.add((x / size.width).clamp(0, 1));
    }

    for (final (step, level) in steps.indexed) {
      final x = _knob / 2 + gap * step;
      if (level == 'max' || level == 'ultra') {
        // The rainbow fills the way from the level before.
        for (var i = 1; i <= 10; i++) {
          color(
            x -
                gap +
                (gap + (step == steps.length - 1 ? _knob / 2 : 0)) * i / 10,
            effortColor(level, i / 10, turn),
          );
        }
      } else {
        color(
          x,
          level == null ? const Color(0xff7d859e) : effortColor(level, 0),
        );
      }
    }
    final filled = RRect.fromRectAndCorners(
      Rect.fromLTRB(0, line.top, knob, line.bottom),
      topLeft: const Radius.circular(_track / 2),
      bottomLeft: const Radius.circular(_track / 2),
    );
    final paint = Paint()
      ..shader = LinearGradient(
        colors: colors,
        stops: stops,
      ).createShader(Offset.zero & size);
    canvas.drawRRect(
      filled,
      Paint()
        ..shader = paint.shader
        ..color = const Color(0x73ffffff)
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 8),
    );
    canvas.drawRRect(filled, paint);
    for (var step = 0; step < steps.length; step++) {
      final x = _knob / 2 + gap * step;
      canvas.drawCircle(
        Offset(x, size.height / 2),
        3,
        Paint()..color = x <= knob ? Colors.white : const Color(0xff69718c),
      );
    }
  }

  @override
  bool shouldRepaint(_Track old) =>
      old.knob != knob ||
      old.turn != turn ||
      old.at != at ||
      !listEquals(old.steps, steps);
}
