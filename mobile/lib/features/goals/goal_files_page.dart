import 'dart:async';

import 'package:flutter/material.dart';

import '../../dock_client.dart';
import '../../dock_style.dart';
import '../console/glow_tap.dart';
import 'goal.dart';
import 'goal_choices.dart';
import 'goal_file_page.dart';
import 'goal_parts.dart';

/// How many files a run changed. A tap opens them.
class GoalFilesRow extends StatelessWidget {
  const GoalFilesRow({super.key, required this.client, required this.goal});
  final DockClient client;
  final Goal goal;

  @override
  Widget build(BuildContext context) {
    final changes = goal.changes, none = changes?.files == 0;
    return GlowTap(
      radius: DockRadius.panel,
      ground: const ColoredBox(color: goalCard),
      onTap: none
          ? null
          : () => unawaited(
              Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => GoalFilesPage(client: client, consoleKey: goal.consoleKey)),
              ),
            ),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 56),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(17, 8, 12, 8),
          child: Row(
            spacing: 15,
            children: [
              ExcludeSemantics(child: Icon(Icons.difference_outlined, size: 24, color: none ? muted : blue)),
              Expanded(
                child: GoalLines(
                  added: changes?.added ?? 0,
                  removed: changes?.removed ?? 0,
                  child: Text(
                    changes == null
                        ? 'Changed files'
                        : none
                        ? 'No changed files${goal.running ? ' yet' : ''}'
                        : changes.files == 1
                        ? '1 changed file'
                        : '${changes.files} changed files',
                    style: none ? const TextStyle(color: muted) : const TextStyle(fontWeight: FontWeight.w600),
                  ),
                ),
              ),
              if (!none) const ExcludeSemantics(child: Icon(Icons.chevron_right, color: muted)),
            ],
          ),
        ),
      ),
    );
  }
}

/// The files that a run changed since its start, or in one of its rounds.
class GoalFilesPage extends StatefulWidget {
  const GoalFilesPage({super.key, required this.client, required this.consoleKey});
  final DockClient client;
  final String consoleKey;

  @override
  State<GoalFilesPage> createState() => _GoalFilesPageState();
}

class _GoalFilesPageState extends State<GoalFilesPage> {
  late final Timer _clock = Timer.periodic(const Duration(seconds: 30), (_) {
    if (goal?.running == true && ModalRoute.of(context)?.isCurrent == true) unawaited(load());
  });
  Map? listed;

  /// They stay in their place while another one loads.
  List _rounds = const [];
  String error = '';

  /// 0 is the whole run.
  int round = 0, _asked = 0;
  Goal? get goal => Goal.ofConsole(widget.client, widget.consoleKey);

  @override
  void initState() {
    super.initState();
    _clock;
    unawaited(load());
  }

  @override
  void dispose() {
    _clock.cancel();
    super.dispose();
  }

  Future<void> load() async {
    final mine = ++_asked, id = goal?.id;
    try {
      final answer = await widget.client.request('goals.files', {'id': id, if (round > 0) 'round': round});
      if (!mounted || mine != _asked) return;
      setState(() {
        listed = answer as Map;
        _rounds = listed!['rounds'] as List? ?? const [];
        error = '';
      });
    } catch (problem) {
      if (mounted && mine == _asked) setState(() => error = '$problem'.replaceFirst('Bad state: ', ''));
    }
  }

  void choose(int value) {
    setState(() {
      round = value;
      listed = null;
    });
    unawaited(load());
  }

  String _words(int value) {
    final item = _rounds.whereType<Map>().where((item) => item['round'] == value).firstOrNull;
    if (item == null) return value == 0 ? 'Since the start' : 'Round $value';
    String time(Object? at) => TimeOfDay.fromDateTime(DateTime.fromMillisecondsSinceEpoch(at as int)).format(context);
    final point = goal?.points.where((point) => point.id == item['point']).firstOrNull?.text;
    return 'Round $value${point == null ? '' : ': $point'}, ${item['until'] == null ? 'since ${time(item['from'])}' : '${time(item['from'])} to ${time(item['until'])}'}';
  }

