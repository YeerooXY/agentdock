import 'package:flutter/material.dart';

import 'account_usage.dart';
import 'agent_identity.dart';
import 'agent_selection.dart';
import 'dock_client.dart';
import 'dock_style.dart';
import 'features/console/model_choices.dart';

class LiveAgentControls extends StatefulWidget {
  final DockClient client;
  final String action;
  const LiveAgentControls({
    super.key,
    required this.client,
    required this.action,
  });
  @override
  State<LiveAgentControls> createState() => _LiveAgentControlsState();
}

class _LiveAgentControlsState extends State<LiveAgentControls> {
  DockClient get c => widget.client;
  late final pc = c.activePC, id = c.selected, generation = c.generation;
  late final String initialProvider;
  late final dynamic chat, launch, account, consoleKey;
  late AgentSelection initial;
  List<Map<String, dynamic>> models = [];
  String? model, effort;
  String error = '';
  bool loading = true, busy = false, supported = false;
  Map get session => c.sessions.where((s) => s['id'] == id).firstOrNull ?? {};
  String get provider => (session['provider'] ?? '').toString().toLowerCase();
  bool get sameChat =>
      mounted &&
      c.connected &&
      c.foreground &&
      c.activePC == pc &&
      c.selected == id &&
      c.generation == generation &&
      provider == initialProvider &&
      session['providerSessionId'] == chat &&
      session['accountId'] == account &&
      session['consoleKey'] == consoleKey;
  bool get current => sameChat && session['launchId'] == launch;

  /// The PC says why a change has to wait. An older one only sends the state.
  bool get idle =>
      (session.containsKey('limitReached')
          ? session['switchBlock'] == null
          : ['open', 'ready', 'idle'].contains(session['state'])) &&
      session['switching'] != true &&
      session['taskId'] == null &&
      session['remote'] == null;
  String get wait =>
      session['switchBlock'] as String? ??
      'You can change it when the agent is done.';
  Map<String, dynamic>? get chosen =>
      models.where((x) => x['id'] == model).firstOrNull;
  List<String> get efforts =>
      (chosen?['efforts'] as List? ?? []).whereType<String>().toList();
  bool get hasEffort =>
      models.any((x) => (x['efforts'] as List? ?? []).isNotEmpty);
  bool get unchanged =>
      (model == initial.model ||
          initial.model != null && chosen?['resolvedModel'] == initial.model) &&
      effort == initial.effort;
  Map<String, dynamic> get identity => {
    'id': id,
    'launchId': launch,
    'accountId': account,
    'consoleKey': consoleKey,
  };

  @override
  void initState() {
    super.initState();
    initialProvider = provider;
    chat = session['providerSessionId'];
    launch = session['launchId'];
    account = session['accountId'];
    consoleKey = session['consoleKey'];
    initial = c.agentSelection(id);
    model = initial.model;
    effort = initial.effort;
    c.addListener(changed);
    load();
  }

