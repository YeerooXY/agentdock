import 'package:flutter/material.dart';

import 'dock_style.dart';

/// Round button over the reader or chat that returns to the newest output.
/// It shows only while [visible]; a dot marks output that arrived while the
/// reader was scrolled up. Hidden, it takes no taps, focus or semantics.
class LatestOutputButton extends StatelessWidget {
  final bool visible;
  final bool fresh;
  final VoidCallback onPressed;
  const LatestOutputButton({
    super.key,
    required this.visible,
    required this.fresh,
    required this.onPressed,
  });

  @override
  Widget build(BuildContext context) {
    final motion = MediaQuery.disableAnimationsOf(context)
        ? Duration.zero
        : const Duration(milliseconds: 180);
    final scheme = Theme.of(context).colorScheme;
    return IgnorePointer(
      ignoring: !visible,
      child: ExcludeFocus(
        excluding: !visible,
        child: ExcludeSemantics(
          excluding: !visible,
          child: AnimatedScale(
            scale: visible ? 1 : 0.6,
            duration: motion,
            curve: Curves.easeOutCubic,
            child: AnimatedOpacity(
              opacity: visible ? 1 : 0,
              duration: motion,
              child: Semantics(
                button: true,
                label: fresh
                    ? 'Latest output, new output below'
                    : 'Latest output',
                excludeSemantics: true,
                child: Stack(
                  clipBehavior: Clip.none,
                  children: [
                    Material(
                      color: const Color(0xf0262a36),
                      shape: const CircleBorder(),
                      elevation: 3,
                      child: IconButton(
                        key: const ValueKey('reader-latest'),
                        tooltip: 'Latest output',
                        onPressed: onPressed,
                        constraints: const BoxConstraints.tightFor(
                          width: 48,
                          height: 48,
                        ),
                        icon: const Icon(
                          Icons.keyboard_double_arrow_down_rounded,
                          color: consoleText,
                        ),
                      ),
                    ),
                    Positioned(
                      top: 2,
                      right: 2,
                      child: AnimatedScale(
                        scale: fresh ? 1 : 0,
                        duration: motion,
                        child: Container(
                          width: 12,
                          height: 12,
                          decoration: BoxDecoration(
                            color: scheme.primary,
                            shape: BoxShape.circle,
                            border: Border.all(
                              color: const Color(0xff262a36),
                              width: 2,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
