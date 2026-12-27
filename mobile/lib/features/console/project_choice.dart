import 'dart:typed_data';

import 'package:flutter/material.dart';

import '../../account_usage.dart';
import '../../dock_style.dart';
import 'glow_tap.dart';
import 'sliding_text.dart';

/// The last part of a Windows or Unix path.
String folderName(String path) =>
    path.split(RegExp(r'[\\/]')).where((part) => part.isNotEmpty).lastOrNull ??
    path;

/// A project as the PC lists it, with its picture decoded once.
class ProjectChoice {
  ProjectChoice(Map<String, dynamic> data)
    : id = data['id'] as String,
      name = '${data['name'] ?? ''}',
      color = projectColor(data['color']),
      openedAt = usageDate(data['openedAt']),
      starred = data['starred'] == true,
      picture = _picture(data['picture']),
      banner = _picture(data['banner']),
      folders = (data['folders'] as List? ?? []).whereType<Map>().toList();
  final String id, name;
  final Color? color;
  final DateTime? openedAt;
  final List<Map> folders;

  /// The square picture, and the image behind the row.
  Uint8List? picture, banner;
  bool starred;

  static Uint8List? _picture(Object? value) {
    if (value is! String || !value.startsWith('data:image/')) return null;
    try {
      return UriData.parse(value).contentAsBytes();
    } on FormatException {
      return null;
    }
  }

  String folderLabel(int index) {
    final folder = folders[index], label = '${folder['label'] ?? ''}';
    return label.isEmpty ? folderName('${folder['path']}') : label;
  }
}

String _day(BuildContext context, DateTime at) {
  final now = DateTime.now();
  final days = DateTime.utc(now.year, now.month, now.day)
      .difference(DateTime.utc(at.year, at.month, at.day))
      .inDays;
  final labels = MaterialLocalizations.of(context);
  return switch (days) {
    <= 0 => 'Today',
    1 => 'Yesterday',
    _ when at.year == now.year => labels.formatShortMonthDay(at),
    _ => labels.formatShortDate(at),
  };
}

/// Asks for one of the folders of a project that has several.
Future<int?> pickFolder(BuildContext context, ProjectChoice project) => showModalBottomSheet<int>(
  context: context,
  showDragHandle: true,
  isScrollControlled: true,
  useSafeArea: true,
  builder: (context) => SafeArea(
    child: ListView(
      shrinkWrap: true,
      padding: const EdgeInsets.fromLTRB(8, 0, 8, 16),
      children: [
        const Padding(
          padding: EdgeInsets.only(bottom: 8),
          child: Text(
            'Choose a folder',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600),
          ),
        ),
        for (final (index, folder) in project.folders.indexed)
          ListTile(
            leading: const Icon(Icons.folder_outlined),
            title: Text(project.folderLabel(index)),
            subtitle: Text('${folder['path']}', style: const TextStyle(color: muted)),
            onTap: () => Navigator.pop(context, index),
          ),
      ],
    ),
  ),
);

/// A project in a list: its picture, its name on one line and, behind both,
/// the row image the person chose.
class ProjectRow extends StatelessWidget {
  final ProjectChoice project;
  final String detail;
  final bool busy, autofocus;

  /// Null shows the row as a preview that cannot be pressed.
  final VoidCallback? onTap;
  final VoidCallback? onLongPress, onStar;
  const ProjectRow({
    super.key,
    required this.project,
    this.detail = '',
    this.busy = false,
    this.autofocus = false,
    this.onTap,
    this.onLongPress,
    this.onStar,
  });

  @override
  Widget build(BuildContext context) {
    final color = project.color ?? blue;
    final row = ChoiceTile(
      autofocus: autofocus,
      color: project.picture == null ? color : null,
      picture: project.picture != null
          ? Image.memory(
              project.picture!,
              fit: BoxFit.cover,
              width: 46,
              height: 46,
              gaplessPlayback: true,
              errorBuilder: (_, _, _) => _initial(muted),
            )
          : _initial(
              ThemeData.estimateBrightnessForColor(color) == Brightness.light
                  ? ink
                  : Colors.white,
            ),
      ground: project.banner == null ? null : _Banner(project.banner!),
      title: project.name,
      detail: detail,
      busy: busy,
      room: onStar == null ? 0 : 48,
      onTap: onTap,
      onLongPress: onLongPress,
    );
    return Padding(
      // Rows with an image are cards and need air between them.
      padding: EdgeInsets.symmetric(vertical: project.banner == null ? 0 : 4),
      child: onStar == null
          ? row
          : Stack(
              alignment: Alignment.centerRight,
              children: [
                row,
                IconButton(
                  tooltip: project.starred
                      ? 'Remove ${project.name} from favourites'
                      : 'Add ${project.name} to favourites',
                  onPressed: onStar,
                  icon: Icon(
                    project.starred
                        ? Icons.star_rounded
                        : Icons.star_outline_rounded,
                    size: 28,
                    color: project.starred ? blue : muted,
                  ),
                ),
              ],
            ),
    );
  }

