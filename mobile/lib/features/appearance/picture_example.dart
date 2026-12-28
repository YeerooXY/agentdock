import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../console_surface.dart';
import '../../console_theme.dart';
import '../../dock_style.dart';
import '../console/console_chat_items.dart';
import 'appearance_draft.dart';

/// A console as large as the real one, made smaller, with the person's picture
/// behind it. The picture then shows the same part as behind the real one. A
/// finger or the arrow keys move it.
class PictureExample extends StatefulWidget {
  const PictureExample({super.key, required this.draft, required this.onMoved});
  final AppearanceDraft draft;
  final ValueChanged<OwnPicture> onMoved;

  @override
  State<PictureExample> createState() => _PictureExampleState();
}

class _PictureExampleState extends State<PictureExample> {
  bool _focused = false;

  /// How far the picture reaches over a console of this size.
  Offset _spare(OwnPicture look, Size console) {
    final scale = math.max(
      console.width / look.width,
      console.height / look.height,
    );
    return Offset(
      look.width * scale - console.width,
      look.height * scale - console.height,
    );
  }

  void _move(Offset delta, Size console) {
    final look = widget.draft.value.picture;
    if (look == null) return;
    final spare = _spare(look, console);
    double moved(double at, double by, double spare) =>
        spare < 1 ? at : (at - by / spare).clamp(0.0, 1.0);
    widget.onMoved(
      look.copyWith(
        x: moved(look.x, delta.dx, spare.dx),
        y: moved(look.y, delta.dy, spare.dy),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final screen = MediaQuery.sizeOf(context);
    final edges = MediaQuery.paddingOf(context).vertical;
    final console = Size(
      screen.width - 16,
      math.max(180, screen.height - edges - 176),
    );
    final look = widget.draft.value.picture;
    final spare = look == null ? Offset.zero : _spare(look, console);
    final still = consoleMotionReduced(context);
    // Said until the picture was moved for the first time.
    final hint =
        look != null &&
        look.x == .5 &&
        look.y == .5 &&
        (spare.dx >= 1 || spare.dy >= 1);
    return LayoutBuilder(
      builder: (context, room) {
        final shown = applyBoxFit(
          BoxFit.contain,
          console,
          room.biggest,
        ).destination;
        return Center(
          child: SizedBox.fromSize(
            size: shown,
            child: Stack(
              alignment: Alignment.bottomCenter,
              children: [
                Positioned.fill(
                  child: FittedBox(child: _console(console, still)),
                ),
                IgnorePointer(
                  child: ExcludeSemantics(
                    child: AnimatedOpacity(
                      opacity: hint ? 1 : 0,
                      duration: Duration(milliseconds: still ? 0 : 220),
                      child: Padding(
                        padding: EdgeInsets.fromLTRB(
                          8,
                          0,
                          8,
                          math.min(16, shown.height * .06),
                        ),
                        child: const FittedBox(
                          fit: BoxFit.scaleDown,
                          child: _Hint(),
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _console(Size console, bool still) => CallbackShortcuts(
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
          hint: 'Drag it or press the arrow keys to choose the part you see',
          child: ExcludeSemantics(
            child: AnimatedContainer(
              duration: Duration(milliseconds: still ? 0 : 160),
              width: console.width,
              height: console.height,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(DockRadius.panel),
                boxShadow: [
                  BoxShadow(
                    color: blue.withValues(alpha: _focused ? .55 : .22),
                    blurRadius: _focused ? 44 : 36,
                  ),
                ],
              ),
              child: IgnorePointer(
                child: ConsoleSurface(
                  appearance: widget.draft.value,
                  openingKey: 'own-picture',
                  child: MediaQuery.withNoTextScaling(
                    child: const _Conversation(),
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

class _Conversation extends StatelessWidget {
  const _Conversation();

  @override
  Widget build(BuildContext context) => const Padding(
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
}

class _Hint extends StatelessWidget {
  const _Hint();

  @override
  Widget build(BuildContext context) => MediaQuery.withClampedTextScaling(
    maxScaleFactor: 1.5,
    child: Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
      decoration: BoxDecoration(
        color: const Color(0xcc0b0c14),
        borderRadius: BorderRadius.circular(DockRadius.inset),
      ),
      child: const Row(
        mainAxisSize: MainAxisSize.min,
        spacing: 7,
        children: [
          Icon(Icons.open_with, size: 16, color: Colors.white),
          Text(
            'Drag to move',
            style: TextStyle(
              fontSize: 13,
              height: 1.2,
              letterSpacing: 0,
              color: Colors.white,
            ),
          ),
        ],
      ),
    ),
  );
}
