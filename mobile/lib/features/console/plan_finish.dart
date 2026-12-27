import 'package:flutter/material.dart';

import '../../agent_identity.dart';
import '../../dock_style.dart';

enum PlanTier { plain, paid, top }

/// How the card of an account looks. Codex Pro is OpenAI's top plan, while Pro
/// is the first paid plan of Claude and most others.
PlanTier planTier(String provider, String plan) {
  final name = plan.toLowerCase().replaceAll('_', ' ');
  if (name.isEmpty || RegExp(r'\bfree\b').hasMatch(name)) return PlanTier.plain;
  if (RegExp(r'\b(max|ultra|power|enterprise)\b|\bpro ?\+').hasMatch(name) ||
      provider == 'codex' && name.startsWith('pro')) {
    return PlanTier.top;
  }
  return PlanTier.paid;
}

/// "plus" and "free_workspace" as people know them.
String planName(Object? plan) {
  final name = plan is String ? plan.replaceAll('_', ' ').trim() : '';
  return name.isEmpty ? '' : name[0].toUpperCase() + name.substring(1);
}

/// The ground of an account card: calm for free plans, the agent's own ice for
/// paid ones, and moving opal with a colour-turning edge for the top plans.
class PlanFinish extends StatefulWidget {
  final String provider;
  final PlanTier tier;

  /// Off for a used-up account, which should not draw the eye.
  final bool moving;
  const PlanFinish({
    super.key,
    required this.provider,
    required this.tier,
    this.moving = true,
  });

  @override
  State<PlanFinish> createState() => _PlanFinishState();
}

class _PlanFinishState extends State<PlanFinish>
    with SingleTickerProviderStateMixin {
  late final motion = AnimationController(
    vsync: this,
    duration: const Duration(seconds: 8),
  );
  bool get top => widget.tier == PlanTier.top;

  void _sync() {
    final move =
        widget.moving &&
        widget.tier != PlanTier.plain &&
        !MediaQuery.disableAnimationsOf(context);
    if (move == motion.isAnimating) return;
    move ? motion.repeat() : motion.reset();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sync();
  }

  @override
  void didUpdateWidget(PlanFinish old) {
    super.didUpdateWidget(old);
    _sync();
  }

  @override
  void dispose() {
    motion.dispose();
    super.dispose();
  }

  Widget _material() {
    final own = switch (widget.provider) {
      _ when top => 'opal',
      'claude' => 'ember',
      'codex' => 'sapphire',
      _ => null,
    };
    // Other agents get the same ice in their own colour.
    return Image.asset(
      'assets/cards/${own ?? 'sapphire'}.webp',
      fit: BoxFit.cover,
      color: own == null ? AgentIdentity.of(widget.provider).color : null,
      colorBlendMode: own == null ? BlendMode.color : null,
    );
  }

  Widget _shade(List<Color> across) => DecoratedBox(
    decoration: BoxDecoration(gradient: LinearGradient(colors: across)),
    child: const DecoratedBox(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.bottomCenter,
          end: Alignment.topCenter,
          colors: [Color(0x99070a12), Color(0x00070a12)],
          stops: [0, .7],
        ),
      ),
    ),
  );

  /// Light that crosses the card once and then rests.
  Widget _sheen(List<Color> colors) => Align(
    alignment: Alignment.centerLeft,
    child: FractionallySizedBox(
      widthFactor: .5,
      heightFactor: 1,
      child: SlideTransition(
        position: Tween(begin: const Offset(-1.1, 0), end: const Offset(2.1, 0))
            .animate(
              CurvedAnimation(
                parent: motion,
                curve: const Interval(.5, 1, curve: Curves.easeInOut),
              ),
            ),
        child: DecoratedBox(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: const Alignment(-1, -.35),
              end: const Alignment(1, .35),
              colors: colors,
            ),
          ),
        ),
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    if (widget.tier == PlanTier.plain) {
      return const DecoratedBox(
        decoration: BoxDecoration(
          gradient: LinearGradient(
            colors: [Color(0xf20e1420), Color(0xd91b2638)],
          ),
        ),
      );
    }
    if (!top) {
      return Stack(
        fit: StackFit.expand,
        children: [
          _material(),
          _shade(const [
            Color(0xd9070a12),
            Color(0xa6070a12),
            Color(0x73070a12),
          ]),
          _sheen(const [
            Color(0x00ffffff),
            Color(0x26ffffff),
            Color(0x00ffffff),
          ]),
        ],
      );
    }
    return Stack(
      fit: StackFit.expand,
      children: [
        OverflowBox(
          maxWidth: 1400,
          maxHeight: 1400,
          child: RotationTransition(
            turns: motion,
            child: const SizedBox.square(
              dimension: 1400,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: SweepGradient(
                    colors: [
                      Color(0xff7fe9ff),
                      Color(0xff8f7bff),
                      Color(0xffff7bd5),
                      Color(0xffffc46b),
                      Color(0xff85ffb1),
                      Color(0xff7fe9ff),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.all(2),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(DockRadius.panel - 2),
            child: Stack(
              fit: StackFit.expand,
              children: [
                _material(),
                _shade(const [
                  Color(0xcc070a12),
                  Color(0x85070a12),
                  Color(0x59070a12),
                ]),
                _sheen(const [
                  Color(0x007fe9ff),
                  Color(0x387fe9ff),
                  Color(0x4ab58cff),
                  Color(0x4aff8fd4),
                  Color(0x33ffd27b),
                  Color(0x00ffd27b),
                ]),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
