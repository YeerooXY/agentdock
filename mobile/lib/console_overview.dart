import 'package:flutter/material.dart';
import 'package:xterm/xterm.dart';

import 'action_row.dart';
import 'choice_bar.dart';
import 'console_state.dart';
import 'dock_client.dart';
import 'dock_style.dart';
import 'features/console/still_running.dart';
import 'settings_rows.dart';
import 'worker_mark.dart';
import 'worktree_badge.dart';

/// Read parsed cells from the tail, without serializing the whole scrollback.
String consoleLastLine(Terminal terminal) {
  final lines = terminal.buffer.lines;
  for (var i = lines.length - 1; i >= 0; i--) {
    final text = lines[i].getText().trim();
    if (text.isNotEmpty) return text;
  }
  return '';
}

enum ConsoleFilter {
  all('All', Colors.white),
  needsYou('Needs you', Color(0xffffcd75)),
  working('Working', null),
  ready('Ready', Color(0xff74c69a));

  final String label;

  /// Null is the first color of the theme.
  final Color? color;
  const ConsoleFilter(this.label, this.color);

  bool matches(Map<String, dynamic> session) => switch (this) {
    all => true,
    needsYou => ['attention', 'error'].contains(consoleOverviewState(session)),
    working =>
      ['working', 'active'].contains(consoleOverviewState(session)) ||
          onlyStillRunning(session),
    ready =>
      consoleOverviewState(session) == 'ready' && !onlyStillRunning(session),
  };
}

class ConsoleOverview extends StatefulWidget {
  final DockClient client;
  final ValueChanged<String> onSelected;
  final VoidCallback onNewConsole;
  final bool active;
  const ConsoleOverview({
    super.key,
    required this.client,
    required this.onSelected,
    required this.onNewConsole,
    this.active = true,
  });

  @override
  State<ConsoleOverview> createState() => _ConsoleOverviewState();
}

class _ConsoleOverviewState extends State<ConsoleOverview> {
  ConsoleFilter? _filter;
  final _scroll = ScrollController();

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  /// Every console with the workers its agent started. Workers of a console
  /// that is not in this list follow at the end.
  (List<List<Map<String, dynamic>>>, List<Map<String, dynamic>>) _groups(
    Iterable<Map<String, dynamic>> visible,
  ) {
    final groups = <String, List<Map<String, dynamic>>>{
      for (final session in visible)
        if (!isWorker(session)) session['id'] as String: [session],
    };
    final others = <Map<String, dynamic>>[];
    for (final worker in visible.where(isWorker)) {
      (groups[workerLead(widget.client, worker)?['id']] ?? others).add(worker);
    }
    return (groups.values.toList(), others);
  }

  @override
  Widget build(BuildContext context) => !widget.active
      ? const SizedBox.shrink()
      : AnimatedBuilder(
          animation: widget.client,
          builder: (context, _) => _list(context),
        );

