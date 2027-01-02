import 'dart:async';

import 'build_counts.dart';

import 'package:flutter/material.dart';

import 'agent_identity.dart';
import 'console_state.dart';
import 'dock_client.dart';
import 'dock_style.dart';
import 'features/console/project_choice.dart';
import 'features/console/project_look.dart';
import 'tasks_page.dart';
import 'features/projects/documentation.dart';
import 'features/projects/documentation_page.dart';
import 'features/schedules/schedule.dart';
import 'features/schedules/schedules_page.dart';

bool canReadProjects(DockClient client) =>
    (client.state['capabilities'] as List? ?? []).contains('projects.read');

class ProjectsPage extends StatefulWidget {
  final DockClient client;
  final VoidCallback onConsoleSelected;

  /// Opens the new-console page for a project.
  final ValueChanged<String>? onNewConsole;
  const ProjectsPage({
    super.key,
    required this.client,
    required this.onConsoleSelected,
    this.onNewConsole,
  });

  @override
  State<ProjectsPage> createState() => _ProjectsPageState();
}

class _ProjectsPageState extends State<ProjectsPage> {
  static const statuses = {
    'planning': 'Planning',
    'active': 'Active',
    'paused': 'Paused',
    'complete': 'Complete',
    'archived': 'Archived',
  };
  List<dynamic>? projects;
  Map<String, dynamic>? detail;
  String? selected;
  String error = '';
  bool loading = false;
  int serial = 0;
  late String pairedPC;
  late int connectionGeneration;
  late bool wasConnected;

  @override
  void initState() {
    super.initState();
    pairedPC = widget.client.activePC;
    connectionGeneration = widget.client.generation;
    wasConnected = widget.client.connected;
    widget.client.addListener(connectionChanged);
    load();
  }

  @override
  void dispose() {
    widget.client.removeListener(connectionChanged);
    super.dispose();
  }

  void connectionChanged() {
    final client = widget.client;
    final pcChanged = pairedPC != client.activePC;
    final generationChanged = connectionGeneration != client.generation;
    final disconnected = wasConnected && !client.connected;
    final reconnected =
        client.connected && (!wasConnected || generationChanged);
    pairedPC = client.activePC;
    connectionGeneration = client.generation;
    wasConnected = client.connected;
    if (pcChanged) {
      serial++;
      setState(() {
        selected = null;
        projects = null;
        detail = null;
        loading = false;
        error = 'Connection changed. Refresh projects.';
      });
      return;
    }
    if (generationChanged || disconnected) {
      serial++;
      setState(() => loading = false);
    }
    if (reconnected && canReadProjects(client)) load();
  }

  Future<void> load({bool opened = false}) async {
    final client = widget.client;
    final request = ++serial,
        pc = client.activePC,
        generation = client.generation;
    setState(() {
      loading = true;
      error = '';
    });
    try {
      if (!canReadProjects(client)) {
        throw StateError('Projects are unavailable on this host.');
      }
      final value = await client.request(
        selected == null ? 'projects.list' : 'projects.detail',
        selected == null ? {} : {'id': selected, if (opened) 'opened': true},
      );
      if (!acceptResponse(request, pc, generation)) return;
      setState(() {
        if (selected == null) {
          projects = value as List;
        } else {
          detail = Map<String, dynamic>.from(value as Map);
        }
        loading = false;
      });
    } catch (_) {
      if (!acceptResponse(request, pc, generation)) return;
      setState(() {
        loading = false;
        error = selected == null ? 'Could not load projects. Try again.' : 'Could not load project. It may have been archived or removed. Try again.';
      });
    }
  }

  bool acceptResponse(int request, String pc, int generation) {
    if (!mounted || request != serial) return false;
    if (pc != widget.client.activePC ||
        generation != widget.client.generation) {
      connectionChanged();
      return false;
    }
    return true;
  }

  void back() {
    serial++;
    setState(() {
      selected = null;
      detail = null;
      error = '';
      loading = false;
    });
    load();
  }

  Future<void> openConsole(String id) async {
    final client = widget.client;
    if (!client.connected ||
        !client.sessions.any((s) => s['id'] == id && s['alive'] == true)) {
      consoleError('This console is no longer open. Refresh the project.');
      return;
    }
    try {
      await client.select(id);
      if (mounted) widget.onConsoleSelected();
    } catch (_) {
      if (mounted) {
        consoleError(
          'Could not open console. Check the connection and try again.',
        );
      }
    }
  }

  void consoleError(String message) {
    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    BuildCounts.hit('projects');
    return _page(context);
  }

