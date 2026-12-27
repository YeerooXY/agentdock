import 'dart:async';

import 'package:flutter/material.dart';

import '../../account_usage.dart';
import '../../agent_identity.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import 'account_card.dart';
import 'launch_options.dart';
import 'project_choice.dart';
import 'project_look.dart';

/// An agent with one of its accounts, on this PC or an SSH computer.
typedef _Launch = ({String agent, String account, String name});

/// Starts a console in two taps: the account, then the project. Returns the
/// payload of `console.create`, or null when the person goes back.
class NewConsolePage extends StatefulWidget {
  final DockClient client;

  /// The project it opens in, when it starts from a project's page.
  final String? projectId;
  const NewConsolePage({super.key, required this.client, this.projectId});
  @override
  State<NewConsolePage> createState() => _NewConsolePageState();
}

class _NewConsolePageState extends State<NewConsolePage> {
  DockClient get client => widget.client;
  late final options = LaunchOptions(client);
  final scroll = ScrollController();
  List<Map<String, dynamic>> agents = [], hosts = [];
  List<ProjectChoice> projects = [];
  ProjectChoice? preset;
  Map<String, dynamic>? host;
  _Launch? chosen;

  /// The account chosen last, so going back returns the focus to its card.
  _Launch? last;
  String defaultAgent = '', folder = '', error = '';
  String? opening;
  bool loading = true, closed = false;
  late final pc = client.activePC;
  late int generation = client.generation;
  bool get current =>
      client.connected &&
      client.foreground &&
      client.activePC == pc;
  bool get supported => client.supports('console.agents');

  /// Without a second step the account card opens the console itself.
  bool get single => preset != null || projects.isEmpty;

  @override
  void initState() {
    super.initState();
    client.addListener(_reconnected);
    unawaited(options.follow(null, remote: false));
    load();
  }

  @override
  void dispose() {
    client.removeListener(_reconnected);
    options.dispose();
    scroll.dispose();
    super.dispose();
  }

  /// The photo picker and other apps make the phone connect again. The page
  /// stays and reads the lists once more.
  void _reconnected() {
    if (!client.connected || client.activePC != pc || client.generation == generation) return;
    generation = client.generation;
    load();
  }

  Future<void> load() async {
    final asked = generation, shown = agents.isNotEmpty || projects.isNotEmpty;
    setState(() {
      loading = supported && !shown;
      error = '';
    });
    if (!supported) return;
    try {
      final result = await client.request('console.agents');
      if (!mounted || asked != generation) return;
      setState(() {
        agents = (result['agents'] as List)
            .cast<Map<String, dynamic>>()
            .where((agent) => agent['installed'] == true)
            .toList();
        projects = [
          for (final project in result['projects'] as List? ?? [])
            ProjectChoice(project as Map<String, dynamic>),
        ];
        hosts = (result['hosts'] as List? ?? []).cast<Map<String, dynamic>>();
        defaultAgent = result['defaultProvider'] as String? ?? '';
        folder = result['defaultFolder'] as String? ?? '';
        preset = projects.where((p) => p.id == widget.projectId).firstOrNull;
        loading = false;
      });
      _checkLimits();
    } catch (_) {
      if (mounted && asked == generation && !shown) {
        setState(() {
          loading = false;
          error = 'Could not load your accounts. Check the connection and try again.';
        });
      }
    }
  }

  Map? _usage(String account) => (client.state['usage'] as List? ?? [])
      .whereType<Map>()
      .where((entry) => entry['id'] == account)
      .firstOrNull;

  /// Reads the limits again when an account has none yet or only old ones.
  void _checkLimits() {
    final old = [
      for (final agent in agents)
        for (final account in agent['accounts'] as List? ?? [])
          _usage('${account['id']}'),
    ].any((usage) => usage?['check'] is! Map || usage!['check']['stale'] == true || cardWindows(usage).isEmpty);
    if (old) client.request('usage', {'refresh': true}).ignore();
  }

  void _step(VoidCallback change) {
    setState(change);
    if (scroll.hasClients) scroll.jumpTo(0);
  }

  bool get _first => chosen == null && host == null;