  Widget _list(BuildContext context) {
    final client = widget.client;
    final sessions = client.sessions;
    final filter = _filter ??= (sessions.any(ConsoleFilter.needsYou.matches)
        ? ConsoleFilter.needsYou
        : ConsoleFilter.all);
    final (groups, workers) = _groups(sessions.where(filter.matches));
    // A tablet's console pane has its own button while nothing is open.
    final tablet = MediaQuery.sizeOf(context).shortestSide >= 600;
    return Stack(
      children: [
        Positioned.fill(
          child: CustomScrollView(
            controller: _scroll,
            key: const PageStorageKey('all-consoles-scroll'),
            slivers: [
              if (sessions.isNotEmpty)
                SliverPadding(
                  padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
                  sliver: SliverToBoxAdapter(
                    child: ChoiceBar(
                      name: 'Show',
                      options: {
                        for (final value in ConsoleFilter.values)
                          value.name: value.label,
                      },
                      counts: {
                        for (final value in ConsoleFilter.values)
                          value.name: (
                            count: sessions.where(value.matches).length,
                            color: value.color ?? blue,
                          ),
                      },
                      value: filter.name,
                      onChanged: (name) => setState(
                        () => _filter = ConsoleFilter.values.byName(name),
                      ),
                    ),
                  ),
                ),
              if (groups.isEmpty && workers.isEmpty)
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(switch (filter) {
                          _ when sessions.isEmpty =>
                            'No console is open on this PC.',
                          ConsoleFilter.needsYou => 'No console needs you.',
                          ConsoleFilter.working => 'No console is working.',
                          _ => 'No console is ready.',
                        }, style: const TextStyle(color: muted)),
                        const SizedBox(height: 12),
                        if (sessions.isEmpty && !tablet)
                          ActionRow(
                            children: [
                              FilledButton(
                                onPressed: client.connected
                                    ? widget.onNewConsole
                                    : null,
                                child: const Text('New console'),
                              ),
                            ],
                          ),
                        if (sessions.isNotEmpty)
                          ActionRow(
                            children: [
                              TextButton(
                                onPressed: () => setState(
                                  () => _filter = ConsoleFilter.all,
                                ),
                                child: const Text('Show all consoles'),
                              ),
                            ],
                          ),
                      ],
                    ),
                  ),
                ),
              SliverPadding(
                // Room for the button, so it never covers the last console.
                padding: const EdgeInsets.fromLTRB(12, 0, 12, 84),
                sliver: SliverList.builder(
                  itemCount: groups.length + (workers.isEmpty ? 0 : 1),
                  itemBuilder: (context, index) => index < groups.length
                      ? Padding(
                          padding: const EdgeInsets.only(top: 10),
                          child: _card(groups[index]),
                        )
                      : SettingsGroup(
                          title: 'Workers',
                          indent: 60,
                          children: [
                            for (final worker in workers) _row(worker),
                          ],
                        ),
                ),
              ),
            ],
          ),
        ),
        if (sessions.isNotEmpty)
          Positioned(
            right: 16,
            bottom: 16,
            child: FloatingActionButton(
              heroTag: null,
              tooltip: 'New console',
              onPressed: client.connected ? widget.onNewConsole : null,
              child: const Icon(Icons.add),
            ),
          ),
      ],
    );
  }

  /// A console, and below it the workers of its agent.
  Widget _card(List<Map<String, dynamic>> group) => Material(
    color: settingsSurface,
    borderRadius: BorderRadius.circular(DockRadius.panel),
    clipBehavior: Clip.antiAlias,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _row(group.first),
        for (final worker in group.skip(1)) ...[
          Divider(
            height: 1,
            indent: 60,
            color: Colors.white.withValues(alpha: .09),
          ),
          _row(worker, lead: group.first),
        ],
      ],
    ),
  );

  /// [lead] is the console right above this worker.
  Widget _row(Map<String, dynamic> session, {Map<String, dynamic>? lead}) {
    final client = widget.client, id = session['id'] as String;
    final worker = isWorker(session);
    final starter = worker && lead == null ? workerLead(client, session) : null;
    final details = [
      if (worker) starter == null ? 'Worker' : 'Worker for ${starter['name']}',
      session['modelName'] ?? session['model'],
      session['accountLabel'],
    ].whereType<String>().where((s) => s.isNotEmpty).join(', ');
    return Semantics(
      key: ValueKey('console-card-$id'),
      button: true,
      selected: id == client.selected,
      enabled: client.connected,
      hint: client.connected
          ? null
          : 'Connect to your PC to open this console.',
      child: InkWell(
        onTap: client.connected ? () => widget.onSelected(id) : null,
        child: Padding(
          padding: EdgeInsets.fromLTRB(worker ? 20 : 14, 12, 14, 12),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SessionMark(session, size: worker ? 24 : 30),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Wrap(
                      alignment: WrapAlignment.spaceBetween,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      spacing: 12,
                      runSpacing: 2,
                      children: [
                        Text(
                          session['name'] as String,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: worker ? 15 : 16,
                            fontWeight: worker ? null : FontWeight.w600,
                          ),
                        ),
                        Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Flexible(
                              child: ConsoleStateLine(
                                client: client,
                                id: id,
                                fontSize: 13,
                              ),
                            ),
                            if (id == client.selected) ...[
                              const SizedBox(width: 8),
                              Icon(
                                Icons.check,
                                size: 18,
                                color: accentText,
                                semanticLabel: 'Open',
                              ),
                            ],
                          ],
                        ),
                      ],
                    ),
                    if (session['worktree'] != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: WorktreeBadge(session: session),
                      ),
                    if (session['projectId'] != null &&
                        session['projectId'] != lead?['projectId'])
                      _project(session),
                    if (details.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          details,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(color: muted, fontSize: 12.5),
                        ),
                      ),
                    // Only output already cached on this phone. It may be older
                    // than a console that is not selected. The last line of an
                    // agent is only its status bar.
                    if (['shell', 'custom'].contains(session['provider']))
                      ListenableBuilder(
                        listenable: client.terminalSignal(id),
                        builder: (context, _) {
                          final screen = client.screens[id];
                          final lastLine = screen == null
                              ? ''
                              : consoleLastLine(screen.terminal);
                          return lastLine.isEmpty
                              ? const SizedBox.shrink()
                              : Text(
                                  lastLine,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    color: muted,
                                    fontSize: 12.5,
                                  ),
                                );
                        },
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _project(Map<String, dynamic> session) {
    final project = (widget.client.state['projects'] as List? ?? [])
        .whereType<Map>()
        .where((p) => p['id'] == session['projectId'])
        .firstOrNull;
    final color = projectColor(project?['color']);
    // A worker without a project names its folder.
    final folder = '${session['projectId']}'.split(RegExp(r'[\\/]')).last;
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Row(
        children: [
          if (color != null) ...[
            CircleAvatar(radius: 4, backgroundColor: color),
            const SizedBox(width: 6),
          ],
          Expanded(
            child: Text(
              project?['name'] as String? ??
                  (isWorker(session) ? folder : 'Archived project'),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: muted, fontSize: 12.5),
            ),
          ),
        ],
      ),
    );
  }
}
