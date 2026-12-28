import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../account_usage.dart' show Allowance, limitParts;
import '../../agent_selection.dart';
import '../../dock_style.dart';
import 'effort_look.dart';
import 'glow_tap.dart';
import 'limit_card.dart';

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
const _text = TextStyle(
  fontSize: 15.5,
  height: 1.2,
  letterSpacing: 0,
  fontWeight: FontWeight.w500,
);
const _title = TextStyle(
  fontSize: 16,
  height: 1.2,
  letterSpacing: 0,
  fontWeight: FontWeight.w700,
);

/// "GPT-6.2-Sol" is Sol 6.2, "Gemini Helium (XHigh)" is Gemini Helium in Extra
/// high, and "Orchestrator (Neon)" one of the Orchestrators. A name without a
/// version is a family of its own.
({String family, String version}) modelParts(String name) {
  final variant = RegExp(r'^(.+?) \((\w+)\)$').firstMatch(name);
  if (variant != null && variant[2] != 'recommended') {
    final level = variant[2]!.toLowerCase();
    return (
      family: variant[1]!,
      version: effortLevels.contains(level) ? level : variant[2]!,
    );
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

/// The name a chosen model has in the title, the same as in the message box.
String modelTitle(Map<String, dynamic> model) {
  final id = model['id'] as String, used = model['resolvedModel'];
  if (id == 'default' && used is String) return modelLabel(used);
  final label = modelLabel(id);
  return label == id ? model['name'] as String? ?? id : label;
}

/// One model to choose.
class _Model {
  _Model(this.model, this.label, this.colors);
  final Map<String, dynamic> model;
  final String label;

  /// Light runs from the first over the second to the last one.
  final List<Color> colors;
  String get id => model['id'] as String;
  String get name => model['name'] as String? ?? id;
}

List<Color> _shine(Color color) => [
  color,
  Color.lerp(color, Colors.white, .6)!,
  color,
];
const _fuel = [Color(0xff5fa8ff), Color(0xffa9e6ff), Color(0xff7be0c3)];

class _Cell extends StatelessWidget {
  const _Cell(
    this.item, {
    required this.on,
    required this.onTap,
    this.ground = const Color(0x00000000),
    this.ink = const Color(0xffe4e8f4),
    this.start = false,
  });
  final _Model item;
  final bool on;
  final VoidCallback? onTap;
  final Color ground, ink;

  /// A name that fills a whole row begins at the left.
  final bool start;

  @override
  Widget build(BuildContext context) => GlowTap(
    key: ValueKey('model-${item.id}'),
    radius: DockRadius.inset,
    glow: on ? item.colors.first.withValues(alpha: .45) : null,
    ground: on
        ? DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: const Alignment(-1, -.8),
                end: const Alignment(1, .8),
                stops: const [0, .55, 1],
                colors: item.colors,
              ),
            ),
          )
        : ColoredBox(color: ground),
    onTap: onTap,
    child: Semantics(
      inMutuallyExclusiveGroup: true,
      checked: on,
      child: Container(
        constraints: const BoxConstraints(minHeight: 44, minWidth: 44),
        alignment: start ? Alignment.centerLeft : Alignment.center,
        padding: EdgeInsets.symmetric(horizontal: start ? 10 : 4, vertical: 6),
        child: Text(
          item.label,
          semanticsLabel: item.name,
          textAlign: start ? TextAlign.start : TextAlign.center,
          style: _text.copyWith(
            color: on ? const Color(0xff0a0f16) : ink,
            fontWeight: on ? FontWeight.w700 : null,
          ),
        ),
      ),
    ),
  );
}

/// One row for each family of models with its versions, the newest first.
/// Models that share a limit stand together in the card of that limit.
class ModelFamilies extends StatelessWidget {
  final List<Map<String, dynamic>> models;
  final String? value;
  final ValueChanged<String>? onChanged;

  /// What the models of a group have left, for an account with several limits.
  final Allowance Function(String group)? allowance;
  const ModelFamilies({
    super.key,
    required this.models,
    required this.value,
    required this.onChanged,
    this.allowance,
  });

