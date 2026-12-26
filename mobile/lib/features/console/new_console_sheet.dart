import 'dart:async';

import 'package:flutter/material.dart';

import '../../account_usage.dart';
import '../../agent_identity.dart';
import '../../agent_profiles.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';

/// Choices for a new console: computer, project, agent, account and model.
class NewConsoleSheet extends StatefulWidget {
  final DockClient client;

  /// The project it opens in, when it starts from a project's page.
  final String? projectId;
  const NewConsoleSheet({super.key, required this.client, this.projectId});
  @override
  State<NewConsoleSheet> createState() => _NewConsoleSheetState();
}

class _NewConsoleSheetState extends State<NewConsoleSheet> {
  final name = TextEditingController();
  String? agent;
  String project = '', host = '', model = '', account = '', defaultAgent = '';
  int folderIndex = 0, modelRevision = 0;
  bool modelLoading = false,
      chooseModel = false,
      worktree = false,
      repositoryRoot = false;
  int rootRevision = 0;
  List<Map<String, dynamic>> projects = [], hosts = [], models = [];
  String error = '';
  String folder = '';
  List<Map<String, dynamic>> agents = [];
  bool loading = true;
  late final pc = widget.client.activePC;
  late final generation = widget.client.generation;
  bool get current =>
      widget.client.connected &&
      widget.client.foreground &&
      widget.client.activePC == pc &&
      widget.client.generation == generation;
  bool get supported => (widget.client.state['capabilities'] as List? ?? [])
      .contains('console.agents');

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    if (!supported) {
      setState(() => loading = false);
      return;
    }
    try {
      final result = await widget.client.request('console.agents');
      if (!mounted || !current) return;
      setState(() {
        agents = (result['agents'] as List).cast<Map<String, dynamic>>();
        projects = (result['projects'] as List? ?? [])
            .cast<Map<String, dynamic>>();
        hosts = (result['hosts'] as List? ?? []).cast<Map<String, dynamic>>();
        final preferred = result['defaultProvider'] as String? ?? '';
        defaultAgent = preferred;
        if (agents.any((a) => a['id'] == preferred && a['installed'] == true)) {
          agent = preferred;
        }
        folder = result['defaultFolder'] as String? ?? '';
        if (projects.any((p) => p['id'] == widget.projectId)) {
          project = widget.projectId!;
        }
        loading = false;
      });
      _checkLimits();
      await Future.wait([loadModels(), loadRoot()]);
    } catch (_) {
      if (mounted) {
        setState(() {
          loading = false;
          error = 'Could not load agents. Close this panel and try again.';
        });
      }
    }
  }

  Future<void> loadRoot() async {
    final revision = ++rootRevision;
    setState(() {
      repositoryRoot = false;
      worktree = false;
    });
    if (host.isNotEmpty ||
        !(widget.client.state['capabilities'] as List? ?? []).contains(
          'console.worktree',
        )) {
      return;
    }
    try {
      final result = await widget.client.request('console.worktree.root', {
        if (project.isNotEmpty) ...{
          'projectId': project,
          'folderIndex': folderIndex,
        },
      });
      if (mounted && current && revision == rootRevision) {
        setState(() => repositoryRoot = result['root'] == true);
      }
    } catch (_) {
      // An unavailable or unverified folder cannot enable the option.
    }
  }

  Future<void> loadModels() async {
    final revision = ++modelRevision;
    setState(() {
      models = [];
      model = '';
      modelLoading =
          selectedFeatures['mobileModelChoices'] == true && host.isEmpty;
    });
    if (!modelLoading) return;
    try {
      final result = await widget.client.request('console.models', {
        'provider': agent,
      });
      if (mounted && current && revision == modelRevision) {
        setState(
          () => models = (result['models'] as List? ?? [])
              .cast<Map<String, dynamic>>(),
        );
      }
    } catch (_) {
      // Older PCs and CLIs can still use the live picker after opening.
    } finally {
      if (mounted && revision == modelRevision) {
        setState(() => modelLoading = false);
      }
    }
  }

  List<Map<String, dynamic>> get availableAgents {
    if (host.isEmpty) {
      return agents.where((a) => a['installed'] == true).toList();
    }
    final saved = hosts.where((h) => h['id'] == host).firstOrNull;
    return [
      {'id': 'shell', 'name': 'Linux shell', 'installed': true},
      for (final a in agents)
        if ((saved?['agents'] as List? ?? []).contains(a['id']))
          {...a, 'installed': true},
    ];
  }

  /// Signed-in accounts for the agent that will start, the PC default first.
  /// Older PCs send none, and remote hosts use their own sign-in.
  List<Map<String, dynamic>> get accounts {
    if (host.isNotEmpty) return const [];
    final id = agent?.isNotEmpty == true ? agent : defaultAgent;
    final entry = agents.where((a) => a['id'] == id).firstOrNull;
    return (entry?['accounts'] as List? ?? []).cast<Map<String, dynamic>>();
  }

  ({double? left, String text}) _left(Map<String, dynamic> account) =>
      accountAllowance(
        widget.client.state['usage'],
        account['id'],
        DateTime.now(),
      );

  Text _leftText(({double? left, String text}) left) => Text(
    left.text,
    style: TextStyle(
      fontSize: 12,
      color: (left.left ?? 100) <= lowPercent ? pink : muted,
    ),
  );

  /// Every account with what it has left, or that line alone for a single one.
  List<Widget> _accounts() {
    if (accounts.length == 1) {
      final left = _left(accounts.single);
      return [
        if (![limitsUnknown, limitsUnreadable].contains(left.text))
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 6, 12, 0),
            child: _leftText(left),
          ),
      ];
    }
    return [
      const SizedBox(height: 12),
      const Padding(
        padding: EdgeInsets.symmetric(horizontal: 12),
        child: Text('Account', style: TextStyle(fontSize: 12, color: muted)),
      ),
      for (final (index, entry) in accounts.indexed)
        // The PC default needs no ID, so older launches match.
        if (index == 0 ? '' : entry['id'] as String case final id)
          ListTile(
            contentPadding: const EdgeInsets.symmetric(horizontal: 12),
            enabled: current,
            selected: account == id,
            title: Text(entry['label'] as String),
            subtitle: _leftText(_left(entry)),
            trailing: account == id ? const Icon(Icons.check) : null,
            onTap: () => setState(() => account = id),
          ),
    ];
  }

  /// Reads the limits again when an account to choose from has none yet.
  void _checkLimits() {
    if (accounts.any((entry) => _left(entry).left == null)) {
      widget.client.request('usage', {'refresh': true}).ignore();
    }
  }

  Map<String, dynamic> get selectedFeatures {
    final selected = availableAgents
        .where((entry) => entry['id'] == agent)
        .firstOrNull;
    return AgentProfiles.consoleFeaturesFor(selected ?? {'id': agent});
  }

  @override
  void dispose() {
    name.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: widget.client,
    builder: (context, _) => SafeArea(
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(
          20,
          8,
          20,
          20 + MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('New console', style: TextStyle(color: pink, fontSize: 22)),
            const SizedBox(height: 16),
            if (hosts.isNotEmpty) ...[
              DropdownButtonFormField<String>(
                initialValue: host,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Computer'),
                items: [
                  const DropdownMenuItem(value: '', child: Text('This PC')),
                  for (final h in hosts)
                    DropdownMenuItem(
                      value: h['id'] as String,
                      child: Text('${h['name']} (SSH)'),
                    ),
                ],
                onChanged: current
                    ? (value) {
                        setState(() {
                          host = value!;
                          agent = host.isEmpty ? null : 'shell';
                          account = '';
                          chooseModel = false;
                        });
                        loadModels();
                        loadRoot();
                      }
                    : null,
              ),
              const SizedBox(height: 12),
            ],
            if (projects.isNotEmpty) ...[
              DropdownButtonFormField<String>(
                initialValue: project,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Project'),
                items: [
                  const DropdownMenuItem(
                    value: '',
                    child: Text('No project (default folder)'),
                  ),
                  for (final p in projects)
                    DropdownMenuItem(
                      value: p['id'] as String,
                      child: Row(
                        children: [
                          CircleAvatar(
                            radius: 5,
                            backgroundColor: projectColor(p['color']) ?? blue,
                          ),
                          const SizedBox(width: 8),
                          Flexible(
                            child: Text(
                              p['name'] as String,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
                onChanged: current
                    ? (value) async {
                        setState(() {
                          project = value!;
                          folderIndex = 0;
                        });
                        unawaited(loadRoot());
                        if (project.isEmpty ||
                            !(widget.client.state['capabilities'] as List? ??
                                    [])
                                .contains('projects.read')) {
                          return;
                        }
                        final messenger = ScaffoldMessenger.of(context);
                        try {
                          await widget.client.request('projects.detail', {
                            'id': project,
                            'opened': true,
                          });
                        } catch (_) {
                          if (mounted && current && project == value) {
                            messenger.showSnackBar(
                              const SnackBar(
                                content: Text(
                                  'Could not save when the project was opened.',
                                ),
                              ),
                            );
                          }
                        }
                      }
                    : null,
              ),
              const SizedBox(height: 12),
              if (host.isEmpty && project.isNotEmpty) ...[
                DropdownButtonFormField<int>(
                  key: ValueKey(project),
                  initialValue: folderIndex,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'Project folder',
                  ),
                  items: [
                    for (final entry
                        in (projects.firstWhere(
                                  (p) => p['id'] == project,
                                )['folders']
                                as List)
                            .indexed)
                      DropdownMenuItem(
                        value: entry.$1,
                        child: Text(
                          '${entry.$2['label'] == '' ? entry.$2['path'] : entry.$2['label']}',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                  ],
                  onChanged: current
                      ? (value) {
                          setState(() => folderIndex = value!);
                          loadRoot();
                        }
                      : null,
                ),
                const SizedBox(height: 12),
              ],
            ],
            if (repositoryRoot && host.isEmpty)
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Isolated worktree'),
                subtitle: const Text(
                  'Works on a new branch in its own folder. Your current files stay untouched.',
                ),
                value: worktree,
                onChanged: current
                    ? (value) => setState(() => worktree = value)
                    : null,
              ),
            TextField(
              controller: name,
              maxLength: 64,
              decoration: const InputDecoration(
                labelText: 'Name (optional)',
                counterText: '',
              ),
            ),
            const SizedBox(height: 12),
            if (loading) const LinearProgressIndicator(),
            if (!supported)
              const Text(
                'Uses your PC default. Update Paddock on the PC to choose an agent here.',
                style: TextStyle(color: muted),
              ),
            if (supported && !loading)
              DropdownButtonFormField<String>(
                key: ValueKey('$host:$agent'),
                initialValue: agent ?? '',
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Agent'),
                items: [
                  if (host.isEmpty)
                    const DropdownMenuItem(
                      value: '',
                      child: Text('PC default'),
                    ),
                  for (final entry in availableAgents)
                    DropdownMenuItem(
                      value: entry['id'] as String,
                      enabled: entry['installed'] == true,
                      child: Text(
                        '${entry['name']}${entry['installed'] == true ? '' : ' (not installed)'}',
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: entry['installed'] == true
                              ? AgentIdentity.of(entry['id'] as String).color
                              : muted,
                        ),
                      ),
                    ),
                ],
                onChanged: current
                    ? (value) {
                        setState(() {
                          agent = value;
                          account = '';
                          chooseModel = false;
                        });
                        _checkLimits();
                        loadModels();
                      }
                    : null,
              ),
            if (supported && !loading && accounts.isNotEmpty) ..._accounts(),
            if (modelLoading) const LinearProgressIndicator(),
            if (models.isNotEmpty) ...[
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                key: ValueKey('models:$agent:$modelRevision'),
                initialValue: '',
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Model'),
                items: [
                  const DropdownMenuItem(
                    value: '',
                    child: Text('Agent default'),
                  ),
                  for (final m in models)
                    DropdownMenuItem(
                      value: m['id'] as String,
                      child: Text(
                        m['name'] as String,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                ],
                onChanged: current
                    ? (value) => setState(() => model = value!)
                    : null,
              ),
            ],
            if (selectedFeatures['liveModelMenu'] == true &&
                models.isEmpty &&
                !modelLoading)
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Choose model in the live menu'),
                value: chooseModel,
                onChanged: current
                    ? (value) => setState(() => chooseModel = value!)
                    : null,
              ),
            if (error.isNotEmpty || !current)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(
                  current ? error : 'Connection changed. Reopen New console.',
                  style: TextStyle(color: pink),
                ),
              ),
            const SizedBox(height: 16),
            if (folder.isNotEmpty && project.isEmpty && host.isEmpty)
              Padding(
                padding: const EdgeInsets.only(bottom: 16),
                child: Text(
                  'Folder: $folder',
                  style: const TextStyle(color: muted),
                ),
              ),
            FilledButton(
              onPressed: current && !loading && error.isEmpty
                  ? () => Navigator.pop(context, {
                      'name': name.text.trim(),
                      if (agent?.isNotEmpty == true) 'agent': agent,
                      if (project.isNotEmpty) ...{
                        'projectId': project,
                        'folderIndex': folderIndex,
                      },
                      if (host.isNotEmpty) 'hostId': host,
                      if (model.isNotEmpty) 'model': model,
                      if (account.isNotEmpty && accounts.length > 1)
                        'accountId': account,
                      'chooseModel': chooseModel,
                      if (worktree && repositoryRoot && host.isEmpty)
                        'worktree': true,
                    })
                  : null,
              child: const Text('Open'),
            ),
          ],
        ),
      ),
    ),
  );
}
