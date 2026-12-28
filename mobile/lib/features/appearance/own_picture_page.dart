import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../console_theme.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import '../../settings_rows.dart';
import '../console/glow_tap.dart';
import 'appearance_draft.dart';
import 'picture_example.dart';
import 'picture_studio.dart';

/// Shows the person's own picture behind a console, with everything that can
/// be changed about it.
class OwnPicturePage extends StatefulWidget {
  const OwnPicturePage({super.key, required this.client, this.adding});
  final DockClient client;

  /// The address of a picture that was just chosen.
  final String? adding;

  @override
  State<OwnPicturePage> createState() => _OwnPicturePageState();
}

class _OwnPicturePageState extends State<OwnPicturePage> {
  late final _draft = AppearanceDraft(widget.client);
  bool _busy = false;
  String _error = '';

  OwnPicture? get _look => _draft.value.picture;

  @override
  void initState() {
    super.initState();
    if (widget.adding case final address?) _run(() => _add(address));
  }

  @override
  void dispose() {
    _draft.dispose();
    super.dispose();
  }

  void _show(OwnPicture look) =>
      _draft.save(_draft.value.copyWith(background: 'own', picture: look));

  Future<void> _run(Future<void> Function() work) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = '';
    });
    try {
      await work();
    } on PlatformException catch (problem) {
      _error =
          problem.message ??
          'This image could not be opened. Choose another one.';
    } catch (_) {
      _error = 'The picture could not be saved. Free some space and try again.';
    }
    _busy = false;
    if (mounted) setState(() {});
  }

  Future<void> _add(String address) async {
    final look = await PictureStudio.add(address);
    if (!mounted) return;
    _show(look);
    await PictureStudio.clean(look);
  }

  Future<void> _change() async {
    final address = await PictureStudio.pick();
    if (address != null) await _add(address);
  }

  Future<void> _suit() async {
    final look = _look;
    if (look == null) return;
    final next = await PictureStudio.suit(look);
    // It may have been dragged meanwhile.
    if (mounted) _show(next.copyWith(x: _look?.x, y: _look?.y));
  }

  void _remove() {
    _draft.save(_draft.value.withoutPicture());
    PictureStudio.clean(null);
    Navigator.pop(context, true);
  }

  Widget _slider(
    OwnPicture look,
    String name,
    double value,
    (double, double) range,
    OwnPicture Function(OwnPicture look, double value) change,
  ) {
    String percent(double value) => '${(value * 100).round()}%';
    final scaler = MediaQuery.textScalerOf(context);
    final title = Text(name, style: const TextStyle(fontSize: 16));
    final shown = Text(
      percent(value),
      textAlign: TextAlign.end,
      style: const TextStyle(color: muted),
    );
    final slider = SliderTheme(
      // The steps are too close together to be shown.
      data: SliderTheme.of(context)
          .copyWith(tickMarkShape: SliderTickMarkShape.noTickMark),
      child: Slider(
        value: value,
        min: range.$1,
        max: range.$2,
        divisions: ((range.$2 - range.$1) * 20).round(),
        padding: const EdgeInsets.symmetric(vertical: 14),
        semanticFormatterCallback: (value) => '$name: ${percent(value)}',
        onChanged: (value) =>
            _show(change(_look ?? look, (value * 20).round() / 20)),
      ),
    );
    // Large letters take a line of their own.
    if (scaler.scale(10) > 14) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(child: title),
              shown,
            ],
          ),
          slider,
        ],
      );
    }
    return Row(
      children: [
        SizedBox(width: scaler.scale(92), child: title),
        Expanded(child: slider),
        SizedBox(width: scaler.scale(50), child: shown),
      ],
    );
  }

  List<Widget> _sliders(OwnPicture look) => [
    _slider(
      look,
      'Brightness',
      look.light,
      OwnPicture.lightRange,
      (look, value) => look.copyWith(light: value),
    ),
    _slider(
      look,
      'Contrast',
      look.contrast,
      OwnPicture.contrastRange,
      (look, value) => look.copyWith(contrast: value),
    ),
    _slider(
      look,
      'Color',
      look.color,
      OwnPicture.colorRange,
      (look, value) => look.copyWith(color: value),
    ),
    _slider(
      look,
      'Blur',
      look.blur,
      OwnPicture.blurRange,
      (look, value) => look.copyWith(blur: value),
    ),
  ];

  /// An action with its picture, for the bar at the top.
  Widget _barAction(
    IconData icon,
    String text,
    String spoken,
    VoidCallback press,
  ) => TextButton(
    onPressed: press,
    style: TextButton.styleFrom(
      padding: const EdgeInsets.symmetric(horizontal: 10),
    ),
    child: MediaQuery.withClampedTextScaling(
      maxScaleFactor: 1.3,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        spacing: 1,
        children: [
          Icon(icon, size: 24),
          Text(
            text,
            semanticsLabel: spoken,
            style: const TextStyle(fontSize: 12, height: 1.2, letterSpacing: 0),
          ),
        ],
      ),
    ),
  );

  Widget _auto() {
    // Two themes end in a dark color, where black letters could not be read.
    final front = textOn(Color.lerp(blue, pink, .5)!);
    return GlowTap(
      radius: DockRadius.control,
      glow: blue.withValues(alpha: .35),
      ground: DecoratedBox(decoration: BoxDecoration(gradient: dockGradient)),
      onTap: () => _run(_suit),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 46),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            spacing: 8,
            children: [
              Icon(Icons.auto_fix_high, size: 20, color: front),
              Text(
                'Auto',
                semanticsLabel: 'Automatic',
                style: TextStyle(
                  fontSize: 16,
                  letterSpacing: 0,
                  fontWeight: FontWeight.w600,
                  color: front,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _message(String text) => Semantics(
    liveRegion: true,
    child: Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Text(text, style: TextStyle(color: accentText)),
    ),
  );

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: _draft,
    builder: (context, _) {
      final look = _look;
      return Scaffold(
        appBar: AppBar(
          title: const Text('My picture'),
          actions: [
            if (look != null) ...[
              _barAction(
                Icons.image_outlined,
                'Change',
                'Change picture',
                () => _run(_change),
              ),
              _barAction(
                Icons.delete_outline,
                'Remove',
                'Remove picture',
                _remove,
              ),
              const SizedBox(width: 6),
            ],
          ],
        ),
        body: SafeArea(child: look == null ? _empty() : _page(look)),
      );
    },
  );

  Widget _empty() {
    final error = _error.isEmpty ? _draft.error : _error;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: _busy
            ? const CircularProgressIndicator()
            : Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (error.isNotEmpty) _message(error),
                  FilledButton(
                    onPressed: () => _run(_change),
                    child: const Text('Choose a picture'),
                  ),
                ],
              ),
      ),
    );
  }

  Widget _page(OwnPicture look) => LayoutBuilder(
    builder: (context, room) {
      final error = _error.isEmpty ? _draft.error : _error;
      final beside = room.maxWidth > room.maxHeight;
      return Flex(
        direction: beside ? Axis.horizontal : Axis.vertical,
        children: [
          Expanded(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(8, 8, 8, 14),
              child: Stack(
                alignment: Alignment.center,
                fit: StackFit.expand,
                children: [
                  PictureExample(draft: _draft, onMoved: _show),
                  // The picture can be dragged from below it as well.
                  if (_busy)
                    const IgnorePointer(
                      child: Center(child: CircularProgressIndicator()),
                    ),
                ],
              ),
            ),
          ),
          ConstrainedBox(
            constraints: beside
                ? BoxConstraints.tightFor(
                    width: math.min(400, room.maxWidth * .55),
                  )
                : BoxConstraints(maxWidth: 560, maxHeight: room.maxHeight * .6),
            child: Material(
              color: settingsSurface,
              borderRadius: beside
                  ? BorderRadius.circular(DockRadius.panel)
                  : const BorderRadius.vertical(
                      top: Radius.circular(DockRadius.panel),
                    ),
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 12),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (error.isNotEmpty) _message(error),
                    Row(
                      children: [
                        const Expanded(
                          child: Text(
                            'Adjust',
                            style: TextStyle(
                              fontSize: 19,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        _auto(),
                      ],
                    ),
                    const SizedBox(height: 8),
                    ..._sliders(look),
                  ],
                ),
              ),
            ),
          ),
        ],
      );
    },
  );
}
