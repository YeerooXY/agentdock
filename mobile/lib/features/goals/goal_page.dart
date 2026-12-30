import 'dart:async';

import 'package:flutter/material.dart';

import '../../agent_identity.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import '../console/glow_tap.dart';
import '../previews/preview_picture.dart';
import 'goal.dart';
import 'goal_choices.dart';
import 'goal_files_page.dart';
import 'goal_parts.dart';
import 'goal_time.dart';

Future<void> showGoalPage(BuildContext context, DockClient client, String consoleKey, String provider) =>
    Navigator.of(context).push(
      MaterialPageRoute<void>(builder: (_) => GoalPage(client: client, consoleKey: consoleKey, provider: provider)),
    );

/// The proof: what goes on right now and the newest picture of the app, then
/// each point with the picture that shows it.
class GoalPage extends StatefulWidget {
  const GoalPage({super.key, required this.client, required this.consoleKey, required this.provider});
  final DockClient client;
  final String consoleKey, provider;

  @override
  State<GoalPage> createState() => _GoalPageState();
}

class _GoalPageState extends State<GoalPage> {
  late final Timer clock = Timer.periodic(const Duration(seconds: 30), (_) => setState(() {}));
  String busy = '';

  @override
  void initState() {
    super.initState();
    clock;
    // How many files the run has changed by now. The answer comes back with the
    // goal, and a problem is told where the files are opened.
    final goal = Goal.ofConsole(widget.client, widget.consoleKey);
    if (goal?.startedAt != null && Goal.keepsFiles(widget.client)) {
      widget.client.request('goals.files', {'id': goal!.id}).ignore();
    }
  }

  @override
  void dispose() {
    clock.cancel();
    super.dispose();
  }

