import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../action_row.dart';
import '../../console_surface.dart';
import '../../console_theme.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import '../../settings_rows.dart';
import '../console/console_chat_items.dart';
import 'appearance_draft.dart';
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
  bool _busy = false, _focused = false;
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

  /// Moves the picture behind a console of this size.
  void _move(Offset delta, Size console) {
    final look = _look;
    if (look == null) return;
    final scale = math.max(
      console.width / look.width,
      console.height / look.height,
    );
    double moved(double at, double by, double spare) =>
        spare < 1 ? at : (at - by / spare).clamp(0.0, 1.0);
    _show(
      look.copyWith(
        x: moved(look.x, delta.dx, look.width * scale - console.width),
        y: moved(look.y, delta.dy, look.height * scale - console.height),
      ),
    );
  }

  /// A console as large as the real one, made smaller. The picture then shows
  /// the same part as behind the real one.
  Widget _example() {
    final screen = MediaQuery.sizeOf(context);
    final edges = MediaQuery.paddingOf(context).vertical;
    final console = Size(
      screen.width - 16,
      math.max(180, screen.height - edges - 176),
    );
    return FittedBox(
      child: CallbackShortcuts(
        bindings: {
          for (final (key, step) in [
            (LogicalKeyboardKey.arrowLeft, const Offset(-16, 0)),
            (LogicalKeyboardKey.arrowRight, const Offset(16, 0)),
            (LogicalKeyboardKey.arrowUp, const Offset(0, -16)),
            (LogicalKeyboardKey.arrowDown, const Offset(0, 16)),
          ])
            SingleActivator(key): () => _move(step, console),
        },
        child: FocusableActionDetector(
          onShowFocusHighlight: (on) => setState(() => _focused = on),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onPanUpdate: (drag) => _move(drag.delta, console),
            child: Semantics(
              image: true,
              label: 'Your picture behind a console',
              child: ExcludeSemantics(
                child: AnimatedContainer(
                  duration: Duration(
                    milliseconds: consoleMotionReduced(context) ? 0 : 160,
                  ),
                  width: console.width,
                  height: console.height,
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(DockRadius.panel),
                    boxShadow: [
                      if (_focused)
                        BoxShadow(
                          color: blue.withValues(alpha: .45),
                          blurRadius: 32,
                        ),
                    ],
                  ),
                  child: IgnorePointer(
                    child: ConsoleSurface(
                      appearance: _draft.value,
                      openingKey: 'own-picture',
                      child: MediaQuery.withNoTextScaling(
                        child: _conversation(),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _conversation() => const Padding(
    padding: EdgeInsets.symmetric(horizontal: 14, vertical: 18),
    child: Wrap(
      runSpacing: 18,
      children: [
        ChatUserMessage(item: {'text': 'Do all the checks pass?'}),
        ChatAgentMessage(
          item: {
            'text': 'Yes, all 24 of them. I also cleaned up the old files.',
          },
        ),
      ],
    ),
  );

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

  Widget _panel(OwnPicture look) => Column(
    mainAxisSize: MainAxisSize.min,
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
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
      const SizedBox(height: 8),
      ActionRow(
        children: [
          TextButton(
            onPressed: () => _run(_suit),
            child: const Text('Auto', semanticsLabel: 'Automatic'),
          ),
          TextButton(
            onPressed: () => _run(_change),
            child: const Text('Change', semanticsLabel: 'Change picture'),
          ),
          TextButton(
            onPressed: _remove,
            child: const Text('Remove', semanticsLabel: 'Remove picture'),
          ),
        ],
      ),
    ],
  );

  Widget _message(String text) => Semantics(
    liveRegion: true,
    child: Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Text(text, style: TextStyle(color: accentText)),
    ),
  );

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('My picture')),
    body: SafeArea(
      child: ListenableBuilder(
        listenable: _draft,
        builder: (context, _) => LayoutBuilder(
          builder: (context, room) {
            final look = _look;
            final error = _error.isEmpty ? _draft.error : _error;
            final beside = room.maxWidth > room.maxHeight;
            if (look == null) {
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
            return Flex(
              direction: beside ? Axis.horizontal : Axis.vertical,
              children: [
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.all(8),
                    child: Stack(
                      alignment: Alignment.center,
                      fit: StackFit.expand,
                      children: [
                        _example(),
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
                          width: math.min(380, room.maxWidth * .55),
                        )
                      : BoxConstraints(
                          maxWidth: 560,
                          maxHeight: room.maxHeight * .6,
                        ),
                  child: Material(
                    color: settingsSurface,
                    borderRadius: beside
                        ? BorderRadius.circular(DockRadius.panel)
                        : const BorderRadius.vertical(
                            top: Radius.circular(DockRadius.panel),
                          ),
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          if (error.isNotEmpty) _message(error),
                          const Text(
                            'Drag the picture to choose the part you see.',
                            style: TextStyle(color: muted),
                          ),
                          const SizedBox(height: 4),
                          _panel(look),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    ),
  );
}
