import 'dart:async';

import 'package:flutter/material.dart';

import '../../action_row.dart';
import '../../agent_identity.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import '../../settings_rows.dart';
import 'schedule.dart';
import 'schedule_form.dart';

/// Messages that the PC gives to an agent at a later time, what came out of
/// them, and what agents suggest.
class SchedulesPage extends StatefulWidget {
  const SchedulesPage({super.key, required this.client});
  final DockClient client;

  @override
  State<SchedulesPage> createState() => _SchedulesPageState();
}

class _SchedulesPageState extends State<SchedulesPage> {
  DockClient get client => widget.client;
  final scroll = ScrollController();

  /// What is on its way to the PC.
  final busy = <String>{};

  /// What went wrong stands in the card of its schedule.
  final problems = <String, String>{};

  /// Switches that were pressed and not answered yet.
  final turning = <String, bool>{};

  /// The schedules whose earlier runs are shown.
  final unfolded = <String>{};

  /// Takes the focus when a pressed button leaves the page.
  final place = FocusNode(debugLabel: 'Schedules');

  /// "Today" and "in an hour" change while the page is open.
  late final Timer clock = Timer.periodic(const Duration(seconds: 30), (_) => setState(() {}));

  @override
  void initState() {
    super.initState();
    clock;
  }

  @override
  void dispose() {
    clock.cancel();
    place.dispose();
    scroll.dispose();
    super.dispose();
  }

