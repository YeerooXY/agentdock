import 'dart:math' as math;
import 'dart:typed_data';

/// A picture of the person's own as the background, and how it is shown.
class OwnPicture {
  const OwnPicture(
    this.file, {
    required this.width,
    required this.height,
    this.light = .5,
    this.contrast = 1,
    this.color = 1,
    this.blur = 0,
    this.x = .5,
    this.y = .5,
  });

  /// The name in the app's own folder.
  final String file;
  final int width, height;

  /// 1 leaves them as they are. [color] 0 is a grey picture.
  final double light, contrast, color;

  /// From 0, sharp, to 1.
  final double blur;

  /// The part that stays in view when the picture is wider or taller than the
  /// screen, from 0 to 1.
  final double x, y;

  static const lightRange = (.1, 1.5);
  static const contrastRange = (.5, 1.5);
  static const colorRange = (0.0, 2.0);
  static const blurRange = (0.0, 1.0);

  OwnPicture copyWith({
    double? light,
    double? contrast,
    double? color,
    double? blur,
    double? x,
    double? y,
  }) => OwnPicture(
    file,
    width: width,
    height: height,
    light: light ?? this.light,
    contrast: contrast ?? this.contrast,
    color: color ?? this.color,
    blur: blur ?? this.blur,
    x: x ?? this.x,
    y: y ?? this.y,
  );

  /// What suits the picture: light text stays readable on it, a flat picture
  /// gets more contrast and a dull one more color. [pixels] are a small copy
  /// with four bytes each. src/own-picture.js does the same on the PC.
  OwnPicture suited(Uint8List pixels) {
    final lights = <double>[];
    var strength = 0.0;
    for (var i = 0; i + 3 < pixels.length; i += 4) {
      final r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      lights.add((.2126 * r + .7152 * g + .0722 * b) / 255);
      strength +=
          (math.max(r, math.max(g, b)) - math.min(r, math.min(g, b))) / 255;
    }
    if (lights.isEmpty) return this;
    lights.sort();
    strength /= lights.length;
    final dark = lights[(lights.length * .1).floor()];
    final bright = lights[(lights.length * .9).floor()];
    double step(double value) => (value * 20).round() / 20;
    final contrast = step((.55 / math.max(.01, bright - dark)).clamp(1, 1.25));
    final shown = .5 + (bright - .5) * contrast;
    return copyWith(
      light: shown <= .3 ? 1 : step(.3 / shown),
      contrast: contrast,
      // A grey picture stays grey.
      color: strength < .04 ? 1 : step((.3 / strength).clamp(1, 1.3)),
    );
  }

  Map<String, Object> toJson() => {
    'file': file,
    'width': width,
    'height': height,
    'light': light,
    'contrast': contrast,
    'color': color,
    'blur': blur,
    'x': x,
    'y': y,
  };

  static OwnPicture? fromJson(Object? value) {
    if (value is! Map) return null;
    final file = value['file'];
    final width = value['width'], height = value['height'];
    if (file is! String || !RegExp(r'^[\w-]+\.jpg$').hasMatch(file)) {
      return null;
    }
    if (width is! int || height is! int || width < 1 || height < 1) return null;
    double read(String key, double otherwise, (double, double) range) =>
        value[key] is num
        ? (value[key] as num).toDouble().clamp(range.$1, range.$2)
        : otherwise;
    return OwnPicture(
      file,
      width: width,
      height: height,
      light: read('light', .5, lightRange),
      contrast: read('contrast', 1, contrastRange),
      color: read('color', 1, colorRange),
      blur: read('blur', 0, blurRange),
      x: read('x', .5, (0, 1)),
      y: read('y', .5, (0, 1)),
    );
  }

  /// Color, contrast and light in one step, for a color filter. The PC uses
  /// the filters of the browser in the same order.
  List<double> get matrix {
    const weights = [.2126, .7152, .0722];
    final power = contrast * light;
    final lift = 127.5 * (1 - contrast) * light;
    return [
      for (var own = 0; own < 3; own++) ...[
        for (var i = 0; i < 3; i++)
          power * (weights[i] * (1 - color) + (i == own ? color : 0)),
        0,
        lift,
      ],
      0, 0, 0, 1, 0, //
    ];
  }

  Record get _fields =>
      (file, width, height, light, contrast, color, blur, x, y);
  @override
  bool operator ==(Object other) =>
      other is OwnPicture && other._fields == _fields;
  @override
  int get hashCode => _fields.hashCode;
}