  void changed() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    c.removeListener(changed);
    super.dispose();
  }

  Future<void> load() async {
    setState(() {
      loading = true;
      error = '';
    });
    try {
      final result = await c.request('console.models', {
        'provider': provider,
        ...identity,
      });
      if (!current) return;
      supported = result is Map && result['settingsSupported'] == true;
      final values = (result is Map ? result['models'] as List? : null) ?? [];
      models = values
          .whereType<Map>()
          .map((x) => Map<String, dynamic>.from(x))
          .toList();
      if (models.isEmpty) {
        throw StateError(
          'Model choices are unavailable. Retry loading choices.',
        );
      }
      // The PC read the model from the agent's own screen.
      if (result['current'] case {'model': final String now} && final Map shown
          when model == initial.model && effort == initial.effort) {
        initial = AgentSelection(
          model: now,
          effort: shown['effort'] as String?,
        );
        model = now;
        effort = initial.effort;
      }
      if (chosen == null) {
        final matching = models
            .where((x) => x['resolvedModel'] == model)
            .firstOrNull;
        model = matching?['id'] as String?;
      }
      if (effort != null && !efforts.contains(effort)) effort = null;
      if (!supported) {
        error = 'Update Paddock on your PC to change the model from here.';
      }
    } catch (e) {
      if (mounted) error = e.toString().replaceFirst('Bad state: ', '');
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> apply() async {
    if (!current || busy || loading || !supported) return;
    if (unchanged) {
      Navigator.pop(context);
      return;
    }
    if (!idle) {
      setState(() => error = wait);
      return;
    }
    setState(() {
      busy = true;
      error = '';
    });
    try {
      final result = await c.request('console.settings', {
        ...identity,
        'model': model,
        'effort': effort,
        'confirmConversationReload': true,
      });
      if (!sameChat) return;
      if (result is! Map ||
          result['launchId'] == null ||
          result['requestedSettings'] is! Map) {
        throw StateError(
          'The PC did not confirm the resumed chat. Check the console before trying again.',
        );
      }
      if (mounted) Navigator.pop(context);
    } catch (e) {
      if (mounted) {
        setState(() => error = e.toString().replaceFirst('Bad state: ', ''));
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  void choose(String value) => setState(() {
    model = value;
    if (!efforts.contains(effort)) {
      effort = chosen?['defaultEffort'] as String?;
    }
  });

  Widget _note(String text, {Color color = muted}) => Padding(
    padding: const EdgeInsets.only(top: 12),
    child: Text(text, style: TextStyle(color: color)),
  );

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !busy,
    child: SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                AgentMark(provider, size: 26),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    hasEffort ? 'Model and effort' : 'Model',
                    style: TextStyle(fontSize: 20, color: pink),
                  ),
                ),
                IconButton(
                  tooltip: 'Close chooser',
                  onPressed: busy ? null : () => Navigator.pop(context),
                  icon: Icon(Icons.close, color: blue),
                ),
              ],
            ),
            if (loading || busy) const LinearProgressIndicator(minHeight: 2),
            Flexible(
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (!loading && models.isNotEmpty) ...[
                      if (!idle && !busy) _note(wait),
                      const SizedBox(height: 8),
                      if (hasEffort) ...[
                        EffortScale(
                          values: efforts,
                          value: effort,
                          none:
                              '${chosen?['name'] ?? 'This model'} has no effort setting.',
                          onChanged: busy || !current
                              ? null
                              : (value) => setState(() => effort = value),
                        ),
                        const SizedBox(height: 24),
                      ],
                      ModelFamilies(
                        models: models,
                        value: model,
                        onChanged: busy || !current ? null : choose,
                        allowance: (group) => accountAllowance(
                          c.state['usage'],
                          account,
                          DateTime.now(),
                          group: group,
                        ),
                      ),
                    ],
                    if (error.isNotEmpty || !current && !busy)
                      Semantics(
                        liveRegion: true,
                        child: _note(
                          current ? error : 'Connection or chat changed. Reopen the chooser.',
                          color: pink,
                        ),
                      ),
                    if (!loading && models.isEmpty)
                      TextButton(
                        onPressed: current ? load : null,
                        child: const Text('Retry loading choices'),
                      ),
                  ],
                ),
              ),
            ),
            if (!loading && models.isNotEmpty && !unchanged)
              _note(
                'The chat goes on with this model. It reads the earlier messages again, which can use extra tokens.',
              ),
            const SizedBox(height: 16),
            FilledButton(
              onPressed:
                  !loading &&
                      !busy &&
                      supported &&
                      (idle || unchanged) &&
                      current &&
                      chosen != null
                  ? apply
                  : null,
              child: Text(
                busy
                    ? 'Changing…'
                    : unchanged
                    ? 'Done'
                    : 'Use ${chosen?['name'] ?? 'this model'}',
                textAlign: TextAlign.center,
              ),
            ),
          ],
        ),
      ),
    ),
  );
}