  Widget _page(BuildContext context) => PopScope(
    canPop: selected == null,
    onPopInvokedWithResult: (didPop, _) {
      if (!didPop && selected != null) back();
    },
    child: RefreshIndicator(
      onRefresh: load,
      child: ListView(
        key: ValueKey(selected),
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(16),
        children: [
          if (selected != null)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: back,
                icon: const Icon(Icons.arrow_back),
                label: const Text('Projects'),
              ),
            ),
          if (loading) const LinearProgressIndicator(),
          if (error.isNotEmpty) ...[
            Text(error),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(onPressed: load, child: const Text('Retry')),
            ),
          ],
          if (selected == null) ...[
            if (widget.client.supports('schedules')) schedulesTile(),
            if (projects != null && projects!.isEmpty)
              const Text(
                'No projects yet. Create one in Paddock on your PC.',
                style: TextStyle(color: muted),
              ),
            for (final project in projects ?? []) projectCard(project as Map),
          ] else if (detail != null)
            ...projectDetail(detail!),
        ],
      ),
    ),
  );

  Widget heading(String text) => Padding(
    padding: const EdgeInsets.only(top: 20, bottom: 8),
    child: Text(text, style: Theme.of(context).textTheme.titleMedium),
  );

  Widget projectTitle(Map project) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 6, right: 10),
          child: CircleAvatar(
            radius: 6,
            backgroundColor: projectColor(project['color']) ?? blue,
          ),
        ),
        Expanded(
          child: Text(
            '${project['name']}',
            style: Theme.of(context).textTheme.titleLarge,
          ),
        ),
      ],
    );
  }

  Widget projectCard(Map project) => Card(
    margin: const EdgeInsets.only(bottom: 12),
    clipBehavior: Clip.antiAlias,
    child: InkWell(
      onTap: () {
        setState(() {
          selected = project['id'] as String;
          detail = null;
        });
        load(opened: true);
      },
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            projectTitle(project),
            const SizedBox(height: 8),
            Text(statuses[project['status']] ?? '${project['status']}'),
          ],
        ),
      ),
    ),
  );

  List<Widget> projectDetail(Map project) {
    final client = widget.client;
    final tasks = visibleTasks(client.state['tasks'])
        .where((task) => task.projectId == project['id'])
        .where((task) => taskRunning(task) || taskNeedsAttention(task))
        .toList();
    return [
      Row(
        children: [
          Expanded(child: projectTitle(project)),
          if (client.supports('projects.look'))
            IconButton(
              tooltip: 'Change the pictures of ${project['name']}',
              onPressed: client.connected
                  ? () => showProjectLook(
                      context,
                      client,
                      ProjectChoice(Map<String, dynamic>.from(project)),
                      onChanged: load,
                    )
                  : null,
              icon: const Icon(Icons.image_outlined),
            ),
        ],
      ),
      Text(statuses[project['status']] ?? '${project['status']}'),
      if (canReadDocumentation(client)) ...[
        const SizedBox(height: 14),
        documentationTile(project['id'] as String),
      ],
      if (tasks.isNotEmpty) ...[
        heading('Tasks'),
        for (final task in tasks)
          tile(
            leading: Icon(Icons.assignment_outlined, color: blue),
            title: task.title.isEmpty ? 'Untitled task' : task.title,
            state: Text(
              taskStateLabel(task.state),
              style: TextStyle(color: taskStateColor(task)),
            ),
            onTap: () => Navigator.push(
              context,
              MaterialPageRoute(builder: (_) => TasksPage(client: client)),
            ),
          ),
      ],
      heading('Consoles'),
      if ((project['consoles'] as List? ?? []).isEmpty)
        const Text('No console is open.', style: TextStyle(color: muted)),
      for (final console in project['consoles'] as List? ?? [])
        consoleTile(console as Map),
      if (widget.onNewConsole != null)
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Align(
            alignment: Alignment.centerLeft,
            child: OutlinedButton.icon(
              onPressed: client.connected
                  ? () => widget.onNewConsole!(project['id'] as String)
                  : null,
              icon: const Icon(Icons.add),
              label: const Text('New console'),
            ),
          ),
        ),
    ];
  }

  Widget schedulesTile() => ListenableBuilder(
    listenable: widget.client,
    builder: (context, _) {
      final counts = scheduleCounts(widget.client), words = scheduleCountWords(counts);
      return tile(
        leading: Icon(Icons.schedule, color: blue),
        title: 'Schedules',
        state: words.isEmpty ? null : Text(words, style: TextStyle(color: counts.attention > 0 ? const Color(0xffffcd75) : blue)),
        onTap: () => Navigator.push(
          context,
          MaterialPageRoute<void>(builder: (_) => SchedulesPage(client: widget.client)),
        ),
      );
    },
  );

  Widget documentationTile(String id) => ListenableBuilder(
    listenable: widget.client,
    builder: (context, _) {
      final live = liveProject(widget.client, id);
      return tile(
        leading: Icon(Icons.menu_book_outlined, color: blue),
        title: 'Documentation',
        state: live?['knowledgeMode'] == 'off'
            ? const Text('Off', style: TextStyle(color: muted))
            : live?['documentWriting'] == true
            ? Text('Being written', style: TextStyle(color: blue))
            : null,
        onTap: () => Navigator.push(
          context,
          MaterialPageRoute<void>(
            builder: (_) => DocumentationPage(client: widget.client, id: id),
          ),
        ),
      );
    },
  );

  Widget consoleTile(Map console) => ListenableBuilder(
    listenable: widget.client,
    builder: (context, _) {
      final session = widget.client.sessions
          .where((s) => s['id'] == console['id'])
          .firstOrNull;
      return tile(
        leading: session == null
            ? Icon(Icons.terminal, color: blue)
            : AgentMark(session['provider'] as String, size: 24),
        title: '${console['name']}',
        state: session == null
            ? null
            : ConsoleStateLine(client: widget.client, id: session['id']),
        onTap: () => openConsole(console['id'] as String),
      );
    },
  );

  Widget tile({
    required Widget leading,
    required String title,
    required VoidCallback onTap,
    Widget? state,
  }) => Card(
    margin: const EdgeInsets.only(bottom: 8),
    clipBehavior: Clip.antiAlias,
    child: ListTile(
      leading: leading,
      title: Text(title),
      subtitle: state,
      onTap: onTap,
    ),
  );
}