  @override
  Widget build(BuildContext context) {
    final groups = models.map((model) => model['limitGroup']).toSet();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 10,
      children: [
        for (final group in groups)
          _group(
            group is String ? allowance?.call(group) : null,
            models.where((model) => model['limitGroup'] == group),
          ),
      ],
    );
  }

  Widget _group(Allowance? limit, Iterable<Map<String, dynamic>> models) =>
      limit?.left == null
      ? _list(models)
      : LimitCard(
          limit: limit!,
          child: _list(
            models,
            owner: limitParts(limit.limit).owner,
            ink: limit.left == 0 ? const Color(0xff949cb4) : null,
          ),
        );

  Widget _list(
    Iterable<Map<String, dynamic>> models, {
    String? owner,
    Color? ink,
  }) {
    final families = <String, List<(String, Map<String, dynamic>)>>{};
    final recommended = <Map<String, dynamic>>[];
    for (final model in models) {
      var name = model['name'] as String? ?? model['id'] as String;
      if (name == 'Default (recommended)') {
        recommended.add(model);
        continue;
      }
      // The card already says whose models these are.
      final words = name.split(' '), said = owner?.split(' ') ?? const [];
      while (words.length > 1 && said.contains(words.first)) {
        words.removeAt(0);
      }
      name = words.join(' ');
      final (:family, :version) = modelParts(name);
      (families[family] ??= []).add((version, model));
    }
    for (final versions in families.values) {
      if (versions.every((item) => effortLevels.contains(item.$1))) {
        versions.sort(
          (a, b) =>
              effortLevels.indexOf(a.$1).compareTo(effortLevels.indexOf(b.$1)),
        );
      }
    }
    final rails = <(String, Color, List<_Model>)>[], single = <_Model>[];
    for (final MapEntry(key: family, value: versions) in families.entries) {
      final color = _families[family.toLowerCase()] ?? blue;
      if (owner != null && versions.length == 1) {
        final (version, model) = versions.first;
        single.add(_Model(model, '$family $version'.trim(), _fuel));
      } else {
        rails.add((
          versions.first.$1.isEmpty ? '' : family,
          color,
          [
            for (final (version, model) in versions)
              _Model(
                model,
                version.isEmpty
                    ? family
                    : effortLevels.contains(version)
                    ? effortLabel(version)
                    : version,
                owner != null
                    ? _fuel
                    : _shine(
                        effortLevels.contains(version)
                            ? effortColor(version)
                            : color,
                      ),
              ),
          ],
        ));
      }
    }
    for (final model in recommended) {
      final used = model['resolvedModel'];
      const color = Color(0xffc3cbe0);
      rails.add((
        'Recommended',
        color,
        [
          _Model(
            model,
            used is String ? modelLabel(used) : 'Default',
            _shine(color),
          ),
        ],
      ));
    }
    return LayoutBuilder(
      builder: (context, room) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: owner == null ? 8 : 6,
        children: [
          ..._lines(context, single, room.maxWidth, ink),
          ..._rails(context, rails, room.maxWidth, ink),
        ],
      ),
    );
  }

  Widget _cell(_Model item, {Color? ground, Color? ink, bool start = false}) =>
      _Cell(
        item,
        on: item.id == value,
        onTap: onChanged == null ? null : () => onChanged!(item.id),
        ground: ground ?? const Color(0x00000000),
        ink: ink ?? const Color(0xffe4e8f4),
        start: start,
      );

  /// Single models beside each other, as many in each line as have room.
  List<Widget> _lines(
    BuildContext context,
    List<_Model> items,
    double width,
    Color? ink,
  ) {
    if (items.isEmpty) return const [];
    final wide = [
      for (final item in items)
        math.max(64.0, textWidth(context, item.label, _text) + 20),
    ];
    List<List<int>>? split(int most) {
      final lines = [<int>[]];
      var used = 0.0;
      for (var i = 0; i < items.length; i++) {
        final more = wide[i] + (lines.last.isEmpty ? 0 : 6);
        if (lines.last.isNotEmpty &&
            (used + more > width || lines.last.length == most)) {
          lines.add([]);
          used = 0;
        }
        used += wide[i] + (lines.last.isEmpty ? 0 : 6);
        lines.last.add(i);
      }
      return lines;
    }

    // Two and three look better than four and a lonely last one.
    var lines = split(items.length)!;
    final even = split((items.length / lines.length).ceil())!;
    if (even.length == lines.length) lines = even;
    return [
      for (final line in lines)
        IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 6,
            children: [
              for (final i in line)
                Expanded(
                  flex: wide[i].round(),
                  child: _cell(
                    items[i],
                    ground: const Color(0x12ffffff),
                    ink: ink,
                  ),
                ),
            ],
          ),
        ),
    ];
  }

  List<Widget> _rails(
    BuildContext context,
    List<(String, Color, List<_Model>)> rails,
    double width,
    Color? ink,
  ) {
    final names = [
      for (final (name, _, _) in rails) textWidth(context, name, _title),
    ];
    final room = width - 12 - 4;
    // Names share one column where every version keeps its size. A single one,
    // such as the recommended model, does not push the others away.
    final double shared =
        12 +
        [
          for (final (index, (_, _, items)) in rails.indexed)
            if (items.length > 1) names[index],
        ].fold<double>(0, math.max);
    return [
      for (final (index, (name, color, items)) in rails.indexed)
        () {
          final least = items.fold(
            44.0,
            (most, item) =>
                math.max(most, textWidth(context, item.label, _text) + 10),
          );
          // How many versions stand beside each other in this space.
          int fit(double space) => math.min(items.length, space ~/ least);
          final column = [math.max(shared, names[index] + 8), names[index] + 8]
              .firstWhere(
                (column) => fit(room - column) == items.length,
                orElse: () => names[index] + 12,
              );
          final beside =
              name.isNotEmpty &&
              (fit(room - column) == items.length || fit(room - column) > 2);
          final columns = math.max(1, fit(beside ? room - column : room + 8));
          final cells = Column(
            children: [
              for (var at = 0; at < items.length; at += columns)
                IntrinsicHeight(
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      for (var i = at; i < at + columns; i++)
                        Expanded(
                          child: i < items.length
                              ? _cell(items[i], ink: ink, start: name.isEmpty)
                              : const SizedBox(),
                        ),
                    ],
                  ),
                ),
            ],
          );
          final title = Text(name, style: _title.copyWith(color: ink ?? color));
          return DecoratedBox(
            decoration: BoxDecoration(
              color: const Color(0x0dffffff),
              borderRadius: BorderRadius.circular(DockRadius.control),
            ),
            child: Padding(
              padding: EdgeInsets.fromLTRB(beside ? 12 : 4, 4, 4, 4),
              child: beside
                  ? Row(
                      children: [
                        SizedBox(width: column, child: title),
                        Expanded(child: cells),
                      ],
                    )
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (name.isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.fromLTRB(10, 8, 10, 2),
                            child: title,
                          ),
                        cells,
                      ],
                    ),
            ),
          );
        }(),
    ];
  }
}
