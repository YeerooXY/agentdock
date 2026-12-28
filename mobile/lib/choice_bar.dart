import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'dock_style.dart';
import 'features/console/glow_tap.dart';
import 'settings_rows.dart';

typedef ChoiceCount = ({int count, Color color});

/// One of a few choices in a bar. They share its width, and go on in a second
/// line when the first one is full.
class ChoiceBar extends StatelessWidget {
  const ChoiceBar({
    super.key,
    required this.name,
    required this.options,
    required this.value,
    required this.onChanged,
    this.counts = const {},
    this.labels = const {},
  });

  /// What is chosen here, for a screen reader.
  final String name;
  final Map<String, String> options;
  final String value;
  final ValueChanged<String> onChanged;

  /// How much there is of each choice.
  final Map<String, ChoiceCount> counts;

  /// What a screen reader says for a short text.
  final Map<String, String> labels;

  static const _chosen = FontWeight.w600;
  double get _size => counts.isEmpty ? 14 : 12.5;

  double _width(BuildContext context, String label) {
    final painter = TextPainter(
      text: TextSpan(
        text: label,
        style: DefaultTextStyle.of(
          context,
        ).style.merge(TextStyle(fontSize: _size, fontWeight: _chosen)),
      ),
      textDirection: TextDirection.ltr,
      textScaler: MediaQuery.textScalerOf(context),
    )..layout();
    final width = painter.width;
    painter.dispose();
    return math.max(48, width + 10);
  }

  @override
  Widget build(BuildContext context) => Semantics(
    container: true,
    explicitChildNodes: true,
    label: name,
    child: Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: counts.isEmpty ? ink.withValues(alpha: .55) : settingsSurface,
        borderRadius: BorderRadius.circular(DockRadius.control),
      ),
      child: LayoutBuilder(
        builder: (context, box) {
          final widths = [
            for (final label in options.values) _width(context, label),
          ];
          final widest = widths.reduce(math.max);
          final free = box.maxWidth - widths.reduce((a, b) => a + b);
          // The same width for all, unless a long text needs more.
          final columns = widest * widths.length <= box.maxWidth
              ? widths.length
              : free < 0
              ? (box.maxWidth / widest).floor().clamp(1, 3)
              : 0;
          final more = (free / widths.length).floor();
          return Wrap(
            runSpacing: 4,
            children: [
              for (final (index, MapEntry(:key, value: label))
                  in options.entries.indexed)
                SizedBox(
                  width: columns == 0
                      ? widths[index] + more
                      : (box.maxWidth / columns).floorToDouble(),
                  child: _option(key, label),
                ),
            ],
          );
        },
      ),
    ),
  );

  Widget _option(String key, String label) {
    final on = key == value, count = counts[key];
    return GlowTap(
      key: ValueKey('$name $key'),
      radius: DockRadius.inset,
      ground: ColoredBox(color: on ? blue : Colors.transparent),
      onTap: () => onChanged(key),
      child: Semantics(
        inMutuallyExclusiveGroup: true,
        checked: on,
        child: Container(
          constraints: const BoxConstraints(minHeight: 44),
          padding: EdgeInsets.symmetric(vertical: count == null ? 0 : 7),
          alignment: Alignment.center,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (count != null)
                Text(
                  '${count.count}',
                  style: TextStyle(
                    fontSize: 19,
                    height: 1.15,
                    fontWeight: FontWeight.w700,
                    color: on
                        ? textOn(blue)
                        : count.count == 0
                        ? muted
                        : count.color,
                  ),
                ),
              Text(
                label,
                semanticsLabel: labels[key],
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: _size,
                  color: on ? textOn(blue) : muted,
                  fontWeight: on ? _chosen : null,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// A [ChoiceBar] with its title, inside a group of settings.
class SettingsChoice extends StatelessWidget {
  const SettingsChoice({
    super.key,
    required this.title,
    required this.options,
    required this.value,
    required this.onChanged,
  });
  final String title, value;
  final Map<String, String> options;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 12, 16, 14),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ExcludeSemantics(
          child: Text(title, style: const TextStyle(fontSize: 16)),
        ),
        const SizedBox(height: 10),
        ChoiceBar(
          name: title,
          options: options,
          value: value,
          onChanged: onChanged,
        ),
      ],
    ),
  );
}
