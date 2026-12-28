import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../../console_theme.dart';
import 'festive_sky.dart';
import 'picture_studio.dart';

/// The picture behind the consoles: the painted one of the theme, one of the
/// person's own, or none. Decoration only, so screen readers skip it.
class ConsoleBackdrop extends StatefulWidget {
  const ConsoleBackdrop({super.key, required this.appearance, this.seconds});
  final ConsoleAppearance appearance;

  /// Moves the light in the picture. Without it the picture stands still.
  final ValueListenable<double>? seconds;

  @override
  State<ConsoleBackdrop> createState() => _ConsoleBackdropState();
}

typedef _Order = ({OwnPicture look, Size size, double ratio});

class _ConsoleBackdropState extends State<ConsoleBackdrop> {
  Size _box = Size.zero;
  ui.Image? _ready;
  _Order? _done, _wanted;
  bool _working = false;

  /// The keyboard and a growing message box take room from below. The picture
  /// keeps its size then, so nothing behind the text moves.
  Size _steady(BoxConstraints room) {
    final now = room.biggest;
    return _box = now.width == _box.width
        ? Size(now.width, math.max(now.height, _box.height))
        : now;
  }

  Future<void> _develop(_Order order) async {
    _wanted = order;
    if (_working || order == _done) return;
    _working = true;
    while (mounted && _done != _wanted) {
      final now = _wanted!;
      final source = await PictureStudio.load(now.look.file);
      final image = source == null
          ? null
          : await PictureStudio.develop(source, now.look, now.size, now.ratio);
      if (!mounted) {
        image?.dispose();
        break;
      }
      final old = _ready;
      setState(() {
        _ready = image;
        _done = now;
      });
      WidgetsBinding.instance.addPostFrameCallback((_) => old?.dispose());
    }
    _working = false;
  }

  @override
  void dispose() {
    _ready?.dispose();
    super.dispose();
  }

  Widget _painted(ConsoleAppearance a) {
    final screen = MediaQuery.sizeOf(context);
    final tall = screen.height > screen.width;
    final christmas = a.themeId == 'christmas';
    return Stack(
      fit: StackFit.expand,
      children: [
        Opacity(
          // Christmas is painted dark enough for text.
          opacity: christmas ? .8 : .5,
          child: Image.asset(
            a.theme.picture(tall: tall),
            key: const ValueKey('console-texture'),
            fit: BoxFit.cover,
            alignment: a.theme.pictureAlignment,
            gaplessPlayback: true,
            errorBuilder: (_, _, _) => const SizedBox(),
          ),
        ),
        if (christmas && a.stars && widget.seconds != null)
          RepaintBoundary(
            child: CustomPaint(
              painter: CandleFlamesPainter(widget.seconds!, tall: tall),
            ),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final a = widget.appearance, own = a.ownPicture;
    if (own == null && !a.themePicture) return const SizedBox();
    return IgnorePointer(
      child: ExcludeSemantics(
        child: ClipRect(
          child: LayoutBuilder(
            builder: (context, room) {
              final size = _steady(room);
              if (own != null && !size.isEmpty) {
                final ratio = MediaQuery.devicePixelRatioOf(context);
                _develop((look: own, size: size, ratio: ratio));
              }
              return OverflowBox(
                alignment: Alignment.topCenter,
                minHeight: size.height,
                maxHeight: size.height,
                child: own == null
                    ? _painted(a)
                    : RawImage(
                        key: const ValueKey('console-own-picture'),
                        image: _ready,
                        fit: BoxFit.fill,
                      ),
              );
            },
          ),
        ),
      ),
    );
  }
}
