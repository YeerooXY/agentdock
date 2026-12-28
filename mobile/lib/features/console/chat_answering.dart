import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../agent_identity.dart';
import '../../dock_style.dart';

/// The agent's logo and three moving dots, for as long as it works.
class ChatAnswering extends StatelessWidget {
  const ChatAnswering({super.key, required this.provider});
  final String provider;

  @override
  Widget build(BuildContext context) => Semantics(
    container: true,
    label: '${AgentIdentity.of(provider).name} is answering',
    excludeSemantics: true,
    child: Row(
      children: [
        AgentMark(provider, size: 26),
        const SizedBox(width: 10),
        Container(
          height: 38,
          padding: const EdgeInsets.symmetric(horizontal: 14),
          decoration: BoxDecoration(
            color: const Color(0x1fffffff),
            borderRadius: BorderRadius.circular(DockRadius.control),
          ),
          child: const AnsweringDots(size: 8),
        ),
      ],
    ),
  );
}

/// Three dots that rise one after the other. They stand still with reduced
/// motion.
class AnsweringDots extends StatefulWidget {
  const AnsweringDots({super.key, required this.size});
  final double size;

  @override
  State<AnsweringDots> createState() => _AnsweringDotsState();
}

class _AnsweringDotsState extends State<AnsweringDots>
    with SingleTickerProviderStateMixin {
  static const _round = 1300;

  /// It begins where the clock is, so the dots go on evenly when a new message
  /// moves them and they are built again.
  late final _wave = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: _round),
    value: DateTime.now().millisecondsSinceEpoch % _round / _round,
  );

  @override
  void dispose() {
    _wave.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    followTheme(context);
    final moves = !MediaQuery.disableAnimationsOf(context);
    if (moves && !_wave.isAnimating) _wave.repeat();
    if (!moves && _wave.isAnimating) _wave.stop();
    return AnimatedBuilder(
      animation: _wave,
      builder: (_, _) => Row(
        mainAxisSize: MainAxisSize.min,
        spacing: widget.size * .6,
        children: [
          for (var i = 0; i < 3; i++) _dot(moves ? _lift(i) : .5, moves),
        ],
      ),
    );
  }

  /// From 0 to 1 and back, one dot after the other, then a short rest.
  double _lift(int index) {
    final at = (_wave.value - index * .16) % 1;
    return at < .5 ? math.sin(at * 2 * math.pi) : 0;
  }

  Widget _dot(double lift, bool moves) => Transform.translate(
    offset: Offset(0, moves ? -widget.size / 2 * lift : 0),
    child: Container(
      width: widget.size,
      height: widget.size,
      decoration: BoxDecoration(
        color: Color.lerp(muted, blue, lift)!
            .withValues(alpha: .55 + .45 * lift),
        shape: BoxShape.circle,
      ),
    ),
  );
}
