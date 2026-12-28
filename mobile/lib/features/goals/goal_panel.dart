import 'dart:async';

import 'package:flutter/material.dart';

import '../../dock_client.dart';
import '../../dock_style.dart';
import '../console/chat_answering.dart';
import '../console/composer_controller.dart' show RunAction;
import '../console/console_chat_items.dart';
import '../console/glow_tap.dart';
import 'goal.dart';
import 'goal_parts.dart';

/// Agreeing on what "finished" means, between the chat and the message box:
/// a few questions to tap, then the list, then Start.
class GoalPanel extends StatelessWidget {
  const GoalPanel({super.key, required this.client, required this.session, required this.run});
  final DockClient client;
  final Map<String, dynamic> session;
  final RunAction run;

  @override
  Widget build(BuildContext context) {
    final goal = Goal.ofConsole(client, session['consoleKey']);
    if (goal == null || !goal.settingUp || !client.connected) return const SizedBox.shrink();
    return Container(
      key: const ValueKey('goal-panel'),
      width: double.infinity,
      margin: const EdgeInsets.fromLTRB(10, 6, 10, 0),
      padding: const EdgeInsets.fromLTRB(12, 4, 12, 12),
      decoration: BoxDecoration(
        color: const Color(0xff0b0e16),
        borderRadius: BorderRadius.circular(DockRadius.panel),
      ),
      child: switch (goal.state) {
        'asking' => _GoalQuestions(key: ValueKey(goal.id), goal: goal, act: act),
        'draft' => _GoalList(goal: goal, act: act),
        _ => _GoalWaits(goal: goal, provider: goal.helper, act: act),
      },
    );
  }

  Future<void> act(String action, String id, [Map<String, dynamic> more = const {}]) =>
      run(() => client.request('goals.$action', {'id': id, ...more}));
}

typedef GoalAct = Future<void> Function(String action, String id, [Map<String, dynamic> more]);

/// The heading and the way out. The rest scrolls when it has too little room.
class _Frame extends StatelessWidget {
  const _Frame({required this.title, required this.goal, required this.act, required this.body, this.below = const []});
  final String title;
  final Goal goal;
  final GoalAct act;
  final List<Widget> body, below;

  @override
  Widget build(BuildContext context) => Column(
    mainAxisSize: MainAxisSize.min,
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Row(
        children: [
          Expanded(
            child: Semantics(
              header: true,
              liveRegion: true,
              child: Text(title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
            ),
          ),
          IconButton(
            tooltip: 'Close this list',
            onPressed: () => unawaited(act('close', goal.id)),
            icon: const Icon(Icons.close, color: muted),
          ),
        ],
      ),
      Flexible(
        child: SingleChildScrollView(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: body),
        ),
      ),
      ...below,
    ],
  );
}

/// The second agent thinks, or could not.
class _GoalWaits extends StatelessWidget {
  const _GoalWaits({required this.goal, required this.provider, required this.act});
  final Goal goal;
  final String? provider;
  final GoalAct act;

  @override
  Widget build(BuildContext context) {
    final failed = goal.state == 'failed';
    return _Frame(
      title: failed ? 'The list could not be written' : 'Writing down when it is finished',
      goal: goal,
      act: act,
      body: [
        ChatUserMessage(item: {'text': goal.text}),
        const SizedBox(height: 12),
        if (failed)
          Text(goal.reason)
        else if (provider != null)
          ChatAnswering(provider: provider!)
        else
          const Align(alignment: Alignment.centerLeft, child: AnsweringDots(size: 9)),
      ],
      below: [
        if (failed)
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: FilledButton(
              onPressed: () => unawaited(act('retry', goal.id)),
              child: const Text('Try again'),
            ),
          ),
      ],
    );
  }
}

/// One question after the other. A tap answers and goes on.
class _GoalQuestions extends StatefulWidget {
  const _GoalQuestions({super.key, required this.goal, required this.act});
  final Goal goal;
  final GoalAct act;

  @override
  State<_GoalQuestions> createState() => _GoalQuestionsState();
}

class _GoalQuestionsState extends State<_GoalQuestions> {
  late final answers = List<String?>.filled(widget.goal.questions.length, null);
  int at = 0;
  bool sending = false, moved = false;

  Future<void> choose(String? answer) async {
    if (sending) return;
    setState(() {
      moved = true;
      answers[at] = answer;
      if (at < answers.length - 1) {
        at++;
      } else {
        sending = true;
      }
    });
    if (sending) await send();
  }

  Future<void> send() async {
    setState(() => sending = true);
    await widget.act('answer', widget.goal.id, {'answers': answers});
    if (mounted) setState(() => sending = false);
  }

  Future<void> write() async {
    final text = await askGoalWords(
      context,
      title: widget.goal.questions[at].question,
      action: 'Use this',
      text: answers[at] ?? '',
    );
    if (text != null && text.isNotEmpty && mounted) await choose(text);
  }

