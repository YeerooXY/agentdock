import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

typedef ShootingStar = ({
  Offset from,
  Offset direction,
  double speed,
  double age,
});

const _seconds = .9;

/// The shooting star at this moment, if there is one. Each stretch of nine
/// seconds draws its own chance, moment and path, so there is no beat to see.
ShootingStar? shootingStarAt(double seconds, Size size) {
  const stretch = 9.0;
  final index = (seconds / stretch).floor();
  final random = math.Random(index * 7919 + 17);
  if (random.nextDouble() > .62) return null;
  final start = random.nextDouble() * (stretch - _seconds);
  final age = seconds - index * stretch - start;
  if (age < 0 || age >= _seconds) return null;
  final toLeft = random.nextDouble() < .4;
  final across = random.nextDouble() * .6;
  final angle = (18 + random.nextDouble() * 20) * math.pi / 180;
  return (
    from: Offset(
      size.width * (toLeft ? 1 - across : across),
      size.height * random.nextDouble() * .4,
    ),
    direction: Offset(math.cos(angle) * (toLeft ? -1 : 1), math.sin(angle)),
    speed: 220 + random.nextDouble() * 100,
    age: age,
  );
}

void paintShootingStar(Canvas canvas, ShootingStar star, Color color) {
  final head = star.from + star.direction * (star.speed * star.age);
  final tail = head - star.direction * 80;
  // It lights up quickly and fades along its way.
  final light = math.min(1.0, star.age / .08) * (1 - star.age / _seconds);
  canvas.drawLine(
    tail,
    head,
    Paint()
      ..strokeWidth = 2.2
      ..strokeCap = StrokeCap.round
      ..shader = ui.Gradient.linear(
        tail,
        head,
        [
          color.withValues(alpha: 0),
          color.withValues(alpha: .68 * light),
          Colors.white.withValues(alpha: light),
        ],
        const [0, .68, 1],
      ),
  );
  canvas.drawCircle(
    head,
    5,
    Paint()
      ..color = color.withValues(alpha: .55 * light)
      ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 5),
  );
  canvas.drawCircle(
    head,
    2.4,
    Paint()..color = Colors.white.withValues(alpha: light),
  );
}
