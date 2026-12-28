import 'dart:io';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'own_picture.dart';

/// Keeps the person's own picture and prepares it for the screen.
abstract final class PictureStudio {
  static const media = MethodChannel('agentdock/media');

  /// The app's own folder. Android removes it with the app.
  static Future<Directory> Function() folder = () async {
    final path = await media.invokeMethod<String>('backgrounds');
    return Directory(path!).create(recursive: true);
  };

  /// Opens Android's photo picker. Null when the person went back.
  static Future<String?> pick() async => (await media.invokeListMethod<String>(
    'pickMany',
    {'one': true},
  ))?.firstOrNull;

  /// Keeps a copy of the chosen picture, with the settings that suit it.
  static Future<OwnPicture> add(String uri) async {
    final bytes = await media.invokeMethod<Uint8List>('cropImage', {
      'uri': uri,
      'longest': 2400,
    });
    final name = 'background-${DateTime.now().millisecondsSinceEpoch}.jpg';
    await File('${(await folder()).path}/$name').writeAsBytes(bytes!);
    final image = await load(name);
    if (image == null) {
      throw PlatformException(
        code: 'image',
        message: 'This image could not be opened. Choose another one.',
      );
    }
    return suit(OwnPicture(name, width: image.width, height: image.height));
  }

  /// Sets light, contrast and color to what suits the picture.
  static Future<OwnPicture> suit(OwnPicture look) async {
    final image = await load(look.file);
    if (image == null) return look;
    const side = 32.0;
    final recorder = ui.PictureRecorder();
    Canvas(recorder).drawImageRect(
      image,
      Offset.zero & Size(image.width / 1, image.height / 1),
      const Rect.fromLTWH(0, 0, side, side),
      Paint()..filterQuality = FilterQuality.medium,
    );
    final picture = recorder.endRecording();
    final small = await picture.toImage(side.round(), side.round());
    picture.dispose();
    final pixels = await small.toByteData();
    small.dispose();
    return look.suited(pixels!.buffer.asUint8List());
  }

  /// Deletes every picture except [kept].
  static Future<void> clean(OwnPicture? kept) async {
    try {
      await for (final file in (await folder()).list()) {
        if (file is File && !file.path.endsWith(kept?.file ?? '/')) {
          await file.delete();
        }
      }
    } catch (_) {
      // A file that stays behind does no harm. The next change tries again.
    }
  }

  static ({String file, Future<ui.Image?> image})? _open;

  /// The picture as it was saved. One stays open, so that changes are quick.
  static Future<ui.Image?> load(String file) {
    final open = _open;
    if (open?.file == file) return open!.image;
    open?.image.then((image) => image?.dispose());
    final image = _read(file);
    _open = (file: file, image: image);
    return image;
  }

  static Future<ui.Image?> _read(String file) async {
    try {
      final bytes = await File('${(await folder()).path}/$file').readAsBytes();
      final codec = await ui.instantiateImageCodec(bytes);
      final image = (await codec.getNextFrame()).image;
      codec.dispose();
      return image;
    } catch (_) {
      return null;
    }
  }

  /// Draws the part in view with all settings into one image, so the effects
  /// that move in front of it cost nothing extra.
  static Future<ui.Image> develop(
    ui.Image source,
    OwnPicture look,
    Size size,
    double ratio,
  ) async {
    final box = Offset.zero & size * ratio;
    final scale = math.max(
      box.width / source.width,
      box.height / source.height,
    );
    final part = box.size / scale;
    final sigma = look.blur * 24 * ratio;
    final recorder = ui.PictureRecorder();
    Canvas(recorder).drawImageRect(
      source,
      Offset(
            (source.width - part.width) * look.x,
            (source.height - part.height) * look.y,
          ) &
          part,
      box,
      Paint()
        ..filterQuality = FilterQuality.medium
        ..colorFilter = ColorFilter.matrix(look.matrix)
        ..imageFilter = sigma < .5
            ? null
            : ui.ImageFilter.blur(
                sigmaX: sigma,
                sigmaY: sigma,
                tileMode: TileMode.mirror,
              ),
    );
    final picture = recorder.endRecording();
    try {
      return await picture.toImage(
        math.max(1, box.width.round()),
        math.max(1, box.height.round()),
      );
    } finally {
      picture.dispose();
    }
  }
}