  @override
  Widget build(BuildContext context) {
    final item = widget.goal.questions[at];
    return _Frame(
      title: item.question,
      goal: widget.goal,
      act: widget.act,
      body: [
        for (final (index, option) in item.options.indexed)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: GlowTap(
              key: ValueKey('goal-option-$at-$index'),
              radius: DockRadius.control,
              autofocus: moved && index == 0,
              ground: ColoredBox(color: answers[at] == option ? blue.withValues(alpha: .28) : goalCard),
              onTap: () => unawaited(choose(option)),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
                child: Row(children: [Expanded(child: Text(option))]),
              ),
            ),
          ),
        GlowTap(
          key: const ValueKey('goal-own-answer'),
          radius: DockRadius.control,
          ground: const ColoredBox(color: goalCard),
          onTap: () => unawaited(write()),
          child: const Padding(
            padding: EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            child: Row(
              children: [
                Expanded(child: Text('Something else', style: TextStyle(color: muted))),
                Icon(Icons.edit_outlined, size: 20, color: muted),
              ],
            ),
          ),
        ),
        const SizedBox(height: 4),
      ],
      below: [
        Row(
          children: [
            if (at > 0)
              IconButton(
                tooltip: 'Question before',
                onPressed: () => setState(() => at--),
                icon: const Icon(Icons.arrow_back),
              ),
            Expanded(
              child: answers.length > 1
                  ? Text('${at + 1} of ${answers.length}', style: const TextStyle(color: muted))
                  : const SizedBox.shrink(),
            ),
            if (sending)
              const Padding(
                padding: EdgeInsets.all(12),
                child: SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2)),
              )
            else
              // The rest stays open, and the second agent takes its own choice.
              Expanded(
                flex: 3,
                child: Align(
                  alignment: Alignment.centerRight,
                  child: TextButton(onPressed: () => unawaited(send()), child: const Text('Decide for me')),
                ),
              ),
          ],
        ),
      ],
    );
  }
}

/// The list, ready to change and to start.
class _GoalList extends StatefulWidget {
  const _GoalList({required this.goal, required this.act});
  final Goal goal;
  final GoalAct act;

  @override
  State<_GoalList> createState() => _GoalListState();
}

class _GoalListState extends State<_GoalList> {
  bool starting = false;
  Goal get goal => widget.goal;

  Future<void> save(List<Map<String, String>> points) => widget.act('edit', goal.id, {'points': points});
  List<Map<String, String>> get now => [for (final point in goal.points) {'id': point.id, 'text': point.text}];

  Future<void> change(GoalPoint point) async {
    final text = await askGoalWords(
      context,
      title: 'What has to be true?',
      action: 'Save',
      text: point.text,
      remove: goal.points.length > 1 ? 'Remove' : null,
    );
    if (text == null || !mounted) return;
    await save([
      for (final item in now)
        if (item['id'] != point.id) item else if (text.isNotEmpty) {'id': point.id, 'text': text},
    ]);
  }

  Future<void> add() async {
    final text = await askGoalWords(
      context,
      title: 'What else has to be true?',
      action: 'Add',
      hint: 'Such as "The newest favourite is on top"',
    );
    if (text != null && text.isNotEmpty && mounted) await save([...now, {'text': text}]);
  }

  Future<void> time() async {
    final minutes = await showModalBottomSheet<int>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (context) => SingleChildScrollView(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final value in const [30, 60, 120, 240, 480, 720])
              ListTile(
                title: Text(goalTime(value)),
                selected: value == goal.minutes,
                trailing: value == goal.minutes ? const Icon(Icons.check) : null,
                onTap: () => Navigator.pop(context, value),
              ),
          ],
        ),
      ),
    );
    if (minutes != null && mounted) await widget.act('edit', goal.id, {'minutes': minutes});
  }

  Future<void> start() async {
    if (starting) return;
    setState(() => starting = true);
    await widget.act('begin', goal.id);
    if (mounted) setState(() => starting = false);
  }

  @override
  Widget build(BuildContext context) => _Frame(
    title: 'Finished when all of this is true',
    goal: goal,
    act: widget.act,
    body: [
      Material(
        color: goalCard,
        borderRadius: BorderRadius.circular(DockRadius.control),
        clipBehavior: Clip.antiAlias,
        child: Column(
          children: [
            for (final point in goal.points)
              InkWell(
                key: ValueKey('goal-point-${point.id}'),
                onTap: () => unawaited(change(point)),
                child: Semantics(
                  button: true,
                  hint: 'Change',
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(minHeight: 52),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                      child: Row(
                        spacing: 11,
                        children: [
                          GoalCheckIcon(point.check),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(point.text, style: const TextStyle(fontWeight: FontWeight.w500, height: 1.25)),
                                Text(point.how, style: const TextStyle(color: muted, fontSize: 13)),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
      if (goal.startCommand.isNotEmpty)
        Padding(
          padding: const EdgeInsets.fromLTRB(10, 10, 10, 0),
          child: Text('Paddock opens the app with ${goal.startCommand}', style: const TextStyle(color: muted, fontSize: 13)),
        ),
      InkWell(
        key: const ValueKey('goal-time'),
        borderRadius: BorderRadius.circular(DockRadius.control),
        onTap: () => unawaited(time()),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 13),
          child: Row(
            spacing: 10,
            children: [
              const ExcludeSemantics(child: Icon(Icons.schedule, size: 20, color: muted)),
              const Expanded(child: Text('Stop after')),
              Text(goalTime(goal.minutes), style: const TextStyle(fontWeight: FontWeight.w600)),
              const ExcludeSemantics(child: Icon(Icons.chevron_right, size: 20, color: muted)),
            ],
          ),
        ),
      ),
    ],
    below: [
      const SizedBox(height: 4),
      Row(
        spacing: 10,
        children: [
          Expanded(
            flex: 2,
            child: FilledButton.icon(
              style: goalQuiet,
              onPressed: goal.points.length < 8 ? () => unawaited(add()) : null,
              icon: const Icon(Icons.add, size: 20),
              label: const Text('Add'),
            ),
          ),
          Expanded(
            flex: 3,
            child: FilledButton(
              key: const ValueKey('goal-start'),
              onPressed: () => unawaited(start()),
              child: starting
                  ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2, color: ink))
                  : const Text('Start'),
            ),
          ),
        ],
      ),
    ],
  );
}