  Future<dynamic> act(String method, String id, {Map<String, dynamic> more = const {}, String? key}) async {
    final name = key ?? '$method $id';
    if (!busy.add(name)) return null;
    setState(() => problems.remove(id));
    try {
      return await client.request('schedules.$method', {'id': id, ...more}) ?? true;
    } catch (error) {
      if (mounted) setState(() => problems[id] = '$error'.replaceFirst('Bad state: ', ''));
      return null;
    } finally {
      if (mounted) {
        final focused = place.hasFocus;
        setState(() => busy.remove(name));
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted && focused && !place.hasFocus) place.requestFocus();
        });
      }
    }
  }

  Future<void> turn(Schedule item, bool on) async {
    setState(() => turning[item.id] = on);
    await act('turn', item.id, more: {'on': on});
    if (mounted) setState(() => turning.remove(item.id));
  }

  Future<void> openChat(Schedule item, ScheduleRun run) async {
    final found = await act('open', item.id, more: {'runId': run.id}, key: 'open ${run.id}');
    if (found is Map && mounted) client.showConsole('${found['id']}');
  }

  Future<void> edit([Schedule? item]) async {
    final saved = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => ScheduleForm(client: client, schedule: item)),
    );
    // A new one stands at the top.
    if (saved == true && item == null && mounted && scroll.hasClients) scroll.jumpTo(0);
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: client,
    builder: (context, _) {
      final all = Schedule.all(client), now = DateTime.now();
      final suggested = all.where((item) => item.proposed).toList(), own = all.where((item) => !item.proposed).toList();
      return Scaffold(
        appBar: AppBar(
          title: const Text('Schedules'),
          actions: [
            if (all.isNotEmpty)
              IconButton(
                tooltip: 'New schedule',
                onPressed: client.connected ? () => unawaited(edit()) : null,
                icon: const Icon(Icons.add),
              ),
          ],
        ),
        body: SafeArea(
          top: false,
          child: Focus(
            focusNode: place,
            skipTraversal: true,
            child: ListView(
              controller: scroll,
              padding: const EdgeInsets.all(16),
              children: [
                if (all.isEmpty) ...[
                  const Text(
                    'An agent gets your message at the time you choose, once or again and again.',
                    style: TextStyle(height: 1.5),
                  ),
                  const SizedBox(height: 16),
                  FilledButton.icon(
                    onPressed: client.connected ? () => unawaited(edit()) : null,
                    icon: const Icon(Icons.add),
                    label: const Text('New schedule'),
                  ),
                ],
                if (suggested.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Semantics(header: true, child: Text('Suggested by your agents', style: Theme.of(context).textTheme.titleMedium)),
                  ),
                for (final item in suggested) _surface(item, _suggestion(item, now)),
                if (suggested.isNotEmpty && own.isNotEmpty) const SizedBox(height: 8),
                for (final item in own) _surface(item, _card(item, now)),
                const SizedBox(height: 8),
                const Text(
                  'Schedules run while Paddock is open on your PC and the PC is awake.',
                  style: TextStyle(color: muted, height: 1.5),
                ),
              ],
            ),
          ),
        ),
      );
    },
  );

  Widget _surface(Schedule item, List<Widget> children) => Padding(
    key: ValueKey('schedule-${item.id}'),
    padding: const EdgeInsets.only(bottom: 12),
    child: Material(
      color: settingsSurface,
      borderRadius: BorderRadius.circular(DockRadius.panel),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children),
      ),
    ),
  );

  VoidCallback? _press(VoidCallback action) => client.connected ? action : null;

  Widget _button(String label, String name, String key, IconData icon, VoidCallback action, {bool main = false, ButtonStyle? style}) {
    final mark = BusyIcon(icon, busy: busy.contains(key)), text = Text(label, semanticsLabel: name);
    return main
        ? FilledButton.icon(onPressed: _press(action), icon: mark, label: text)
        : TextButton.icon(onPressed: _press(action), icon: mark, label: text, style: style);
  }

  /// A button between lines of text begins where they begin.
  static final _inText = TextButton.styleFrom(padding: const EdgeInsets.only(right: 12), alignment: Alignment.centerLeft);

  Widget _problem(String id) => problems[id] == null
      ? const SizedBox.shrink()
      : Padding(
          padding: const EdgeInsets.only(top: 10),
          child: Semantics(liveRegion: true, child: Text(problems[id]!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
        );

  /// The name, the times, and who does it where.
  Widget _words(Schedule item, DateTime now) {
    const quiet = TextStyle(color: muted, height: 1.45);
    final project = (client.state['projects'] as List? ?? []).whereType<Map>().where((entry) => entry['id'] == item.launch['projectId']).firstOrNull;
    final place = project != null ? '${project['name']}' : item.launch['projectId'] != null ? 'Deleted project' : '${item.launch['folder'] ?? ''}';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Semantics(header: true, child: Text(item.name, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600, height: 1.3))),
        const SizedBox(height: 2),
        Text(item.rhythm, style: const TextStyle(height: 1.45)),
        if (item.proposed && item.by.isNotEmpty) Text('From the console \u201c${item.by}\u201d', style: quiet),
        if (item.on && item.nextAt != null && !item.once) Text('Next run ${nearTime(item.nextAt!, now)}', style: quiet),
        const SizedBox(height: 6),
        Wrap(
          spacing: 16,
          runSpacing: 4,
          children: [
            _part(AgentMark(scheduleMark(item.launch), size: 20), scheduleAccount(client, item.launch)),
            if (place.isNotEmpty)
              _part(
                project == null ? const Icon(Icons.folder_outlined, size: 18, color: muted) : CircleAvatar(radius: 6, backgroundColor: projectColor(project['color']) ?? blue),
                place,
              ),
            if (item.launch['permissions'] == 'unrestricted') const Text('Unrestricted', style: quiet),
          ],
        ),
      ],
    );
  }

  Widget _part(Widget mark, String text) => Row(
    mainAxisSize: MainAxisSize.min,
    spacing: 8,
    children: [mark, Flexible(child: Text(text, style: const TextStyle(color: muted)))],
  );

  List<Widget> _card(Schedule item, DateTime now) {
    final earlier = item.runs.skip(1).toList(), open = unfolded.contains(item.id);
    return [
      Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 12,
        children: [
          Expanded(child: _words(item, now)),
          MergeSemantics(
            child: Semantics(
              label: item.name,
              child: Switch(
                key: ValueKey('turn-${item.id}'),
                value: turning[item.id] ?? item.on,
                onChanged: client.connected ? (on) => unawaited(turn(item, on)) : null,
              ),
            ),
          ),
        ],
      ),
      _problem(item.id),
      if (item.runs.firstOrNull case final last?) _run(item, last, now),
      if (earlier.isNotEmpty)
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: () => setState(() => open ? unfolded.remove(item.id) : unfolded.add(item.id)),
            style: _inText,
            icon: Icon(open ? Icons.expand_less : Icons.expand_more),
            label: Semantics(
              expanded: open,
              child: Text(earlier.length == 1 ? 'One earlier run' : '${earlier.length} earlier runs', semanticsLabel: 'Earlier runs of ${item.name}'),
            ),
          ),
        ),
      if (open) for (final run in earlier) _run(item, run, now),
      const SizedBox(height: 12),
      ActionRow(
        children: [
          _button('Run now', 'Run ${item.name} now', 'run ${item.id}', Icons.play_arrow_rounded, () => unawaited(act('run', item.id))),
          _button('Edit', 'Edit ${item.name}', 'edit ${item.id}', Icons.edit_outlined, () => unawaited(edit(item))),
        ],
      ),
    ];
  }

  Widget _run(Schedule item, ScheduleRun run, DateTime now) {
    final words = run.words(now), time = nearTime(run.at, now);
    return Container(
      key: ValueKey('run-${run.id}'),
      margin: const EdgeInsets.only(top: 12),
      padding: const EdgeInsets.only(top: 12),
      decoration: BoxDecoration(border: Border(top: BorderSide(color: Colors.white.withValues(alpha: .1)))),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text.rich(
            TextSpan(
              children: [
                TextSpan(text: run.label, style: TextStyle(color: run.color, fontWeight: FontWeight.w600)),
                TextSpan(text: '   ${capital(time)}', style: const TextStyle(color: muted)),
              ],
            ),
          ),
          if (words.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Text(words, style: const TextStyle(height: 1.45))),
          Wrap(
            spacing: 12,
            children: [
              if (run.hasChat)
                _button('Open chat', 'Open the chat of ${item.name} $time', 'open ${run.id}', Icons.chat_bubble_outline, () => unawaited(openChat(item, run)), style: _inText),
              if (run.stops)
                _button(run.state == 'waiting' ? 'Stop waiting' : 'Stop', 'Stop the run of ${item.name} $time', 'cancel ${item.id}', Icons.stop_rounded, () => unawaited(act('cancel', item.id, more: {'runId': run.id})), style: _inText),
            ],
          ),
        ],
      ),
    );
  }

  /// An agent wrote this, so the person reads all of it before the yes.
  List<Widget> _suggestion(Schedule item, DateTime now) => [
    _words(item, now),
    const SizedBox(height: 12),
    Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: ink.withValues(alpha: .55), borderRadius: BorderRadius.circular(DockRadius.control)),
      child: SelectableText(item.text, style: const TextStyle(height: 1.5)),
    ),
    _problem(item.id),
    const SizedBox(height: 12),
    ActionRow(
      children: [
        _button('Turn on', 'Turn on ${item.name}', 'turn ${item.id}', Icons.check, () => unawaited(act('turn', item.id, more: {'on': true})), main: true),
        _button('Edit', 'Edit ${item.name}', 'edit ${item.id}', Icons.edit_outlined, () => unawaited(edit(item))),
        _button('Delete', 'Delete ${item.name}', 'remove ${item.id}', Icons.delete_outline, () => unawaited(act('remove', item.id))),
      ],
    ),
  ];
}