  @override
  Widget build(BuildContext context) {
    final files = (listed?['files'] as List? ?? []).cast<Map>(), more = listed?['more'] as int? ?? 0;
    return Scaffold(
      appBar: AppBar(title: const Text('Changed files'), centerTitle: true),
      body: SafeArea(
        top: false,
        child: RefreshIndicator(
          onRefresh: load,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(10, 4, 10, 20),
            children: [
              if (_rounds.length > 1)
                Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: GoalChoice<int>(
                    key: const ValueKey('goal-round'),
                    icon: Icons.history,
                    label: 'Changes',
                    value: round,
                    options: [0, for (final item in _rounds.whereType<Map>()) item['round'] as int],
                    words: _words,
                    onChosen: choose,
                  ),
                ),
              if (error.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 14),
                  child: Column(
                    spacing: 12,
                    children: [
                      Semantics(liveRegion: true, child: Text(error, textAlign: TextAlign.center)),
                      FilledButton(style: goalQuiet, onPressed: () => unawaited(load()), child: const Text('Try again')),
                    ],
                  ),
                )
              else if (listed == null)
                const Padding(padding: EdgeInsets.only(top: 60), child: Center(child: CircularProgressIndicator()))
              else if (files.isEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 40),
                  child: Text(round > 0 ? 'This round changed no files.' : 'No changed files yet.', textAlign: TextAlign.center, style: const TextStyle(color: muted)),
                ),
              for (final (index, file) in files.indexed)
                _FileRow(
                  key: ValueKey('goal-file-${file['file']}'),
                  file: file,
                  onTap: () => unawaited(
                    Navigator.of(context).push(
                      MaterialPageRoute<void>(builder: (_) => GoalFilePage(client: widget.client, goal: goal?.id ?? '', files: files, at: index, round: round)),
                    ),
                  ),
                ),
              if (more > 0) _note('$more more files are not in this list.'),
              if (listed?['shared'] == true) _note('Another console worked in this folder too, so its changes are in here as well.'),
            ],
          ),
        ),
      ),
    );
  }

  Widget _note(String text) => Padding(
    padding: const EdgeInsets.fromLTRB(10, 14, 10, 0),
    child: Text(text, style: const TextStyle(color: muted, fontSize: 13)),
  );
}

/// The name of a file before its folder, with what happened to it.
class _FileRow extends StatelessWidget {
  const _FileRow({super.key, required this.file, required this.onTap});
  final Map file;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final whole = '${file['file']}'.replaceFirst(RegExp(r'/$'), ''), cut = whole.lastIndexOf('/');
    final (icon, color, label) = switch (file['kind']) {
      'added' => (Icons.add_rounded, goalGreen, 'New'),
      'removed' => (Icons.remove_rounded, goalRed, 'Removed'),
      'renamed' => (Icons.arrow_forward_rounded, goalViolet, 'Renamed'),
      _ => (Icons.edit_outlined, blue, 'Changed'),
    };
    return InkWell(
      borderRadius: BorderRadius.circular(DockRadius.control),
      onTap: onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 56),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
          child: Row(
            spacing: 12,
            children: [
              Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(color: color.withValues(alpha: .16), borderRadius: BorderRadius.circular(DockRadius.inset)),
                child: Icon(icon, size: 20, color: color, semanticLabel: label),
              ),
              Expanded(
                child: GoalLines(
                  added: file['added'] as int? ?? 0,
                  removed: file['removed'] as int? ?? 0,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        whole.substring(cut + 1),
                        style: TextStyle(
                          fontWeight: FontWeight.w600,
                          height: 1.25,
                          decoration: file['kind'] == 'removed' ? TextDecoration.lineThrough : null,
                          decorationColor: goalRed,
                        ),
                      ),
                      if (cut > 0) Text(whole.substring(0, cut), style: const TextStyle(color: muted, fontSize: 13)),
                    ],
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
