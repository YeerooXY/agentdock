import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import 'sky_sprites.dart';

const _ember = Color(0xffff8a3a);

/// The light of candles that stand below the picture.
void paintCandleGlow(Canvas canvas, Size size, double t, double strength) {
  final breath = .84 + .1 * math.sin(t * .53) + .06 * math.sin(t * .87 + 1.7);
  final center = Offset(size.width / 2, size.height * 1.06);
  canvas.drawRect(
    Offset.zero & size,
    Paint()
      ..blendMode = BlendMode.plus
      ..shader = ui.Gradient.radial(
        center,
        math.max(size.width * .75, size.height * .42),
        [
          _ember.withValues(alpha: .26 * strength * breath),
          _ember.withValues(alpha: .09 * strength * breath),
          _ember.withValues(alpha: 0),
        ],
        const [0, .45, 1],
      ),
  );
}

/// The flames painted in the Christmas picture, given as parts of its width
/// and height. Their light flickers. Has to cover the same box as the picture.
class CandleFlamesPainter extends CustomPainter {
  CandleFlamesPainter(this.seconds, {required this.tall})
    : super(repaint: seconds);

  final ValueListenable<double> seconds;
  final bool tall;

  static const picture = (tall: Size(768, 1376), wide: Size(1376, 768));
  static const _tallFlames = [Offset(.024, .238), Offset(.986, .236)];
  static const _wideFlames = [Offset(.1355, .902), Offset(.9605, .826)];

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    final art = tall ? picture.tall : picture.wide;
    final scale = math.max(size.width / art.width, size.height / art.height);
    final left = (size.width - art.width * scale) / 2;
    final t = seconds.value;
    for (final (i, flame) in (tall ? _tallFlames : _wideFlames).indexed) {
      // Slow breathing with small quick movements on top.
      final light =
          .74 +
          .13 * math.sin(t * 1.3 + i * 2.1) +
          .08 * math.sin(t * 7.3 + i * 4) +
          .05 * math.sin(t * 11.9 + i);
      final center = Offset(
        left + flame.dx * art.width * scale,
        flame.dy * art.height * scale,
      );
      final radius = art.shortestSide * scale * .24;
      canvas.drawCircle(
        center,
        radius,
        Paint()
          ..blendMode = BlendMode.plus
          ..shader = ui.Gradient.radial(
            center,
            radius,
            [
              const Color(0xffffd9a0).withValues(alpha: .6 * light),
              _ember.withValues(alpha: .26 * light),
              _ember.withValues(alpha: 0),
            ],
            const [0, .22, 1],
          ),
      );
    }
  }

  @override
  bool shouldRepaint(CandleFlamesPainter old) =>
      old.tall != tall || old.seconds != seconds;
}

const _bulbs = [
  Color(0xffffd07a),
  Color(0xffff6b63),
  Color(0xff6fdc8c),
  Color(0xff86bcff),
];

/// A string of small lights along the upper edge. Each one brightens and dims
/// in its own time.
void paintFairyLights(
  Canvas canvas,
  Size size,
  SpriteBatch batch,
  double t,
  double strength,
) {
  // Whole arcs from edge to edge, about 130 wide.
  final arcs = math.max(2, (size.width / 130).round());
  final arc = size.width / arcs;
  final wire = Path()..moveTo(0, 2);
  for (var i = 0; i < arcs; i++) {
    wire.quadraticBezierTo((i + .5) * arc, 34, (i + 1) * arc, 2);
  }
  canvas.drawPath(
    wire,
    Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1
      ..color = Colors.white.withValues(alpha: .16),
  );
  const perArc = 5;
  for (var i = 0; i < arcs * perArc; i++) {
    final part = (i % perArc + .5) / perArc;
    final x = (i ~/ perArc + part) * arc;
    // The same curve as the wire, with the bulb just below it.
    final y = 2 + 2 * part * (1 - part) * 32 + 3;
    final seed = i * 2.4;
    final light =
        .62 +
        .25 * math.sin(t * (.5 + i % 7 * .09) + seed) +
        .13 * math.sin(t * (.83 + i % 5 * .07) + seed * 1.7);
    final dot = SkySprites.dot(SkySprites.white);
    batch.add(dot, x, y, 30, strength * light * .62, tint: _bulbs[i % 4]);
    batch.add(dot, x, y, 6, strength * (.4 + .6 * light), tint: _bulbs[i % 4]);
  }
}
