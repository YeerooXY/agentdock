import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import '../../console_theme.dart';
import 'sky_sprites.dart';

final _dust = () {
  final random = math.Random(24);
  return List.generate(
    72,
    (_) => (
      x: random.nextDouble(),
      reach: random.nextDouble(),
      delay: random.nextDouble() * .3,
      size: 2.6 + random.nextDouble() * 5,
      warm: random.nextBool(),
    ),
  );
}();

/// Christmas: candle light comes up from below until the whole console is
/// lit, and gold dust rises in it.
void paintCandleOpening(
  Canvas canvas,
  Size size,
  double t,
  ConsoleTheme theme,
) {
  double ease(double value) =>
      1 - math.pow(1 - value.clamp(0, 1), 3).toDouble();
  final from = Offset(size.width / 2, size.height * 1.05);
  final whole = Offset(size.width / 2, size.height * 1.05).distance;
  final reach = whole * (.12 + 1.5 * ease(t * 1.15));
  final dark = 1 - ((t - .5) / .5).clamp(0.0, 1.0);
  canvas.drawRect(
    Offset.zero & size,
    Paint()
      ..shader = ui.Gradient.radial(
        from,
        reach,
        [
          theme.background.withValues(alpha: 0),
          theme.background.withValues(alpha: .94 * dark),
        ],
        const [.45, 1],
      ),
  );
  final light = math.sin(math.pi * math.pow(t, .7));
  canvas.drawRect(
    Offset.zero & size,
    Paint()
      ..blendMode = BlendMode.plus
      ..shader = ui.Gradient.radial(
        from,
        reach * .9,
        [
          const Color(0xffffb35c).withValues(alpha: .5 * light),
          const Color(0xffff7a2e).withValues(alpha: .16 * light),
          const Color(0xffff7a2e).withValues(alpha: 0),
        ],
        const [0, .5, 1],
      ),
  );
  final batch = SpriteBatch(SkySprites.of(theme));
  for (final p in _dust) {
    final age = (t - p.delay) / (1 - p.delay);
    if (age <= 0) continue;
    final rise = ease(age) * size.height * (.2 + .75 * p.reach);
    batch.add(
      SkySprites.dot(SkySprites.white),
      size.width * (.5 + (p.x - .5) * (.45 + .7 * ease(age))),
      size.height * 1.02 - rise,
      p.size,
      math.sin(math.pi * math.sqrt(age)) * .95,
      tint: p.warm ? const Color(0xffffa24d) : const Color(0xffffdc94),
    );
  }
  batch.draw(canvas);
}