  void _back() {
    if (_first) return Navigator.pop(context);
    _step(() {
      if (chosen != null) {
        chosen = null;
        opening = null;
      } else {
        host = null;
      }
    });
    unawaited(options.follow(null, remote: host != null));
  }

  void _choose(_Launch launch) {
    last = launch;
    if (single) {
      unawaited(_open(launch, preset));
      return;
    }
    _step(() => chosen = launch);
    unawaited(
      options.follow(
        agents.where((agent) => agent['id'] == launch.agent).firstOrNull,
        remote: host != null,
      ),
    );
  }

  Future<void> _open(_Launch launch, ProjectChoice? project) async {
    if (closed || opening != null) return;
    var index = 0;
    if (host == null && project != null && project.folders.length > 1) {
      final picked = await pickFolder(context, project);
      if (picked == null || !mounted || !current) return;
      index = picked;
    }
    if (options.worktree && host == null) {
      setState(() => opening = project?.id ?? '');
      final root = await _isRepository(project, index);
      if (!mounted) return;
      setState(() => opening = null);
      if (!root) {
        return _tell(
          '${project?.name ?? 'This folder'} is not a Git repository. Turn off Isolated worktree in Options or choose another project.',
        );
      }
    }
    if (!current || closed) return;
    closed = true;
    Navigator.pop(context, {
      // Without a name of its own, Paddock names it after its work.
      'name': '',
      if (launch.agent.isNotEmpty) 'agent': launch.agent,
      if (project != null) ...{'projectId': project.id, 'folderIndex': index},
      if (host != null) 'hostId': host!['id'],
      if (options.model.isNotEmpty) 'model': options.model,
      if (launch.account.isNotEmpty) 'accountId': launch.account,
      'chooseModel': options.chooseModel,
      if (options.worktree && host == null) 'worktree': true,
    });
  }

  Future<bool> _isRepository(ProjectChoice? project, int index) async {
    try {
      final result = await client.request('console.worktree.root', {
        if (project != null) ...{'projectId': project.id, 'folderIndex': index},
      });
      return result['root'] == true;
    } catch (_) {
      return false;
    }
  }

  /// The list may have been read again while the photo was chosen.
  void _looked(ProjectChoice changed) {
    if (!mounted) return;
    setState(() {
      projects.where((p) => p.id == changed.id).firstOrNull
        ?..picture = changed.picture
        ..banner = changed.banner;
    });
  }

  Future<void> _star(ProjectChoice project) async {
    final next = !project.starred;
    setState(() => project.starred = next);
    try {
      await client.request('projects.star', {'id': project.id, 'starred': next});
    } catch (_) {
      if (!mounted || project.starred != next) return;
      setState(() => project.starred = !next);
      _tell('Could not save the favourite. Check the connection and try again.');
    }
  }

