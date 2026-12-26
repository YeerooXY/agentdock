import 'package:flutter/material.dart';
import 'package:xterm/xterm.dart';

import 'agent_identity.dart';
import 'dock_client.dart';
import 'dock_style.dart';
import 'worktree_badge.dart';

String consoleOverviewState(Map<String, dynamic> session) {
  if (session['alive'] == false) {
    return '${session['restoreError'] ?? ''}'.isNotEmpty ? 'error' : 'ended';
  }
  return session['state'] as String? ?? 'unknown';
}

/// The state in words and its colour.
(String, Color) consoleStateLabel(Map<String, dynamic>? session) =>
    switch (session == null ? 'closed' : consoleOverviewState(session)) {
      'working' || 'active' => ('Working', blue),
      'ready' => ('Ready', const Color(0xff74c69a)),
      'open' => ('Open', muted),
      'idle' => ('Idle', muted),
      'attention' => ('Needs you', const Color(0xffffcd75)),
      'error' => ('Error', const Color(0xffff8a94)),
      'ended' || 'closed' => ('Ended', muted),
      _ => ('Unknown', muted),
    };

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
  all('All'),
  needsYou('Needs you'),
  working('Working'),
  ready('Ready');

  final String label;
  const ConsoleFilter(this.label);

  bool matches(Map<String, dynamic> session) => switch (this) {
    all => true,
    needsYou => ['attention', 'error'].contains(consoleOverviewState(session)),
    working => ['working', 'active'].contains(consoleOverviewState(session)),
    ready => consoleOverviewState(session) == 'ready',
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

  @override
  Widget build(BuildContext context) => !widget.active
      ? const SizedBox.shrink()
      : AnimatedBuilder(
    animation: widget.client,
    builder: (context, _) {
      final client = widget.client;
      final sessions = client.sessions;
      final filter = _filter ??=
          (sessions.any(ConsoleFilter.needsYou.matches)
              ? ConsoleFilter.needsYou
              : ConsoleFilter.all);
      final visible = sessions.where(filter.matches).toList();
      // A tablet's console pane has its own button while nothing is open.
      final tablet = MediaQuery.sizeOf(context).shortestSide >= 600;
      final list = CustomScrollView(
        controller: _scroll,
        key: const PageStorageKey('all-consoles-scroll'),
        slivers: [
          SliverPadding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
            sliver: SliverToBoxAdapter(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (sessions.isNotEmpty)
                    Wrap(
                      spacing: 4,
                      runSpacing: 4,
                      children: [
                        for (final value in ConsoleFilter.values)
                          FilterChip(
                            key: ValueKey('console-filter-${value.name}'),
                            showCheckmark: false,
                            labelPadding: const EdgeInsets.symmetric(horizontal: 4),
                            label: Text('${value.label} ${sessions.where(value.matches).length}'),
                            selected: filter == value,
                            onSelected: (_) => setState(() => _filter = value),
                          ),
                      ],
                    ),
                ],
              ),
            ),
          ),
          if (visible.isEmpty)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(switch (filter) {
                      _ when sessions.isEmpty => 'No console is open on this PC.',
                      ConsoleFilter.needsYou => 'No console needs you.',
                      ConsoleFilter.working => 'No console is working.',
                      _ => 'No console is ready.',
                    }, style: const TextStyle(color: muted)),
                    const SizedBox(height: 12),
                    if (sessions.isEmpty && !tablet)
                      FilledButton(
                        onPressed: client.connected ? widget.onNewConsole : null,
                        child: const Text('New console'),
                      ),
                    if (sessions.isNotEmpty)
                      OutlinedButton(
                        onPressed: () => setState(() => _filter = ConsoleFilter.all),
                        child: const Text('Show all consoles'),
                      ),
                  ],
                ),
              ),
            ),
          SliverPadding(
            // Room for the button, so it never covers the last console.
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 84),
            sliver: SliverList.builder(
              itemCount: visible.length,
              itemBuilder: (context, index) {
                final session = visible[index];
                final id = session['id'] as String;
                final project = (client.state['projects'] as List? ?? [])
                    .whereType<Map>()
                    .where((p) => p['id'] == session['projectId'])
                    .firstOrNull;
                final color = projectColor(project?['color']);
                final (label, statusColor) = consoleStateLabel(session);
                final details = [
                  session['modelName'] ?? session['model'],
                  session['accountLabel'],
                ].whereType<String>().where((s) => s.isNotEmpty).join(', ');
                return Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: DockFrame(
                    ready: ConsoleFilter.ready.matches(session),
                    radius: 12,
                    child: Semantics(
                      key: ValueKey('console-card-$id'),
                      button: true,
                      selected: id == client.selected,
                      enabled: client.connected,
                      hint: client.connected ? null : 'Connect to your PC to open this console.',
                      child: InkWell(
                        onTap: client.connected ? () => widget.onSelected(id) : null,
                        child: Padding(
                          padding: const EdgeInsets.all(12),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              AgentMark(session['provider'] as String, size: 24),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(session['name'] as String,
                                        maxLines: 2, overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(fontWeight: FontWeight.w600)),
                                    if (session['worktree'] != null) WorktreeBadge(session: session),
                                    if (session['projectId'] != null)
                                      Padding(
                                        padding: const EdgeInsets.only(top: 4),
                                        child: Row(
                                          children: [
                                            if (color != null) ...[
                                              CircleAvatar(radius: 4,
                                                  backgroundColor: color),
                                              const SizedBox(width: 6),
                                            ],
                                            Expanded(child: Text('${project?['name'] ?? 'Archived project'}',
                                                maxLines: 2, overflow: TextOverflow.ellipsis,
                                                style: const TextStyle(color: muted, fontSize: 12))),
                                          ],
                                        ),
                                      ),
                                    const SizedBox(height: 4),
                                    Text(label, style: TextStyle(color: statusColor)),
                                    if (details.isNotEmpty)
                                      Text(details, maxLines: 2, overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(color: muted, fontSize: 12)),
                                    // Only output already cached on this phone. It may
                                    // be older than a console that is not selected.
                                    // The last line of an agent is only its status bar.
                                    if (['shell', 'custom'].contains(session['provider'])) ListenableBuilder(
                                      listenable: client.terminalSignal(id),
                                      builder: (context, _) {
                                        final screen = client.screens[id];
                                        final lastLine = screen == null
                                            ? ''
                                            : consoleLastLine(screen.terminal);
                                        return lastLine.isEmpty
                                            ? const SizedBox.shrink()
                                            : Text(lastLine, maxLines: 1, overflow: TextOverflow.ellipsis,
                                                style: const TextStyle(color: muted, fontSize: 12));
                                      },
                                    ),
                                  ],
                                ),
                              ),
                              if (id == client.selected)
                                Icon(Icons.check, size: 18, color: pink, semanticLabel: 'Open'),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                );
              },
            ),
          ),
        ],
      );
      return Stack(
        children: [
          Positioned.fill(child: list),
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
    },
  );
}
