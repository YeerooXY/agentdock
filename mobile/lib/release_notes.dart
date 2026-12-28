import 'package:flutter/material.dart';

import 'dock_style.dart';
import 'features/console/soft_size.dart';
import 'settings_rows.dart';

typedef NotePart = ({String title, List<String> points});

/// What one version brings, read from the text of its release.
class ReleaseNotes {
  const ReleaseNotes(this.version, this.parts);
  final String version;
  final List<NotePart> parts;
}

/// The parts of a release's text: each "## Heading" with the points below it.
List<NotePart> noteParts(String text) {
  final parts = <NotePart>[];
  for (final line in text.split(RegExp(r'\r?\n'))) {
    if (RegExp(r'^#{2,3} (.+)$').firstMatch(line) case final heading?) {
      parts.add((title: _plain(heading[1]!), points: []));
    } else if (RegExp(r'^\s*[-*] (.+)$').firstMatch(line) case final point?) {
      if (parts.isNotEmpty) parts.last.points.add(_plain(point[1]!));
    }
  }
  return parts.where((part) => part.points.isNotEmpty).toList();
}

String _plain(String text) => text
    .replaceAllMapped(RegExp(r'\[([^\]]+)\]\([^)]*\)'), (match) => match[1]!)
    .replaceAll(RegExp(r'\*\*|`'), '')
    .trim();

/// The news of each version, one row for each subject. A tap opens its points.
class WhatsNew extends StatelessWidget {
  const WhatsNew({super.key, required this.notes, required this.title});
  final List<ReleaseNotes> notes;
  final String Function(ReleaseNotes) title;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      for (final note in notes)
        SettingsGroup(
          title: title(note),
          indent: 66,
          children: [
            for (final (index, part) in note.parts.indexed)
              _Subject(
                key: ValueKey('${note.version} ${part.title}'),
                part: part,
                tint: const [0.0, 1.0, .35, .7][index % 4],
              ),
          ],
        ),
    ],
  );
}

class _Subject extends StatefulWidget {
  const _Subject({super.key, required this.part, required this.tint});
  final NotePart part;
  final double tint;

  @override
  State<_Subject> createState() => _SubjectState();
}

class _SubjectState extends State<_Subject> {
  bool _open = false;

  static const _icons = {
    'fix': Icons.build,
    'keep going': Icons.all_inclusive,
    'command': Icons.terminal,
    'console': Icons.terminal,
    'model': Icons.tune,
    'setting': Icons.settings,
    'picture': Icons.image,
    'preview': Icons.image,
    'project': Icons.folder,
    'account': Icons.group,
    'usage': Icons.data_usage,
    'phone': Icons.smartphone,
    'pc': Icons.desktop_windows,
  };

  IconData get _icon {
    final title = widget.part.title.toLowerCase();
    return _icons.entries
            .where((entry) => RegExp('\\b${entry.key}').hasMatch(title))
            .firstOrNull
            ?.value ??
        Icons.auto_awesome;
  }

  @override
  Widget build(BuildContext context) {
    final duration = Duration(
      milliseconds: MediaQuery.disableAnimationsOf(context) ? 0 : 220,
    );
    final points = !_open
        ? const SizedBox(width: double.infinity)
        : Padding(
            padding: const EdgeInsets.fromLTRB(66, 0, 16, 14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final (index, point) in widget.part.points.indexed)
                  Padding(
                    padding: EdgeInsets.only(top: index == 0 ? 0 : 10),
                    child: Text(
                      point,
                      style: const TextStyle(color: muted, height: 1.4),
                    ),
                  ),
              ],
            ),
          );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        MergeSemantics(
          child: Semantics(
            button: true,
            expanded: _open,
            child: InkWell(
              onTap: () => setState(() => _open = !_open),
              child: Container(
                constraints: const BoxConstraints(minHeight: 56),
                padding: const EdgeInsets.fromLTRB(14, 8, 12, 8),
                child: Row(
                  children: [
                    SettingsIcon(_icon, tint: widget.tint),
                    const SizedBox(width: 16),
                    Expanded(
                      child: Text(
                        widget.part.title,
                        style: const TextStyle(fontSize: 16),
                      ),
                    ),
                    const SizedBox(width: 6),
                    AnimatedRotation(
                      turns: _open ? .5 : 0,
                      duration: duration,
                      child: const Icon(Icons.expand_more, color: muted),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
        SoftSize(alignment: Alignment.topCenter, child: points),
      ],
    );
  }
}
