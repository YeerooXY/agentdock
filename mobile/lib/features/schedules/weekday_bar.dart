import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../dock_style.dart';
import '../../settings_rows.dart';
import '../console/glow_tap.dart';
import 'schedule.dart';

/// The days of the week to turn on and off. They stand in one line, or in two
/// where that is too narrow for a finger.
class WeekdayBar extends StatelessWidget {
  const WeekdayBar({super.key, required this.chosen, required this.onChanged});

  /// Counted as on the PC: 0 is Sunday.
  final Set<int> chosen;
  final ValueChanged<Set<int>> onChanged;

  static const _style = TextStyle(fontSize: 14, fontWeight: FontWeight.w600);

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(6, 10, 6, 10),
    child: LayoutBuilder(
      builder: (context, box) {
        final least = math.max(44.0, textWidth(context, 'Wed', _style) + 10);
        final columns = least * 7 <= box.maxWidth ? 7 : 4;
        return Semantics(
          container: true,
          explicitChildNodes: true,
          label: 'Days',
          child: Wrap(
            children: [
              for (final (index, name) in weekdays.indexed) SizedBox(width: (box.maxWidth / columns).floorToDouble(), child: _day((index + 1) % 7, name)),
            ],
          ),
        );
      },
    ),
  );

  Widget _day(int day, String name) {
    final on = chosen.contains(day);
    return Padding(
      padding: const EdgeInsets.all(2),
      child: GlowTap(
        key: ValueKey('day-$day'),
        radius: DockRadius.inset,
        ground: ColoredBox(color: on ? blue : ink.withValues(alpha: .55)),
        onTap: () => onChanged(on ? ({...chosen}..remove(day)) : {...chosen, day}),
        child: Semantics(
          checked: on,
          child: Container(
            constraints: const BoxConstraints(minHeight: 44),
            alignment: Alignment.center,
            child: Text(name.substring(0, 3), semanticsLabel: name, style: _style.copyWith(color: on ? textOn(blue) : muted)),
          ),
        ),
      ),
    );
  }
}
