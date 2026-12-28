import 'package:flutter/material.dart';

/// Lets a box grow and shrink softly with its text.
class SoftSize extends StatelessWidget {
  const SoftSize({
    super.key,
    this.alignment = Alignment.bottomCenter,
    required this.child,
  });

  /// The side that stays in view. In the message box it is the line being
  /// written, and the box follows upwards.
  final Alignment alignment;
  final Widget child;

  @override
  Widget build(BuildContext context) => MediaQuery.disableAnimationsOf(context)
      ? child
      : AnimatedSize(
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOutCubic,
          alignment: alignment,
          child: child,
        );
}
