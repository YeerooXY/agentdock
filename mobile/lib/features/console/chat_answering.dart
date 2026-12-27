import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../agent_identity.dart';
import '../../dock_style.dart';

/// The agent's logo and three moving dots, for as long as it works.
class ChatAnswering extends StatefulWidget {
  const ChatAnswering({super.key, required this.provider});
  final String provider;

  @override
  State<ChatAnswering> createState() => _ChatAnsweringState();
}

class _ChatAnsweringState extends State<ChatAnswering>
    with SingleTickerProviderStateMixin {
  static const _round = 1300;

  /// It begins where the clock is, so the dots go on evenly when a new message
  /// moves this row and it is built again.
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
    final moves = !MediaQuery.disableAnimationsOf(context);
    if (moves && !_wave.isAnimating) _wave.repeat();
    if (!moves && _wave.isAnimating) _wave.stop();
    return Semantics(
      container: true,
      label: '${AgentIdentity.of(widget.provider).name} is answering',
      excludeSemantics: true,
      child: Row(
        children: [
          AgentMark(widget.provider, size: 26),
          const SizedBox(width: 10),
          Container(
            height: 38,
            padding: const EdgeInsets.symmetric(horizontal: 14),
            decoration: BoxDecoration(
              color: const Color(0x1fffffff),
              borderRadius: BorderRadius.circular(DockRadius.control),
            ),
            child: AnimatedBuilder(
              animation: _wave,
              builder: (_, _) => Row(
                mainAxisSize: MainAxisSize.min,
                spacing: 5,
                children: [
                  for (var i = 0; i < 3; i++) _dot(moves ? _lift(i) : .5, moves),
                ],
              ),
            ),
          ),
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
    offset: Offset(0, moves ? -4 * lift : 0),
    child: Container(
      width: 8,
      height: 8,
      decoration: BoxDecoration(
        color: Color.lerp(muted, blue, lift)!
            .withValues(alpha: .55 + .45 * lift),
        shape: BoxShape.circle,
      ),
    ),
  );
}