  Widget _initial(Color color) => Text(
    project.name.isEmpty ? '?' : project.name.characters.first.toUpperCase(),
    textScaler: TextScaler.noScaling,
    style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600, color: color),
  );
}

/// The row image under a shade that keeps the name and the star readable.
class _Banner extends StatelessWidget {
  final Uint8List image;
  const _Banner(this.image);

  @override
  Widget build(BuildContext context) => Stack(
    fit: StackFit.expand,
    children: [
      Image.memory(
        image,
        fit: BoxFit.cover,
        gaplessPlayback: true,
        errorBuilder: (_, _, _) => const SizedBox(),
      ),
      const DecoratedBox(
        decoration: BoxDecoration(
          gradient: LinearGradient(
            colors: [Color(0xe6070a12), Color(0xcc070a12), Color(0x66070a12), Color(0xa6070a12)],
            stops: [0, .5, .8, 1],
          ),
        ),
      ),
    ],
  );
}

/// Favourites first, then the order of the PC: opened last comes first.
class ProjectList extends StatelessWidget {
  final List<ProjectChoice> projects;

  /// Where a console without a project opens.
  final String folder;

  /// The row that is opening, or the empty text for "No project".
  final String? opening;
  final ValueChanged<ProjectChoice?>? onChosen;

  /// Null when the PC cannot keep favourites.
  final ValueChanged<ProjectChoice>? onStar;

  /// Null when the PC cannot change pictures from the phone.
  final ValueChanged<ProjectChoice>? onLook;
  const ProjectList({
    super.key,
    required this.projects,
    required this.folder,
    required this.onChosen,
    this.opening,
    this.onStar,
    this.onLook,
  });

  @override
  Widget build(BuildContext context) {
    final starred = projects.where((p) => p.starred).toList();
    final rest = projects.where((p) => !p.starred).toList();
    final first = [...starred, ...rest].firstOrNull;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final project in starred) _row(context, project, project == first),
        if (starred.isNotEmpty && rest.isNotEmpty) const SizedBox(height: 14),
        for (final project in rest) _row(context, project, project == first),
        const SizedBox(height: 14),
        ChoiceTile(
          picture: const Icon(Icons.folder_outlined, color: muted),
          title: 'No project',
          detail: folderName(folder),
          busy: opening == '',
          onTap: onChosen == null ? null : () => onChosen!(null),
        ),
      ],
    );
  }

  Widget _row(BuildContext context, ProjectChoice project, bool first) {
    final twin = projects.any((p) => p != project && p.name == project.name);
    return ProjectRow(
      key: ValueKey(project.id),
      project: project,
      autofocus: first,
      detail: [
        if (twin && project.folders.isNotEmpty) project.folderLabel(0),
        if (project.openedAt != null) _day(context, project.openedAt!),
      ].join(', '),
      busy: opening == project.id,
      onTap: onChosen == null ? null : () => onChosen!(project),
      onLongPress: onLook == null ? null : () => onLook!(project),
      onStar: onStar == null ? null : () => onStar!(project),
    );
  }
}

/// A row with a small picture, a title on one line and a detail below it.
class ChoiceTile extends StatelessWidget {
  final Widget picture;
  final Widget? ground;
  final String title, detail;
  final bool busy, autofocus;
  final Color? color;

  /// Kept free at the end for a button on top of the row.
  final double room;
  final VoidCallback? onTap, onLongPress;
  const ChoiceTile({
    super.key,
    required this.picture,
    required this.title,
    required this.onTap,
    this.onLongPress,
    this.ground,
    this.detail = '',
    this.busy = false,
    this.autofocus = false,
    this.color,
    this.room = 0,
  });

  @override
  Widget build(BuildContext context) => GlowTap(
    autofocus: autofocus,
    radius: DockRadius.control,
    ground: ground,
    onTap: onTap,
    onLongPress: onLongPress,
    child: Padding(
      padding: EdgeInsets.fromLTRB(8, 8, 8 + room, 8),
      child: Row(
        children: [
          ExcludeSemantics(
            child: Container(
              width: 46,
              height: 46,
              alignment: Alignment.center,
              clipBehavior: Clip.antiAlias,
              decoration: BoxDecoration(
                color: color ?? const Color(0xff1b2130),
                borderRadius: BorderRadius.circular(DockRadius.inset),
              ),
              child: picture,
            ),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SlidingText(
                  title,
                  style: const TextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w500,
                  ),
                ),
                if (detail.isNotEmpty)
                  Text(
                    detail,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 14, color: muted),
                  ),
              ],
            ),
          ),
          if (busy)
            const SizedBox.square(
              dimension: 20,
              child: CircularProgressIndicator(strokeWidth: 2),
            ),
        ],
      ),
    ),
  );
}
