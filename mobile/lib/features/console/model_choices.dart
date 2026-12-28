import 'package:flutter/material.dart';

import '../../account_usage.dart' show lowPercent;
import '../../agent_selection.dart';
import '../../dock_style.dart';
import 'glow_tap.dart';

/// From calm to hot, so that a higher effort is also seen without reading.
const _efforts = {
  'none': Color(0xff9fb0c3),
  'minimal': Color(0xff6fd6c9),
  'low': Color(0xff7bd3a3),
  'medium': Color(0xff74b7ff),
  'high': Color(0xffb9a8ff),
  'xhigh': Color(0xfff2bd77),
  'max': Color(0xffff9472),
  'ultra': Color(0xffff7eb0),
};
const _families = {
  'opus': Color(0xffb9a8ff),
  'sonnet': Color(0xff74b7ff),
  'fable': Color(0xfff2bd77),
  'haiku': Color(0xff7bd3a3),
  'astra': Color(0xffb9a8ff),
  'sol': Color(0xfff2bd77),
  'terra': Color(0xff7bd3a3),
  'luna': Color(0xff74b7ff),
};
const _dark = Color(0xff0a0f16);

/// "GPT-6.2-Sol" is Sol 6.2, and "Gemini Helium (XHigh)" is Gemini Helium in
/// Extra high. A name without a version is a family of its own.
({String family, String version}) modelParts(String name) {
  final level = RegExp(r'^(.+?) \((\w+)\)$').firstMatch(name);
  if (level != null && _efforts.containsKey(level[2]!.toLowerCase())) {
    return (family: level[1]!, version: level[2]!.toLowerCase());
  }
  final words = name.split(RegExp(r'[\s-]+'));
  final number = RegExp(r'^\d+(\.\d+)*$');
  if (words.length < 2 || words.where(number.hasMatch).length != 1) {
    return (family: name, version: '');
  }
  final rest = words.where((word) => !number.hasMatch(word)).toList();
  if (rest.length > 1 && rest.first == 'GPT') rest.removeAt(0);
  return (family: rest.join(' '), version: words.firstWhere(number.hasMatch));
}

class _Choice extends StatelessWidget {
  final String label;
  final Color color;
  final bool on;
  final VoidCallback? onTap;
  final Widget Function(Color ink)? mark;

  /// Read aloud in place of a label that is only a version.
  final String? name;

  /// A wide row starts with its text, a small one has it in the middle.
  final bool wide;

  /// Has no ground until it is chosen.
  final bool quiet;
  const _Choice({
    super.key,
    required this.label,
    required this.color,
    required this.on,
    required this.onTap,
    this.mark,
    this.name,
    this.wide = false,
    this.quiet = false,
  });