  void _tell(String message) => ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(content: Text(message), duration: const Duration(seconds: 8)),
    );

  Widget _card(_Launch launch, {Map? usage, String note = '', String? mark}) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: AccountCard(
      key: ValueKey('launch-${launch.agent}-${launch.account}'),
      provider: mark ?? launch.agent,
      name: launch.name,
      usage: usage,
      note: note,
      autofocus: last == launch,
      onTap: current ? () => _choose(launch) : null,
    ),
  );

  /// Every signed-in account, those of the PC's default agent first.
  List<Widget> _accounts() {
    final ordered = [
      ...agents.where((agent) => agent['id'] == defaultAgent),
      ...agents.where((agent) => agent['id'] != defaultAgent),
    ];
    return [
      if (agents.isEmpty ||
          defaultAgent.isNotEmpty &&
              !agents.any((agent) => agent['id'] == defaultAgent))
        _card(
          (agent: '', account: '', name: 'PC default'),
          mark: defaultAgent.isEmpty ? 'shell' : defaultAgent,
          note: supported
              ? ''
              : 'Update Paddock on the PC to choose an account here.',
        ),
      for (final agent in ordered)
        ...switch (agent['accounts'] as List? ?? []) {
          final List accounts when accounts.isNotEmpty => [
            for (final (index, account) in accounts.indexed)
              _card(
                (
                  agent: agent['id'] as String,
                  // The PC default needs no ID, so older launches match.
                  account: index == 0 ? '' : account['id'] as String,
                  name: account['label'] as String,
                ),
                usage: _usage('${account['id']}'),
                note: accountAllowance(
                  client.state['usage'],
                  account['id'],
                  DateTime.now(),
                ).text,
              ),
          ],
          _ => [
            _card((
              agent: agent['id'] as String,
              account: '',
              name: agent['name'] as String,
            ), usage: _usage('${agent['id']}:default')),
          ],
        },
      for (final entry in hosts)
        Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: AccountCard(
            key: ValueKey('host-${entry['id']}'),
            provider: 'shell',
            name: '${entry['name']}',
            note: 'Computer over SSH',
            onTap: current ? () => _step(() => host = entry) : null,
          ),
        ),
    ];
  }

  List<Widget> _hostAgents() => [
    _card((agent: 'shell', account: '', name: 'Linux shell')),
    for (final id in (host!['agents'] as List? ?? []).cast<String>())
      _card((agent: id, account: '', name: AgentIdentity.of(id).name)),
  ];

  void _showOptions() => showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => LaunchOptionsSheet(options: options),
  );

  Widget _header() => SizedBox(
    height: 56,
    child: Row(
      children: [
        IconButton(
          tooltip: 'Back',
          onPressed: _back,
          icon: const Icon(Icons.arrow_back),
        ),
        Expanded(
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              if (chosen != null && chosen!.agent.isNotEmpty) ...[
                AgentMark(chosen!.agent, size: 26),
                const SizedBox(width: 10),
              ],
              Flexible(
                child: Semantics(
                  header: true,
                  liveRegion: true,
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Text(
                      chosen != null
                          ? 'Choose a project'
                          : host != null
                          ? '${host!['name']}'
                          : 'New console',
                      maxLines: 1,
                      style: const TextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
        ListenableBuilder(
          listenable: options,
          builder: (context, _) =>
              !loading &&
                  error.isEmpty &&
                  options.offered &&
                  (chosen != null || single)
              ? IconButton(
                  tooltip: 'Options',
                  onPressed: _showOptions,
                  icon: Icon(Icons.tune, color: options.changed ? blue : null),
                )
              // Keeps the title in the middle.
              : const SizedBox(width: 48),
        ),
      ],
    ),
  );

  Widget _body() {
    if (loading) {
      return const Padding(
        padding: EdgeInsets.only(top: 80),
        child: Center(child: CircularProgressIndicator()),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (!current || error.isNotEmpty) ...[
          Text(
            current ? error : 'The connection changed. Go back and open New console again.',
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 12),
          if (current)
            Center(
              child: FilledButton(onPressed: load, child: const Text('Try again')),
            ),
          const SizedBox(height: 12),
        ],
        if (error.isEmpty)
          if (chosen != null)
            ProjectList(
              projects: projects,
              folder: folder,
              opening: opening,
              onChosen: current ? (project) => _open(chosen!, project) : null,
              onStar: client.supports('projects.star') ? _star : null,
              onLook: client.supports('projects.look')
                  ? (project) => showProjectLook(
                      context,
                      client,
                      project,
                      onChanged: () => _looked(project),
                    )
                  : null,
            )
          else if (host != null)
            ..._hostAgents()
          else
            ..._accounts(),
      ],
    );
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: _first,
    onPopInvokedWithResult: (popped, _) {
      if (!popped) _back();
    },
    child: Scaffold(
      body: ListenableBuilder(
        listenable: client,
        builder: (context, _) => Stack(
          fit: StackFit.expand,
          children: [
            if (client.appearance.textures && !DockAccent.theme.solid)
              ExcludeSemantics(
                child: ShaderMask(
                  shaderCallback: (rect) => const LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [Color(0x80ffffff), Color(0x33ffffff)],
                  ).createShader(rect),
                  child: Image.asset(
                    'assets/textures/${DockAccent.theme.id}.webp',
                    fit: BoxFit.cover,
                    errorBuilder: (_, _, _) => const SizedBox(),
                  ),
                ),
              ),
            SafeArea(
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 560),
                  child: Column(
                    children: [
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 4),
                        child: _header(),
                      ),
                      Expanded(
                        child: SingleChildScrollView(
                          controller: scroll,
                          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
                          child: _body(),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    ),
  );
}
