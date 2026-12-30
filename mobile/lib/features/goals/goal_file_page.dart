import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';

import '../../dock_client.dart';
import '../../dock_style.dart';
import 'changed_lines.dart';
import 'goal_parts.dart';

/// The lines that a run changed, one file on each page. A swipe goes to the
/// next one.
class GoalFilePage extends StatefulWidget {
  const GoalFilePage({super.key, required this.client, required this.goal, required this.files, required this.at, required this.round});
  final DockClient client;
  final String goal;
  final List<Map> files;
  final int at, round;

  @override
  State<GoalFilePage> createState() => _GoalFilePageState();
}

class _GoalFilePageState extends State<GoalFilePage> {
  late final pages = PageController(initialPage: widget.at);
  late int at = widget.at;

  @override
  void dispose() {
    pages.dispose();
    super.dispose();
  }

  void go(int by) => MediaQuery.disableAnimationsOf(context)
      ? pages.jumpToPage(at + by)
      : unawaited(pages.animateToPage(at + by, duration: const Duration(milliseconds: 220), curve: Curves.easeOutCubic));

  @override
  Widget build(BuildContext context) {
    final last = widget.files.length - 1;
    return Scaffold(
      appBar: AppBar(
        title: Text('${at + 1} of ${last + 1}'),
        centerTitle: true,
        actions: [
          IconButton(tooltip: 'File before', onPressed: at > 0 ? () => go(-1) : null, icon: const Icon(Icons.chevron_left)),
          IconButton(tooltip: 'Next file', onPressed: at < last ? () => go(1) : null, icon: const Icon(Icons.chevron_right)),
        ],
      ),
      body: SafeArea(
        top: false,
        child: PageView.builder(
          controller: pages,
          itemCount: widget.files.length,
          onPageChanged: (page) => setState(() => at = page),
          itemBuilder: (_, index) => _ChangedFile(
            key: ValueKey(widget.files[index]['file']),
            client: widget.client,
            file: widget.files[index],
            ask: {'id': widget.goal, 'file': widget.files[index]['file'], if (widget.round > 0) 'round': widget.round},
          ),
        ),
      ),
    );
  }
}

class _ChangedFile extends StatefulWidget {
  const _ChangedFile({super.key, required this.client, required this.file, required this.ask});
  final DockClient client;
  final Map file;
  final Map<String, dynamic> ask;

  @override
  State<_ChangedFile> createState() => _ChangedFileState();
}

/// A page that was read once stays when the next one is looked at.
class _ChangedFileState extends State<_ChangedFile> with AutomaticKeepAliveClientMixin {
  Map? shown;
  List<ChangedLine> lines = const [];
  String error = '';

  @override
  bool get wantKeepAlive => shown != null;

  @override
  void initState() {
    super.initState();
    unawaited(load());
  }

  Future<void> load() async {
    if (error.isNotEmpty) setState(() => error = '');
    try {
      final answer = await widget.client.request('goals.file', widget.ask) as Map;
      if (!mounted) return;
      setState(() {
        shown = answer;
        lines = readChangedLines(answer['lines'] as List? ?? []);
      });
      updateKeepAlive();
    } catch (problem) {
      if (mounted) setState(() => error = '$problem'.replaceFirst('Bad state: ', ''));
    }
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final about = shown ?? widget.file, more = shown?['more'] as int? ?? 0;
    final highest = lines.fold(0, (most, line) => line.number > most ? line.number : most);
    final gutter = textWidth(context, '$highest', ChangedLineRow.style) + 8;
    final head = Padding(
      padding: const EdgeInsets.fromLTRB(16, 6, 16, 12),
      child: GoalLines(
        added: about['added'] as int? ?? 0,
        removed: about['removed'] as int? ?? 0,
        child: Text(
          about['was'] == null ? '${about['file']}' : '${about['was']} is now ${about['file']}',
          style: const TextStyle(fontWeight: FontWeight.w600, height: 1.3),
        ),
      ),
    );
    // Text that can be selected would take the swipe to the next file.
    return ListView.builder(
      padding: const EdgeInsets.only(bottom: 24),
      itemCount: lines.isEmpty ? 2 : lines.length + 1,
      itemBuilder: (_, index) {
        if (index == 0) return head;
        if (lines.isEmpty) return _instead(about);
        final row = lines[index - 1], end = more > 0 && index == lines.length;
        // The first part needs no line above it.
        if (index == 1 && row.sign == '@' && row.text.isEmpty) return const SizedBox.shrink();
        final line = ChangedLineRow(row, gutter: gutter);
        return end ? Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [line, _text('$more more lines are not shown.')]) : line;
      },
    );
  }

  Widget _text(String text) => Padding(
    padding: const EdgeInsets.all(16),
    child: Text(text, style: const TextStyle(color: muted)),
  );

  /// What stands there when no lines can be shown.
  Widget _instead(Map about) {
    if (error.isNotEmpty) {
      return Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          spacing: 12,
          children: [
            Semantics(liveRegion: true, child: Text(error, textAlign: TextAlign.center)),
            FilledButton(style: goalQuiet, onPressed: () => unawaited(load()), child: const Text('Try again')),
          ],
        ),
      );
    }
    if (shown == null) return const Padding(padding: EdgeInsets.only(top: 60), child: Center(child: CircularProgressIndicator()));
    if (about['picture'] == true) {
      final sides = [for (final (label, data) in [('Before', about['before']), ('Now', about['after'])]) if (data is String) (label, data)];
      return Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: Column(
          spacing: 16,
          children: [
            for (final (label, data) in sides)
              Column(
                spacing: 6,
                children: [
                  if (sides.length > 1) Text(label, style: const TextStyle(color: muted)),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(DockRadius.small),
                    child: Image.memory(base64Decode(data.split(',').last), semanticLabel: '$label: ${about['file']}', errorBuilder: (_, _, _) => const Text('Picture unavailable')),
                  ),
                ],
              ),
          ],
        ),
      );
    }
    return _text(switch (about['why']) {
      'private' => 'Its text can hold keys or passwords, so Paddock does not show it.',
      'large' => 'Paddock keeps no older version of a file like this, so there is nothing to compare.',
      'folder' => 'This folder was removed with everything in it.',
      'binary' => 'This file has no text.',
      _ => 'Its text is the same.',
    });
  }
}
