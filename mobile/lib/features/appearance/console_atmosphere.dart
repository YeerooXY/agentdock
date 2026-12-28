import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../../console_theme.dart';
import 'festive_sky.dart';
import 'shooting_star.dart';
import 'sky_sprites.dart';

/// Where a particle starts and how it differs from the others.
final _particles = () {
  final random = math.Random(617);
  return List.generate(
    420,
    (i) => (
      x: random.nextDouble(),
      y: random.nextDouble(),
      depth: .25 + random.nextDouble() * .75,
      size: .6 + random.nextDouble() * 1.6,
      phase: random.nextDouble() * math.pi * 2,
      speed: .6 + random.nextDouble() * 1.8,
      bright: random.nextDouble() < .14,
      tone: i % 3,
    ),
  );
}();
const _density = [0, 22, 48, 90, 150];

/// Particles leave and enter the picture out of sight.
const _margin = 26.0;

/// The moving background behind a console. Every position comes from the
/// seconds that have passed, and particles leave on one side to come back on
/// the other, so the picture never jumps and never repeats.
class ConsoleAtmospherePainter extends CustomPainter {
  final ConsoleAppearance appearance;
  final ValueListenable<double> seconds;
  final bool emptyPanel;
  ConsoleAtmospherePainter(
    this.appearance,
    this.seconds, {
    this.emptyPanel = false,
  }) : super(repaint: seconds);

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    final theme = appearance.theme, rect = Offset.zero & size;
    canvas.save();
    canvas.clipRect(rect);
    if (!theme.plain) {
      canvas.drawRect(
        rect,
        Paint()
          ..shader = RadialGradient(
            center: theme.id == 'fiery' || theme.id == 'christmas'
                ? Alignment.bottomCenter
                : Alignment.topRight,
            radius: 1.1,
            colors: [
              theme.primary.withValues(alpha: theme.id == 'void' ? .04 : .075),
              theme.secondary.withValues(alpha: .018),
              Colors.transparent,
            ],
          ).createShader(rect),
      );
    }
    if (emptyPanel && theme.id == 'void') _blackHole(canvas, size);
    for (final kind in appearance.skies) {
      _sky(canvas, size, theme, kind);
    }
    canvas.restore();
  }

  void _sky(Canvas canvas, Size size, ConsoleTheme theme, SkyKind kind) {
    final level = appearance.starLevel;
    final t = seconds.value, strength = .55 + level * .14;
    if (kind == SkyKind.candle) paintCandleGlow(canvas, size, t, strength);
    final batch = SpriteBatch(SkySprites.of(theme));
    if (kind == SkyKind.festive) {
      paintFairyLights(canvas, size, batch, t, strength);
    }
    final share = switch (kind) {
      SkyKind.data => .6,
      SkyKind.embers => .8,
      _ => 1,
    };
    final count = (size.width * size.height / 100000 * _density[level] * share)
        .round()
        .clamp(8, _particles.length);
    final w = size.width + _margin * 2, h = size.height + _margin * 2;
    // Wind that comes and goes carries the snow sideways.
    final wind = 38 * math.sin(t * .043) + 23 * math.sin(t * .071 + 2);
    for (var i = 0; i < count; i++) {
      final p = _particles[i];
      final near = p.bright && p.depth > .62;
      // Two waves of unequal length, so nothing pulses in an even beat.
      final sway =
          .65 * math.sin(t * p.speed * .5 + p.phase) +
          .35 * math.sin(t * p.speed * .83 + p.phase * 2.3);
      var x = p.x * w, y = p.y * h;
      switch (kind) {
        case SkyKind.snow || SkyKind.festive:
          y += t * (9 + 24 * p.depth * p.depth);
          x += (wind + 9 * sway) * p.depth;
        case SkyKind.embers:
          y -= t * (8 + 22 * p.depth);
          x += 11 * sway;
        case SkyKind.data:
          y += t * (16 + 36 * p.depth * p.depth);
        case SkyKind.streaks:
          x -= t * 40 * p.depth;
        case SkyKind.candle:
          y -= t * (3 + 11 * p.depth);
          x += 13 * sway;
        case SkyKind.glitter when p.tone == 1:
          y -= t * 7 * p.depth;
          x += 6 * sway;
        default:
          x += t * 3.2 * p.depth;
          y -= t * 1.1 * p.depth;
      }
      x = x % w - _margin;
      y = y % h - _margin;
      if (emptyPanel && theme.id == 'void') {
        (x, y) = _bend(x, y, size);
      }
      final height = (y / size.height).clamp(0.0, 1.0);
      final shine = strength * (p.bright ? .95 : .45 + p.depth * .35);
      switch (kind) {
        case SkyKind.snow || SkyKind.festive:
          if (near && p.tone == 1) {
            // A few large flakes turn slowly on their way down.
            final angle = p.phase + t * .16 * (i.isEven ? 1 : -1);
            batch.add(
              SkySprites.flake,
              x,
              y,
              11 + p.size * 3,
              strength * .5,
              angle: angle,
            );
          } else {
            batch.add(
              near ? SkySprites.blurred : SkySprites.dot(SkySprites.white),
              x,
              y,
              near ? 7 + p.size * 4 : 3 + p.depth * p.depth * 8,
              near ? strength * .22 : shine * (.9 + .1 * sway),
            );
          }
        case SkyKind.embers:
          // Hot and yellow below, dark red and gone near the top.
          batch.add(
            SkySprites.dot(SkySprites.white),
            x,
            y,
            (p.bright ? 6 : 3.4) * p.size,
            shine *
                (.78 + .22 * math.sin(t * p.speed * 2.9 + p.phase)) *
                math.min(1, height * 3),
            tint: Color.lerp(
              const Color(0xffff4a1f),
              const Color(0xffffc75a),
              height,
            )!,
          );
        case SkyKind.data:
          batch.add(
            SkySprites.streak(p.tone % 2),
            x,
            y,
            5 + 3.5 * p.depth,
            shine,
          );
        case SkyKind.streaks:
          batch.add(
            SkySprites.streak(p.tone % 2),
            x,
            y,
            5 + 3.5 * p.depth,
            shine,
            angle: math.pi / 2,
          );
        case SkyKind.candle:
          // Gold dust is dense and bright near the light below.
          batch.add(
            SkySprites.dot(SkySprites.white),
            x,
            y,
            (p.bright ? 5.4 : 3) * p.size,
            shine * (.66 + .34 * sway) * (.22 + .78 * height * height),
            tint: p.tone == 0
                ? const Color(0xffff9f4a)
                : const Color(0xffffd68a),
          );
        case SkyKind.glitter when p.tone == 1:
          batch.add(
            SkySprites.heart,
            x,
            y,
            (6.5 + p.size * 4.5) * (p.bright ? 1.5 : 1),
            shine * (.8 + .2 * sway),
          );
        case SkyKind.glitter:
          batch.add(
            p.bright ? SkySprites.star(p.tone) : SkySprites.dot(p.tone),
            x,
            y,
            p.bright ? 15 + p.size * 5 : 3.2 * p.size,
            shine * (.6 + .4 * sway),
          );
        case SkyKind.dust:
          batch.add(
            SkySprites.dot(p.tone),
            x,
            y,
            (p.bright ? 4.6 : 2.5) * p.size,
            shine * (.76 + .24 * sway),
          );
        case SkyKind.stars || SkyKind.rainbow:
          final tint = kind == SkyKind.stars
              ? Colors.white
              : HSVColor.fromAHSV(
                  1,
                  (x / size.width * 300 + t * 14) % 360,
                  .55,
                  1,
                ).toColor();
          final tone = kind == SkyKind.stars ? p.tone : SkySprites.white;
          batch.add(
            near ? SkySprites.star(tone) : SkySprites.dot(tone),
            x,
            y,
            near ? 20 + p.depth * 13 : 2.2 + p.depth * p.depth * 5.4,
            strength * (near ? .95 : .28 + p.depth * .6) * (.86 + .14 * sway),
            tint: tint,
          );
      }
    }
    batch.draw(canvas);
    if (level > 1 &&
        const {
          SkyKind.stars,
          SkyKind.dust,
          SkyKind.glitter,
          SkyKind.rainbow,
        }.contains(kind)) {
      final star = shootingStarAt(t, size);
      if (star != null) paintShootingStar(canvas, star, theme.primary);
    }
  }

  /// Void's empty panel bends the sky around its middle.
  (double, double) _bend(double x, double y, Size size) {
    final center = size.center(Offset.zero), delta = Offset(x, y) - center;
    final radius = delta.distance;
    if (radius <= 9 || radius >= 94) return (x, y);
    final angle = .2 * (1 - (radius - 9) / 85);
    final cosine = math.cos(angle), sine = math.sin(angle);
    return (
      center.dx + delta.dx * cosine - delta.dy * sine,
      center.dy + delta.dx * sine + delta.dy * cosine,
    );
  }

  void _blackHole(Canvas canvas, Size size) {
    final center = size.center(Offset.zero);
    canvas.drawCircle(
      center,
      15,
      Paint()
        ..color = const Color(0xff080610).withValues(alpha: .42)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 3
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 5),
    );
    canvas.drawCircle(
      center,
      6,
      Paint()..color = const Color(0xff010103).withValues(alpha: .72),
    );
  }

  @override
  bool shouldRepaint(ConsoleAtmospherePainter old) =>
      old.appearance != appearance ||
      old.seconds != seconds ||
      old.emptyPanel != emptyPanel;
}