  Future<bool> act(String action, Goal goal, [Map<String, dynamic> more = const {}]) async {
    if (busy.isNotEmpty) return false;
    setState(() => busy = action);
    try {
      await widget.client.request('goals.$action', {'id': goal.id, ...more});
      return true;
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error'.replaceFirst('Bad state: ', ''))));
      }
      return false;
    } finally {
      if (mounted) setState(() => busy = '');
    }
  }

  /// Leaves the buttons free meanwhile.
  Future<void> setTime(Goal goal, int minutes) async {
    try {
      await widget.client.request('goals.time', {'id': goal.id, 'minutes': minutes});
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$error'.replaceFirst('Bad state: ', ''))));
      }
    }
  }

  Future<void> change(Goal goal) async {
    final text = await askGoalWords(context, title: 'What should change?', action: 'Send', hint: 'Such as "The star is too small"');
    if (text != null && mounted) await act('change', goal, {'text': text});
  }

  Future<void> close(Goal goal) async {
    final navigator = Navigator.of(context);
    if (await act('close', goal) && mounted) navigator.pop();
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.client,
    builder: (context, _) {
      final goal = Goal.ofConsole(widget.client, widget.consoleKey);
      return Scaffold(
        appBar: AppBar(
          title: const Text('Keep going'),
          centerTitle: true,
          actions: [
            if (goal != null && !goal.running)
              TextButton(onPressed: () => unawaited(close(goal)), child: const Text('End')),
          ],
        ),
        body: SafeArea(
          top: false,
          child: goal == null
              ? const Center(child: Text('This was closed.'))
              : Column(
                  children: [
                    Expanded(child: _content(goal)),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(14, 8, 14, 12),
                      child: Row(spacing: 10, children: [for (final button in _buttons(goal)) Expanded(child: button)]),
                    ),
                  ],
                ),
        ),
      );
    },
  );

  Widget _wait(String action, IconData icon, String label) => busy == action
      ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2))
      : Row(
          mainAxisSize: MainAxisSize.min,
          spacing: 8,
          children: [
            Icon(icon, size: 20),
            Flexible(child: Text(label, textAlign: TextAlign.center)),
          ],
        );

  List<Widget> _buttons(Goal goal) => switch (goal.state) {
    'yours' => [
      FilledButton(style: goalQuiet, onPressed: () => unawaited(change(goal)), child: _wait('change', Icons.edit_outlined, 'Change')),
      FilledButton(onPressed: () => unawaited(act('approve', goal)), child: _wait('approve', Icons.check, 'Looks right')),
    ],
    'done' => [
      FilledButton(style: goalQuiet, onPressed: () => unawaited(change(goal)), child: _wait('change', Icons.edit_outlined, 'Change something')),
    ],
    'paused' => [
      FilledButton(onPressed: () => unawaited(act('resume', goal)), child: _wait('resume', Icons.play_arrow_rounded, 'Go on')),
    ],
    _ => [
      FilledButton(style: goalQuiet, onPressed: () => unawaited(act('pause', goal)), child: _wait('pause', Icons.pause_rounded, 'Pause')),
    ],
  };

  Widget _content(Goal goal) {
    final hero = goal.shown;
    final proven = [for (final point in goal.points) if (point.pictures.isNotEmpty) point];
    final others = [for (final point in goal.points) if (point.pictures.isEmpty) point];
    final time = goal.startedAt == null ? null : (goal.endedAt ?? DateTime.now()).difference(goal.startedAt!);
    final now = _Now(
      goal: goal,
      provider: goal.state == 'checking' ? goal.helper ?? widget.provider : widget.provider,
      text: [
        'Round ${goal.round}',
        if (time != null) goalElapsed(time),
        if (goal.state == 'paused' && goal.endedAt != null) 'paused at ${TimeOfDay.fromDateTime(goal.endedAt!).format(context)}',
      ].join(', '),
    );
    final keepsFiles = Goal.keepsFiles(widget.client);
    return LayoutBuilder(
      builder: (context, box) {
        // Large text needs wider cards, or its words break.
        final columns = (box.maxWidth / MediaQuery.textScalerOf(context).scale(170)).floor().clamp(1, 4);
        final tall = (box.maxHeight * .42).clamp(150.0, 340.0);
        final tile = (box.maxWidth - 28 - 10 * (columns - 1)) / columns;
        return ListView(
          padding: const EdgeInsets.fromLTRB(14, 4, 14, 8),
          children: [
            Semantics(
              header: true,
              child: Text(goal.text, maxLines: 4, overflow: TextOverflow.ellipsis, textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleLarge),
            ),
            const SizedBox(height: 14),
            now,
            if (keepsFiles) ...[
              const SizedBox(height: 10),
              GoalFilesRow(key: const ValueKey('goal-files'), client: widget.client, goal: goal),
            ],
            const SizedBox(height: 10),
            if (hero != null)
              GlowTap(
                key: const ValueKey('goal-hero'),
                onTap: () => unawaited(_open(hero)),
                ground: const ColoredBox(color: goalCard),
                // Pictures that belong together, such as before and after, are
                // shown whole. A single one fills the width.
                child: hero.pictures.length > 1
                    ? Padding(
                        padding: const EdgeInsets.all(12),
                        child: GoalPictures(client: widget.client, point: hero, height: tall, centered: true),
                      )
                    : SizedBox(
                        height: tall,
                        width: double.infinity,
                        child: PreviewPicture(
                          key: ValueKey(hero.pictures.last.id),
                          client: widget.client,
                          id: hero.pictures.last.id,
                          label: hero.text,
                          fit: BoxFit.cover,
                          alignment: Alignment.topCenter,
                        ),
                      ),
              ),
            if (hero != null) const SizedBox(height: 10),
            if (proven.isNotEmpty)
              Wrap(
                spacing: 10,
                runSpacing: 10,
                children: [
                  for (final point in proven)
                    SizedBox(width: tile, child: _Proof(client: widget.client, point: point, onTap: () => unawaited(_open(point)))),
                ],
              ),
            const SizedBox(height: 6),
            for (final point in others)
              InkWell(
                key: ValueKey('goal-row-${point.id}'),
                borderRadius: BorderRadius.circular(DockRadius.control),
                onTap: () => unawaited(_open(point)),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: 48),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
                    child: Row(
                      spacing: 12,
                      children: [
                        GoalMark(point, asking: goal.state == 'yours' && point.check == GoalCheck.yours && !point.isTrue),
                        Expanded(child: Text(point.text)),
                      ],
                    ),
                  ),
                ),
              ),
            if (goal.running || goal.state == 'paused') ...[
              const SizedBox(height: 6),
              if (keepsFiles) GoalTimeRow(key: const ValueKey('goal-time'), goal: goal, onChosen: (minutes) => setTime(goal, minutes)),
              GoalCheckerRow(goal: goal, onChosen: (id) => unawaited(act('checker', goal, {'checker': id}))),
            ],
          ],
        );
      },
    );
  }

  /// What was tried for this point and what happened.
  Future<void> _open(GoalPoint point) => showModalBottomSheet<void>(
    context: context,
    useSafeArea: true,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (context) => SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            spacing: 12,
            children: [
              GoalMark(point),
              Expanded(child: Text(point.text, style: Theme.of(context).textTheme.titleMedium)),
            ],
          ),
          const SizedBox(height: 10),
          if (point.note.isNotEmpty) ...[SelectableText(point.note), const SizedBox(height: 6)],
          Text(point.how, style: const TextStyle(color: muted)),
          if (point.wrote.isNotEmpty) ...[
            const SizedBox(height: 16),
            Text('Notes of the agent', style: Theme.of(context).textTheme.titleSmall),
            const SizedBox(height: 4),
            SelectableText(point.wrote),
          ],
          if (point.pictures.isNotEmpty) ...[
            const SizedBox(height: 14),
            GoalPictures(client: widget.client, point: point, height: MediaQuery.sizeOf(context).height * .6),
          ],
        ],
      ),
    ),
  );
}

