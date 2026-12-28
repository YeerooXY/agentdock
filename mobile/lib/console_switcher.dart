import 'dart:math';

import 'package:flutter/material.dart';

import 'console_state.dart';
import 'dock_client.dart';
import 'dock_style.dart';
import 'worker_mark.dart';
import 'worktree_badge.dart';

class ConsoleSwitcher extends StatefulWidget {
  static const allConsoles = '@all';
  final DockClient client;
  final String name;
  final bool showAgentMark;
  final bool showProjectName;
  final VoidCallback onOpened;
  final ValueChanged<String> onSelected;
  const ConsoleSwitcher({
    super.key,
    required this.client,
    required this.name,
    this.showAgentMark = true,
    this.showProjectName = true,
    required this.onOpened,
    required this.onSelected,
  });
  @override
  State<ConsoleSwitcher> createState() => _ConsoleSwitcherState();
}

class _ConsoleSwitcherState extends State<ConsoleSwitcher> {
  bool open = false;
  String pc = '';
  int generation = -1;

  Map? activeProject(Map<String, dynamic> session) {
    final id = session['projectId'];
    if (id == null) return null;
    return (widget.client.state['projects'] as List? ?? [])
        .whereType<Map>()
        .where((project) => project['id'] == id)
        .firstOrNull;
  }

  Widget projectLabel(Map<String, dynamic> session) {
    final project = activeProject(session);
    final color = projectColor(project?['color']);
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (color != null) ...[
          CircleAvatar(radius: 4, backgroundColor: color),
          const SizedBox(width: 6),
        ],
        Flexible(child: Text(
          project?['name'] as String? ?? 'Archived project',
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(fontSize: 12, height: 1.3, color: muted),
        )),
      ],
    );
  }

  @override
  Widget build(BuildContext context) => PopupMenuButton<String>(
    tooltip: 'Switch console',
    enabled: widget.client.connected,
    position: PopupMenuPosition.under,
    onOpened: () {
      pc = widget.client.activePC;
      generation = widget.client.generation;
      widget.onOpened();
      setState(() => open = true);
    },
    onCanceled: () => setState(() => open = false),
    onSelected: (value) {
      setState(() => open = false);
      if (widget.client.connected &&
          widget.client.activePC == pc &&
          widget.client.generation == generation) {
        widget.onSelected(value);
      }
    },
    constraints: BoxConstraints(
      minWidth: min(240, MediaQuery.sizeOf(context).width - 32),
      maxWidth: min(340, MediaQuery.sizeOf(context).width - 32),
      maxHeight: MediaQuery.sizeOf(context).height * .65,
    ),
    shape: dockShape(side: BorderSide(color: blue.withValues(alpha: .5))),
    popUpAnimationStyle: MediaQuery.disableAnimationsOf(context)
        ? AnimationStyle.noAnimation
        : const AnimationStyle(
            duration: Duration(milliseconds: 180),
            reverseDuration: Duration(milliseconds: 130),
            curve: Curves.easeOutCubic,
          ),
    itemBuilder: (_) => [
      if (MediaQuery.sizeOf(context).shortestSide < 600) ...[
        const PopupMenuItem(
          value: ConsoleSwitcher.allConsoles,
          child: Row(
            children: [
              Icon(Icons.grid_view),
              SizedBox(width: 12),
              Flexible(child: Text('All consoles')),
            ],
          ),
        ),
        const PopupMenuDivider(),
      ],
      // The workers follow the chats.
      for (final session in [
        ...widget.client.sessions.where(
          (session) =>
              !isWorker(session) &&
              (session['projectId'] == null || activeProject(session) != null),
        ),
        ...widget.client.sessions.where(isWorker),
      ])
        PopupMenuItem(
          value: session['id'] as String,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Row(
              children: [
                Badge(
                  isLabelVisible: [
                    'ready',
                    'attention',
                  ].contains(session['state']),
                  child: SessionMark(session, size: 24),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        session['name'] as String,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                      ConsoleStateLine(
                        client: widget.client,
                        id: session['id'],
                        fontSize: 12,
                      ),
                      if (session['worktree'] != null) WorktreeBadge(session: session),
                      if (isWorker(session))
                        Text(
                          switch (workerLead(widget.client, session)) {
                            final lead? => 'Worker for ${lead['name']}',
                            _ => 'Worker',
                          },
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 12, color: muted),
                        )
                      else if (session['projectId'] != null)
                        projectLabel(session),
                    ],
                  ),
                ),
                if (session['id'] == widget.client.selected)
                  Icon(Icons.check, size: 20, color: pink),
              ],
            ),
          ),
        ),
      const PopupMenuDivider(),
      PopupMenuItem(
        value: '+',
        child: Row(
          children: [
            Icon(Icons.add, color: pink),
            SizedBox(width: 12),
            Flexible(child: Text('New console')),
          ],
        ),
      ),
    ],
    child: Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (widget.showAgentMark)
            if (widget.client.sessions
                    .where((s) => s['id'] == widget.client.selected)
                    .firstOrNull
                case final session?) ...[
              SessionMark(session, size: 20),
              SizedBox(width: isWorker(session) ? 9 : 5),
            ],
          Flexible(
            child: LayoutBuilder(
              builder: (context, constraints) {
                final session = widget.client.sessions
                    .where((s) => s['id'] == widget.client.selected)
                    .firstOrNull;
                final scaler = MediaQuery.textScalerOf(context);
                final showProject = widget.showProjectName && session != null && session['projectId'] != null && (!isWorker(session) || activeProject(session) != null) &&
                    constraints.maxWidth >= 100 &&
                    constraints.maxHeight >=
                        scaler.scale(18) * 1.3 + scaler.scale(12) * 1.3;
                return Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(mainAxisSize: MainAxisSize.min, children: [
                      Flexible(child: Text(
                      widget.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 18,
                        height: 1.3,
                        color: pink,
                        fontWeight: FontWeight.w600,
                      ),
                    )),
                      if (widget.showProjectName && session?['worktree'] != null) ...[
                        const SizedBox(width: 6),
                        Flexible(child: WorktreeBadge(session: session!)),
                      ],
                    ]),
                    if (showProject) projectLabel(session),
                  ],
                );
              },
            ),
          ),
          const SizedBox(width: 4),
          AnimatedRotation(
            turns: open ? .5 : 0,
            duration: MediaQuery.disableAnimationsOf(context)
                ? Duration.zero
                : const Duration(milliseconds: 180),
            child: Icon(Icons.expand_more, size: 19, color: pink),
          ),
        ],
      ),
    ),
  );
}
