import 'dart:math';

import 'package:flutter/material.dart';

import '../../dock_style.dart';

/// Paddock's letters, as on its icon (scripts/make-icon.cjs).
class DockMark extends StatelessWidget {
  const DockMark({super.key, this.size});
  final double? size;
  @override
  Widget build(BuildContext context) {
    followTheme(context);
    return Center(
      child: CustomPaint(
        size: Size.square(size ?? IconTheme.of(context).size ?? 24),
        painter: _Letters(blue, pink),
      ),
    );
  }
}

class _Letters extends CustomPainter {
  const _Letters(this.start, this.end);
  final Color start, end;
  @override
  void paint(Canvas canvas, Size size) {
    final pen = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 21
      ..strokeJoin = StrokeJoin.round
      ..shader = LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [start, end],
      ).createShader(const Rect.fromLTRB(60, 70, 200, 196));
    // The letters are 134 units wide and 129 high around this middle.
    canvas
      ..translate(size.width / 2, size.height / 2)
      ..scale(min(size.width, size.height) / 140)
      ..translate(-126.5, -130)
      ..drawPath(
        Path()
          ..moveTo(70, 192)
          ..lineTo(70, 76)
          ..lineTo(104, 76)
          ..arcToPoint(
            const Offset(104, 134),
            radius: const Radius.circular(29),
          )
          ..lineTo(70, 134),
        pen,
      )
      ..drawCircle(const Offset(158, 159), 25, pen)
      ..drawLine(const Offset(183, 126), const Offset(183, 192), pen);
  }

  @override
  bool shouldRepaint(_Letters old) => old.start != start || old.end != end;
}