/// Who works on what, for how long, and the last sign of life.
class _Now extends StatelessWidget {
  const _Now({required this.goal, required this.provider, required this.text});
  final Goal goal;
  final String provider, text;

  static const _quiet = TextStyle(color: muted, fontSize: 13);

  @override
  Widget build(BuildContext context) => Container(
    clipBehavior: Clip.antiAlias,
    decoration: BoxDecoration(color: goalCard, borderRadius: BorderRadius.circular(DockRadius.panel)),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          child: Row(
            spacing: 12,
            children: [
              AgentMark(provider, size: 30),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Semantics(
                      liveRegion: true,
                      child: Text(goal.headline(context), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600, height: 1.25)),
                    ),
                    const SizedBox(height: 2),
                    Text(text, style: _quiet),
                    if (goal.state == 'waiting' && goal.reason.isNotEmpty) const Text('It goes on by itself once the model answers.', style: _quiet),
                  ],
                ),
              ),
              if (const {'working', 'checking'}.contains(goal.state))
                const SizedBox.square(dimension: 26, child: CircularProgressIndicator(strokeWidth: 3)),
            ],
          ),
        ),
        if (goal.pulse case final pulse?) GoalPulseLine(pulse),
        // For the person who looks at it the next morning. A pause gives its own
        // reason.
        if (goal.stuckAt case final at? when goal.state != 'paused')
          Padding(
            padding: const EdgeInsets.fromLTRB(56, 4, 14, 12),
            child: Text(
              'It got stuck ${goal.stuckTimes == 1 ? 'at' : '${goal.stuckTimes} times, the last time at'} ${TimeOfDay.fromDateTime(at).format(context)}. Paddock sent the task again.',
              style: _quiet,
            ),
          ),
      ],
    ),
  );
}

/// One point with the picture that proves it, or shows what is wrong.
class _Proof extends StatelessWidget {
  const _Proof({required this.client, required this.point, required this.onTap});
  final DockClient client;
  final GoalPoint point;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => GlowTap(
    key: ValueKey('goal-proof-${point.id}'),
    radius: DockRadius.control,
    ground: const ColoredBox(color: goalCard),
    onTap: onTap,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(
          height: 120,
          child: PreviewPicture(
            key: ValueKey(point.pictures.last.id),
            client: client,
            id: point.pictures.last.id,
            label: '',
            fit: BoxFit.cover,
            alignment: Alignment.topCenter,
          ),
        ),
        ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 52),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(10, 7, 8, 7),
            child: Row(
              spacing: 8,
              children: [
                Expanded(
                  child: Text(point.text, maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 14, height: 1.25)),
                ),
                GoalMark(point, size: 24),
              ],
            ),
          ),
        ),
      ],
    ),
  );
}
