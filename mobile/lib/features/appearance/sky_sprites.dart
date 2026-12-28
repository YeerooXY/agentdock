import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import '../../console_theme.dart';

/// One soft picture for each kind of particle, drawn once in the colors of a
/// theme. A sky of hundreds of particles is then a single drawing step.
class SkySprites {
  SkySprites._(this._themeId, this.image);

  final String _themeId;
  final ui.Image image;
  static SkySprites? _current;

  static SkySprites of(ConsoleTheme theme) {
    final current = _current;
    if (current != null && current._themeId == theme.id) return current;
    current?.image.dispose();
    final recorder = ui.PictureRecorder();
    _paintAll(Canvas(recorder), theme);
    final picture = recorder.endRecording();
    final image = picture.toImageSync(384, 144);
    picture.dispose();
    return _current = SkySprites._(theme.id, image);
  }

  // The tones are the first color, the second color and white. White also
  // takes any other color as a tint.
  static const white = 2;
  static Rect star(int tone) => Rect.fromLTWH(tone * 96.0, 0, 96, 96);
  static Rect dot(int tone) => Rect.fromLTWH(tone * 32.0, 96, 32, 32);
  static Rect streak(int tone) => Rect.fromLTWH(144 + tone * 16.0, 96, 16, 48);
  static const flake = Rect.fromLTWH(288, 0, 96, 96);

  /// Snow so close that it is out of focus.
  static const blurred = Rect.fromLTWH(192, 96, 48, 48);
  static const heart = Rect.fromLTWH(96, 96, 48, 48);

  static void _paintAll(Canvas canvas, ConsoleTheme theme) {
    final tones = [theme.primary, theme.secondary, Colors.white];
    for (final (tone, color) in tones.indexed) {
      _paintStar(canvas, star(tone), color);
      _paintGlow(canvas, dot(tone), color, .2);
      _paintStreak(canvas, streak(tone), color);
    }
    _paintFlake(canvas, flake.center);
    canvas.drawRect(
      blurred,
      Paint()
        ..shader = ui.Gradient.radial(
          blurred.center,
          blurred.width / 2,
          [
            for (final light in [.9, .82, .5, .16, 0.0])
              Colors.white.withValues(alpha: light),
          ],
          const [0, .3, .58, .82, 1],
        ),
    );
    _paintHeart(canvas, heart.center, theme.primary);
  }

  /// A white middle that turns into the color at [core] and fades out so
  /// softly that no edge shows.
  static void _paintGlow(Canvas canvas, Rect box, Color color, double core) {
    double at(double part) => core + (1 - core) * part;
    canvas.drawRect(
      box,
      Paint()
        ..shader = ui.Gradient.radial(
          box.center,
          box.width / 2,
          [
            Colors.white,
            color,
            color.withValues(alpha: .34),
            color.withValues(alpha: .13),
            color.withValues(alpha: .035),
            color.withValues(alpha: 0),
          ],
          [0, core, at(.18), at(.4), at(.68), 1],
        ),
    );
  }

  static void _paintStar(Canvas canvas, Rect box, Color color) {
    _paintGlow(canvas, box, color, .075);
    for (final flat in [true, false]) {
      final ray = Rect.fromCenter(
        center: box.center,
        width: flat ? box.width : 1.5,
        height: flat ? 1.5 : box.height,
      );
      canvas.drawRect(
        ray,
        Paint()
          ..blendMode = BlendMode.plus
          ..shader = ui.Gradient.linear(
            flat ? ray.centerLeft : ray.topCenter,
            flat ? ray.centerRight : ray.bottomCenter,
            [
              color.withValues(alpha: 0),
              color.withValues(alpha: .22),
              Colors.white.withValues(alpha: .7),
              color.withValues(alpha: .22),
              color.withValues(alpha: 0),
            ],
            const [0, .4, .5, .6, 1],
          ),
      );
    }
  }

  /// A falling line that is brightest at its lower end.
  static void _paintStreak(Canvas canvas, Rect box, Color color) {
    final line = Rect.fromCenter(center: box.center, width: 4, height: 46);
    canvas.drawRRect(
      RRect.fromRectAndRadius(line, const Radius.circular(2)),
      Paint()
        ..shader = ui.Gradient.linear(
          line.topCenter,
          line.bottomCenter,
          [color.withValues(alpha: 0), color, Colors.white],
          const [0, .86, 1],
        ),
    );
  }

  static void _paintFlake(Canvas canvas, Offset center) {
    final line = Paint()
      ..color = Colors.white
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeWidth = 4.5;
    final arm = Path()
      ..moveTo(0, 0)
      ..lineTo(0, 42);
    for (final (from, side) in [(17.0, 11.0), (29.0, 8.0)]) {
      arm
        ..moveTo(-side, from + side)
        ..lineTo(0, from)
        ..lineTo(side, from + side);
    }
    canvas.save();
    canvas.translate(center.dx, center.dy);
    for (var i = 0; i < 6; i++) {
      canvas.drawPath(arm, line);
      canvas.rotate(math.pi / 3);
    }
    canvas.restore();
  }

  static void _paintHeart(Canvas canvas, Offset center, Color color) {
    const h = 13.0;
    final x = center.dx, y = center.dy;
    final heart = Path()
      ..moveTo(x, y + h)
      ..cubicTo(x - h * 1.6, y - h * .2, x - h * .6, y - h * 1.4, x, y - h * .4)
      ..cubicTo(x + h * .6, y - h * 1.4, x + h * 1.6, y - h * .2, x, y + h);
    canvas.drawPath(
      heart,
      Paint()
        ..color = color.withValues(alpha: .5)
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 4),
    );
    canvas.drawPath(heart, Paint()..color = color);
  }
}

/// Collects the particles of one frame and draws them together.
class SpriteBatch {
  SpriteBatch(this._sprites);

  static const _most = 560;
  static final _places = Float32List(_most * 4);
  static final _sources = Float32List(_most * 4);
  static final _tints = Int32List(_most);
  static final _paint = Paint()
    ..blendMode = BlendMode.plus
    ..filterQuality = FilterQuality.medium;

  final SkySprites _sprites;
  int _count = 0;

  /// Puts the middle of a sprite at [x], [y], drawn [width] wide.
  void add(
    Rect sprite,
    double x,
    double y,
    double width,
    double alpha, {
    double angle = 0,
    Color tint = Colors.white,
  }) {
    if (_count == _most || alpha <= 0) return;
    final scale = width / sprite.width, at = _count * 4;
    final cos = math.cos(angle) * scale, sin = math.sin(angle) * scale;
    final halfWidth = sprite.width / 2, halfHeight = sprite.height / 2;
    _places[at] = cos;
    _places[at + 1] = sin;
    _places[at + 2] = x - cos * halfWidth + sin * halfHeight;
    _places[at + 3] = y - sin * halfWidth - cos * halfHeight;
    _sources[at] = sprite.left;
    _sources[at + 1] = sprite.top;
    _sources[at + 2] = sprite.right;
    _sources[at + 3] = sprite.bottom;
    _tints[_count++] = tint.withValues(alpha: math.min(1, alpha)).toARGB32();
  }

  void draw(Canvas canvas) {
    if (_count == 0) return;
    canvas.drawRawAtlas(
      _sprites.image,
      Float32List.sublistView(_places, 0, _count * 4),
      Float32List.sublistView(_sources, 0, _count * 4),
      Int32List.sublistView(_tints, 0, _count),
      BlendMode.modulate,
      null,
      _paint,
    );
  }
}
