import 'dart:async';

import 'package:flutter/material.dart';

import '../../agent_selection.dart';
import '../../console_surface.dart' show consoleMotionReduced;

/// From calm to strong.
const effortLevels = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'ultra',
];

/// Claude Code's own colors for these levels. Max and Ultra have all of the
/// rainbow.
const _plain = {
  'none': Color(0xff97a0b8),
  'minimal': Color(0xffcdb67f),
  'low': Color(0xffffc107),
  'medium': Color(0xff4eba65),
  'high': Color(0xffb1b9f9),
  'xhigh': Color(0xffaf87ff),
};
const _rainbow = [
  Color(0xffeb5f57),
  Color(0xfff58b57),
  Color(0xfffac35f),
  Color(0xff91c882),
  Color(0xff82aadc),
  Color(0xff9b82c8),
  Color(0xffc882b4),
];

/// The color of a level at a [place] from its left end, 0, to its right end, 1.
/// While [turn] goes from 0 to 1, the rainbow and the light of the highest
/// levels run through once and end where they began.
Color effortColor(String? level, [double place = .5, double turn = 0]) {
  final plain = _plain[level];
  if (level == null || plain != null && level != 'xhigh') {
    return plain ?? const Color(0xffc3cbe0);
  }
  // The light enters at the left, rests in the middle and leaves at the right.
  final light = (1 - (place - ((turn * 2 + 1) % 2 - .5)).abs() / .22).clamp(
    0,
    1,
  );
  if (plain != null) {
    return Color.lerp(plain, const Color(0xfff0e6ff), light * .85)!;
  }
  final at = ((place * 6 / 7 - turn) % 1) * 7, low = at.floor() % 7;
  final color = Color.lerp(_rainbow[low], _rainbow[(low + 1) % 7], at % 1)!;
  return level == 'ultra'
      ? Color.lerp(color, Colors.white, light * .7)!
      : color;
}

Shader effortShader(String? level, Rect box, [double turn = 0]) =>
    LinearGradient(
      colors: [for (var i = 0; i <= 16; i++) effortColor(level, i / 16, turn)],
    ).createShader(box);

/// Runs the colors of the highest levels. In an open sheet they flow all the
/// time. Where they stay on the screen, they run through once every few seconds
/// and rest in between, which saves the battery.
class EffortMotion extends StatefulWidget {
  const EffortMotion({
    super.key,
    required this.level,
    this.always = false,
    required this.builder,
  });
  final String? level;
  final bool always;
  final Widget Function(BuildContext context, double turn) builder;

  @override
  State<EffortMotion> createState() => _EffortMotionState();
}

class _EffortMotionState extends State<EffortMotion>
    with SingleTickerProviderStateMixin {
  late final _turn = AnimationController(vsync: this);
  Timer? _rest;
  bool _moves = false;

  void _sync({bool again = false}) {
    final moves =
        ['xhigh', 'max', 'ultra'].contains(widget.level) &&
        !consoleMotionReduced(context);
    if (moves == _moves && !again) return;
    _moves = moves;
    _rest?.cancel();
    if (!moves) {
      _turn.reset();
    } else if (widget.always) {
      _turn.repeat(period: const Duration(milliseconds: 3200));
    } else {
      _once();
    }
  }

  void _once() {
    _turn
        .animateTo(
          1,
          duration: const Duration(milliseconds: 1800),
          curve: Curves.easeInOut,
        )
        .whenCompleteOrCancel(() {
          if (!mounted || !_moves || !_turn.isCompleted) return;
          _turn.value = 0;
          _rest = Timer(const Duration(seconds: 7), _once);
        });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sync();
  }

  @override
  void didUpdateWidget(EffortMotion old) {
    super.didUpdateWidget(old);
    if (old.level != widget.level) {
      _turn.value = 0;
      _sync(again: true);
    }
  }

  @override
  void dispose() {
    _rest?.cancel();
    _turn.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => RepaintBoundary(
    child: AnimatedBuilder(
      animation: _turn,
      builder: (context, _) => widget.builder(context, _turn.value),
    ),
  );
}

/// The name of a level in its colors.
class EffortWord extends StatelessWidget {
  const EffortWord(this.level, {super.key, required this.style, this.turn = 0});
  final String level;
  final TextStyle style;
  final double turn;

  @override
  Widget build(BuildContext context) => ShaderMask(
    blendMode: BlendMode.srcIn,
    shaderCallback: (box) => effortShader(level, box, turn),
    child: Text(
      effortLabel(level),
      maxLines: 1,
      softWrap: false,
      style: style.copyWith(color: Colors.white),
    ),
  );
}

/// The sign of a level: a circle that fills up, then a diamond that does.
class EffortSign extends StatelessWidget {
  const EffortSign(this.level, {super.key, required this.size, this.turn = 0});
  final String level;
  final double size, turn;

  @override
  Widget build(BuildContext context) =>
      CustomPaint(size: Size.square(size), painter: _SignPainter(level, turn));
}

class _SignPainter extends CustomPainter {
  const _SignPainter(this.level, this.turn);
  final String level;
  final double turn;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 24);
    const middle = Offset(12, 12);
    Paint paint([double line = 0]) => Paint()
      ..shader = effortShader(level, const Rect.fromLTWH(2, 2, 20, 20), turn)
      ..style = line > 0 ? PaintingStyle.stroke : PaintingStyle.fill
      ..strokeWidth = line
      ..strokeJoin = StrokeJoin.round;
    Path diamond(double reach) => Path()
      ..addPolygon([
        middle + Offset(0, -reach),
        middle + Offset(reach, 0),
        middle + Offset(0, reach),
        middle + Offset(-reach, 0),
      ], true);
    switch (level) {
      case 'none':
        canvas.drawLine(const Offset(6, 12), const Offset(18, 12), paint(2.4));
      case 'minimal':
        canvas.drawCircle(middle, 4.2, paint());
      case 'low':
        canvas.drawCircle(middle, 7.5, paint(2.4));
      case 'medium':
        canvas.drawCircle(middle, 7.5, paint(2.4));
        canvas.drawArc(
          Rect.fromCircle(center: middle, radius: 7.5),
          1.5708,
          3.1416,
          true,
          paint(),
        );
      case 'high':
        canvas.drawCircle(middle, 8.7, paint());
      case 'xhigh':
        canvas.drawCircle(middle, 9.3, paint(2));
        canvas.drawCircle(middle, 5.2, paint());
      case 'max':
        canvas.drawPath(diamond(9.8), paint(2.2));
        canvas.drawPath(diamond(4.8), paint());
      default:
        canvas.drawPath(diamond(9.8), paint());
        canvas.drawPath(diamond(9.8), paint(2.2));
    }
  }

  @override
  bool shouldRepaint(_SignPainter old) =>
      old.level != level || old.turn != turn;
}
