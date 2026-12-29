import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'account_usage.dart';
import 'agent_identity.dart';
import 'agent_selection.dart';
import 'dock_client.dart';
import 'dock_style.dart';
import 'features/console/effort_look.dart';
import 'features/console/effort_slider.dart';
import 'features/console/model_choices.dart';
import 'features/console/model_controls.dart';
import 'features/console/still_running.dart';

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
  String get title => switch (chosen) {
    final model? => modelTitle(model),
    _ => model == null ? '' : modelLabel(model!),
  };
  bool get hasEffort =>
      models.any((x) => (x['efforts'] as List? ?? []).isNotEmpty);
  bool get sameModel =>
      model == initial.model ||
      initial.model != null && chosen?['resolvedModel'] == initial.model;
  bool get unchanged => sameModel && effort == initial.effort;

  /// Only another effort, which the open chat takes at once, also while the
  /// agent works.
  bool get atOnce =>
      sameModel && !unchanged && openEfforts(session).contains(effort);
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
        // The recommended model is one of the others under a second name.
        final matching = models.where((x) => x['resolvedModel'] == model);
        model =
            (matching.where((x) => x['id'] != 'default').firstOrNull ??
                    matching.firstOrNull)?['id']
                as String?;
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
    if (atOnce) return applyAtOnce();
    if (!idle) {
      setState(() => error = wait);
      return;
    }
    // Without the chat the sheet says so by itself.
    if (!await mayRestart(
          context,
          session,
          title: 'Change the model of ${session['name']}?',
          action: 'Change model',
        ) ||
        !current) {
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

  Future<void> applyAtOnce() async {
    setState(() {
      busy = true;
      error = '';
    });
    try {
      await changeEffort(c, session, effort!);
      if (mounted) Navigator.pop(context);
    } catch (e) {
      if (mounted) {
        setState(() => error = '$e'.replaceFirst('Bad state: ', ''));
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
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                AgentMark(provider, size: 30),
                const SizedBox(width: 12),
                Expanded(child: _Title(title, effort, levels: efforts)),
                IconButton(
                  tooltip: 'Close chooser',
                  onPressed: busy ? null : () => Navigator.pop(context),
                  icon: const Icon(Icons.close, color: muted),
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
                      if (!idle && !busy)
                        _note(
                          sameModel && openEfforts(session).isNotEmpty
                              ? 'Another effort counts from your next message.'
                              : wait,
                        ),
                      const SizedBox(height: 14),
                      if (hasEffort) ...[
                        // The glow of the knob needs a little room.
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 2),
                          child: EffortSlider(
                            provider: provider,
                            levels: efforts,
                            value: effort,
                            none:
                                '${title.isEmpty ? 'This model' : title} has no effort setting.',
                            onChanged: busy || !current
                                ? null
                                : (value) => setState(() => effort = value),
                          ),
                        ),
                        const SizedBox(height: 20),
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
                      // Always there, so that nothing moves while the finger
                      // slides.
                      Padding(
                        padding: const EdgeInsets.only(top: 14),
                        child: Text(
                          'With another ${openEfforts(session).isEmpty ? 'choice' : 'model'} the chat reads its earlier messages again, which can use extra tokens.',
                          style: const TextStyle(
                            fontSize: 13,
                            height: 1.35,
                            letterSpacing: 0,
                            color: muted,
                          ),
                        ),
                      ),
                    ],
                    if (error.isNotEmpty || !current && !busy)
                      Semantics(
                        liveRegion: true,
                        child: _note(
                          current ? error : 'Connection or chat changed. Reopen the chooser.',
                          color: accentText,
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
            const SizedBox(height: 14),
            FilledButton(
              onPressed:
                  !loading &&
                      !busy &&
                      supported &&
                      (idle || unchanged || atOnce) &&
                      current &&
                      chosen != null
                  ? apply
                  : null,
              child: Text(
                busy
                    ? 'Changing…'
                    : unchanged
                    ? 'Done'
                    : atOnce
                    ? 'Use ${effortLabel(effort!)}'
                    : 'Use ${title.isEmpty ? 'this model' : title}',
                textAlign: TextAlign.center,
              ),
            ),
          ],
        ),
      ),
    ),
  );
}

/// The chosen model and its effort in one line. Both keep their size while the
/// effort changes, so the letters do not jump.
class _Title extends StatelessWidget {
  const _Title(this.model, this.effort, {required this.levels});
  final String model;
  final String? effort;
  final List<String> levels;

  @override
  Widget build(BuildContext context) {
    TextStyle style(double size) => TextStyle(
      fontSize: size,
      height: 1.2,
      letterSpacing: 0,
      fontWeight: FontWeight.w700,
      color: Colors.white,
    );
    return Semantics(
      header: true,
      label: [
        model.isEmpty ? 'Model' : model,
        if (effort != null) effortLabel(effort!),
      ].join(', '),
      excludeSemantics: true,
      child: LayoutBuilder(
        builder: (context, room) {
          double wide(String text) => textWidth(context, text, style(23));
          final longest = levels.fold(
            0.0,
            (most, level) => math.max(most, wide(effortLabel(level))),
          );
          final need = wide(model) + (longest == 0 ? 0 : longest + 12);
          final size = (23 * room.maxWidth / need).clamp(16.0, 23.0);
          return Row(
            children: [
              Flexible(
                child: Text(
                  model.isEmpty ? 'Model' : model,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: style(size),
                ),
              ),
              if (effort != null) ...[
                const SizedBox(width: 9),
                ConstrainedBox(
                  constraints: BoxConstraints(maxWidth: room.maxWidth * .6),
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    child: EffortMotion(
                      level: effort,
                      always: true,
                      builder: (context, turn) =>
                          EffortWord(effort!, style: style(size), turn: turn),
                    ),
                  ),
                ),
              ],
            ],
          );
        },
      ),
    );
  }
}
