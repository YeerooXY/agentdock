import 'package:flutter/material.dart';

import '../../dock_style.dart';

/// A card or row to press. Focus and hover make it grow slightly with a soft
/// glow; with reduced motion only the glow stays.
class GlowTap extends StatefulWidget {
  final Widget child;
  final Widget? ground;
  final VoidCallback? onTap, onLongPress;
  final double radius;
  final Color? glow;

  /// Takes the focus when it appears.
  final bool autofocus;

  /// Where the focus returns to it from somewhere else.
  final FocusNode? focusNode;
  const GlowTap({
    super.key,
    required this.child,
    required this.onTap,
    this.onLongPress,
    this.ground,
    this.radius = DockRadius.panel,
    this.glow,
    this.autofocus = false,
    this.focusNode,
  });

  @override
  State<GlowTap> createState() => _GlowTapState();
}

class _GlowTapState extends State<GlowTap> {
  bool focused = false, hovered = false;
  final _own = FocusNode();
  FocusNode get node => widget.focusNode ?? _own;

  @override
  void initState() {
    super.initState();
    // The control pressed before is gone only after this frame, so the plain
    // autofocus of the ink well would lose to it.
    if (widget.autofocus) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) node.requestFocus();
      });
    }
  }

  @override
  void dispose() {
    _own.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final still = MediaQuery.disableAnimationsOf(context);
    final lit =
        hovered ||
        focused &&
            FocusManager.instance.highlightMode ==
                FocusHighlightMode.traditional;
    final shape = BorderRadius.circular(widget.radius);
    final duration = Duration(milliseconds: still ? 0 : 160);
    return AnimatedScale(
      scale: lit && !still ? 1.015 : 1,
      duration: duration,
      child: AnimatedContainer(
        duration: duration,
        decoration: BoxDecoration(
          borderRadius: shape,
          boxShadow: [
            if (lit)
              BoxShadow(color: blue.withValues(alpha: .45), blurRadius: 24)
            else if (widget.glow != null)
              BoxShadow(color: widget.glow!, blurRadius: 24),
          ],
        ),
        child: ClipRRect(
          borderRadius: shape,
          child: Stack(
            // A card that stands in a row of equal heights can be pressed
            // everywhere.
            fit: StackFit.passthrough,
            children: [
              if (widget.ground != null)
                Positioned.fill(
                  child: ExcludeSemantics(
                    child: RepaintBoundary(child: widget.ground),
                  ),
                ),
              Material(
                type: MaterialType.transparency,
                child: MergeSemantics(
                  child: Semantics(
                    button: widget.onTap != null,
                    child: InkWell(
                      focusNode: node,
                      onTap: widget.onTap,
                      onLongPress: widget.onLongPress,
                      onFocusChange: (value) => setState(() => focused = value),
                      onHover: (value) => setState(() => hovered = value),
                      child: widget.child,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