  @override
  Widget build(BuildContext context) {
    final ink = on
        ? _dark
        : quiet
        ? muted
        : Colors.white;
    return Opacity(
      opacity: onTap == null && !on ? .5 : 1,
      child: GlowTap(
        radius: DockRadius.control,
        glow: on ? color.withValues(alpha: .3) : null,
        ground: ColoredBox(
          color: on ? color : color.withValues(alpha: quiet ? 0 : .13),
        ),
        onTap: onTap,
        child: Semantics(
          inMutuallyExclusiveGroup: true,
          checked: on,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 48, minWidth: 52),
            child: Padding(
              padding: EdgeInsets.symmetric(
                horizontal: mark == null ? 12 : 2,
                vertical: 8,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                mainAxisAlignment: MainAxisAlignment.center,
                crossAxisAlignment: wide || mark != null
                    ? CrossAxisAlignment.stretch
                    : CrossAxisAlignment.center,
                children: [
                  if (mark != null) ...[
                    Center(child: mark!(on ? _dark : color)),
                    const SizedBox(height: 8),
                  ],
                  Text(
                    label,
                    semanticsLabel: name,
                    textAlign: wide ? TextAlign.start : TextAlign.center,
                    style: TextStyle(
                      color: ink,
                      fontSize: mark == null ? 16 : 12,
                      height: 1.15,
                      fontWeight: on ? FontWeight.w600 : FontWeight.w500,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Rising bars, filled up to this effort.
class _Bars extends StatelessWidget {
  final int count, filled;
  final Color color;
  const _Bars(this.count, this.filled, this.color);

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    crossAxisAlignment: CrossAxisAlignment.end,
    children: [
      for (var i = 0; i < count; i++)
        Container(
          width: 4,
          height: 6 + 14 * i / (count - 1).clamp(1, 9),
          margin: EdgeInsets.only(left: i == 0 ? 0 : 2),
          decoration: BoxDecoration(
            color: color.withValues(alpha: i < filled ? 1 : .25),
            borderRadius: BorderRadius.circular(2),
          ),
        ),
    ],
  );
}

/// The effort levels of a model side by side, and the agent's own default.
class EffortScale extends StatelessWidget {
  final List<String> values;
  final String? value;

  /// Stands in for the levels when the chosen model has none.
  final String none;
  final ValueChanged<String?>? onChanged;
  const EffortScale({
    super.key,
    required this.values,
    required this.value,
    required this.none,
    required this.onChanged,
  });

  Widget _level(int index) {
    final level = values[index];
    return _Choice(
      label: effortLabel(level),
      color: _efforts[level] ?? blue,
      on: value == level,
      onTap: onChanged == null ? null : () => onChanged!(level),
      // Bars compare levels, so a single level has none.
      mark: values.length > 1
          ? (ink) => _Bars(values.length, index + 1, ink)
          : null,
    );
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Row(
        children: [
          Expanded(
            child: Semantics(
              header: true,
              child: const Text('Effort', style: TextStyle(color: muted)),
            ),
          ),
          if (values.isNotEmpty)
            Flexible(
              flex: 3,
              child: _Choice(
                label: 'Agent default',
                quiet: true,
                color: const Color(0xffc3cbe0),
                on: value == null,
                onTap: onChanged == null ? null : () => onChanged!(null),
              ),
            ),
        ],
      ),
      const SizedBox(height: 8),
      if (values.isEmpty)
        Container(
          constraints: const BoxConstraints(minHeight: 60),
          alignment: Alignment.centerLeft,
          child: Text(none),
        )
      else
        LayoutBuilder(
          builder: (context, size) {
            final least = MediaQuery.textScalerOf(context).scale(48) + 4;
            final fits = ((size.maxWidth + 6) / (least + 6)).floor();
            final columns = fits >= values.length
                ? values.length
                : fits.clamp(2, (values.length / 2).ceil());
            return Column(
              children: [
                for (var at = 0; at < values.length; at += columns) ...[
                  if (at > 0) const SizedBox(height: 6),
                  IntrinsicHeight(
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      spacing: 6,
                      children: [
                        for (var i = at; i < at + columns; i++)
                          Expanded(
                            child: i < values.length
                                ? _level(i)
                                : const SizedBox(),
                          ),
                      ],
                    ),
                  ),
                ],
              ],
            );
          },
        ),
    ],
  );
}

/// One row for each family of models with its versions, the newest first.
class ModelFamilies extends StatelessWidget {
  final List<Map<String, dynamic>> models;
  final String? value;
  final ValueChanged<String>? onChanged;

  /// What the models of a group have left, for an account with several limits.
  final ({double? left, String text}) Function(String group)? allowance;
  const ModelFamilies({
    super.key,
    required this.models,
    required this.value,
    required this.onChanged,
    this.allowance,
  });

  @override
  Widget build(BuildContext context) {
    final families = <String, List<(String, Map<String, dynamic>)>>{};
    for (final model in models) {
      final parts = modelParts(model['name'] as String? ?? model['id']);
      (families[parts.family] ??= []).add((parts.version, model));
    }
    final levels = _efforts.keys.toList();
    for (final versions in families.values) {
      if (versions.every((item) => levels.contains(item.$1))) {
        versions.sort(
          (a, b) => levels.indexOf(a.$1).compareTo(levels.indexOf(b.$1)),
        );
      }
    }
    final beside = families.entries.every(
      (row) => row.value.first.$1.isEmpty || row.key.length <= 8,
    );
    final width = MediaQuery.textScalerOf(context).scale(72);
    Object? group(MapEntry<String, List<(String, Map<String, dynamic>)>> row) =>
        row.value.first.$2['limitGroup'];
    final groups = families.entries.map(group).toSet();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 10,
      children: [
        for (final (index, own) in groups.indexed) ...[
          if (own is String) ?_left(own, first: index == 0),
          for (final MapEntry(key: name, value: versions)
              in families.entries.where((row) => group(row) == own))
            if (versions.first.$1.isEmpty)
              for (final (_, model) in versions)
                _choice(name, model, blue, wide: true)
            else
              _family(name, versions, beside, width),
        ],
      ],
    );
  }

  Widget? _left(String group, {required bool first}) {
    final (:left, :text) = allowance?.call(group) ?? (left: null, text: '');
    return left == null
        ? null
        : Padding(
            padding: EdgeInsets.only(top: first ? 0 : 14),
            child: Text(
              text,
              style: TextStyle(color: left <= lowPercent ? pink : muted),
            ),
          );
  }

  Widget _family(
    String name,
    List<(String, Map<String, dynamic>)> versions,
    bool beside,
    double width,
  ) {
    final color = _families[name.toLowerCase()] ?? blue;
    final title = Text(
      name,
      style: TextStyle(color: color, fontSize: 16, fontWeight: FontWeight.w600),
    );
    final row = Wrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        for (final (version, model) in versions)
          _choice(
            _efforts.containsKey(version) ? effortLabel(version) : version,
            model,
            _efforts[version] ?? color,
          ),
      ],
    );
    return beside
        ? Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: width,
                constraints: const BoxConstraints(minHeight: 48),
                alignment: Alignment.centerLeft,
                child: title,
              ),
              const SizedBox(width: 8),
              Expanded(child: row),
            ],
          )
        : Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 8,
            children: [title, row],
          );
  }

  Widget _choice(
    String label,
    Map<String, dynamic> model,
    Color color, {
    bool wide = false,
  }) {
    final id = model['id'] as String;
    return _Choice(
      key: ValueKey('model-$id'),
      label: label,
      name: wide ? null : model['name'] as String? ?? id,
      color: color,
      on: id == value,
      onTap: onChanged == null ? null : () => onChanged!(id),
      wide: wide,
    );
  }
}
