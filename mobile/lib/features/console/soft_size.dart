import 'package:flutter/material.dart';

/// Lets the box grow and shrink softly with its text. The line being written
/// is in view from the start, and the box follows upwards.
class SoftSize extends StatelessWidget {
  const SoftSize({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => MediaQuery.disableAnimationsOf(context)
      ? child
      : AnimatedSize(
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOutCubic,
          alignment: Alignment.bottomCenter,
          child: child,
        );
}
