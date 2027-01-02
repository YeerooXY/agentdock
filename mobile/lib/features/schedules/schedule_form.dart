import 'dart:async';

import 'package:flutter/material.dart';

import '../../account_usage.dart';
import '../../agent_identity.dart';
import '../../agent_profiles.dart';
import '../../choice_bar.dart';
import '../../choice_sheet.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import '../../settings_rows.dart';
import '../console/launch_options.dart';
import '../console/project_choice.dart';
import '../console/start_tiles.dart' show localAccount;
import 'schedule.dart';
import 'weekday_bar.dart';

/// An agent with one of its accounts, and what its console program can do.
typedef _Agent = ({String id, String account, String name, Map<String, dynamic>? program});

/// Every how many hours it can run again. Only what divides a day, as on the
/// PC (electron/schedule-time.mjs).
const _every = [0, 1, 2, 3, 4, 6, 8, 12];

/// What somebody began to write for a new schedule and did not save, by PC.
final _drafts = <String, ({String text, String name})>{};

/// A new schedule, or the changes to one. Returns true when it was saved.
class ScheduleForm extends StatefulWidget {
  const ScheduleForm({super.key, required this.client, this.schedule});
  final DockClient client;
  final Schedule? schedule;

  @override
  State<ScheduleForm> createState() => _ScheduleFormState();
}

class _ScheduleFormState extends State<ScheduleForm> {
  DockClient get client => widget.client;
  Schedule? get before => widget.schedule;
  late final text = TextEditingController(text: before?.text ?? _drafts[client.activePC]?.text);
  late final name = TextEditingController(text: before?.name ?? _drafts[client.activePC]?.name);
  late final options = LaunchOptions(client);

  late bool once = before?.once ?? false, sameChat = before?.sameChat ?? false, late = before?.late ?? true;
  late Set<int> days = {...(before?.when['days'] as List? ?? const [1, 2, 3, 4, 5]).whereType<int>()};
  late DateTime date = DateTime.tryParse('${before?.when['date']}') ?? DateUtils.addDaysToDate(DateTime.now(), 1);
  late TimeOfDay time = _time(before?.when['time']) ?? const TimeOfDay(hour: 9, minute: 0);
  late TimeOfDay until = _time(before?.when['to']) ?? const TimeOfDay(hour: 18, minute: 0);
  late int hours = before?.when['hours'] as int? ?? 0;

  List<_Agent> agents = [];
  List<ProjectChoice> projects = [];
  String folder = '';
  bool loading = true;

  /// What was chosen here. Everything else stays as it is on the PC.
  _Agent? agent;
  ProjectChoice? project;
  bool projectChosen = false;
  int folderIndex = 0;

  /// The model of the schedule as it is now.
  String get _model => '${before?.launch['model'] ?? ''}';

  /// The account of the schedule as it is now.
  bool _uses(_Agent item) =>
      before != null && item.id == before!.launch['provider'] && item.account == (before!.launch['accountId'] ?? '${item.id}:default');

  /// What the PC is asked to do, and what went wrong with it.
  String busy = '', error = '', unread = '';

  static TimeOfDay? _time(Object? value) {
    final parts = '$value'.split(':').map(int.tryParse).toList();
    return parts.length == 2 && !parts.contains(null) ? TimeOfDay(hour: parts[0]!, minute: parts[1]!) : null;
  }

  static String _clock(TimeOfDay time) => clockTime(DateTime(2000, 1, 1, time.hour, time.minute));

  @override
  void initState() {
    super.initState();
    options.model = _model;
    unawaited(load());
  }

  @override
  void dispose() {
    text.dispose();
    name.dispose();
    options.dispose();
    super.dispose();
  }

  /// The agents that tell the PC when they are done, and the projects.
  Future<void> load() async {
    setState(() {
      loading = true;
      unread = '';
    });
    try {
      final result = await client.request('console.agents') as Map;
      if (!mounted) return;
      final found = <_Agent>[
        for (final program in (result['agents'] as List? ?? []).cast<Map<String, dynamic>>())
          if (program['installed'] == true && AgentProfiles.consoleFeaturesFor(program)['reports'] == true)
            for (final account in _accounts(program)) (id: '${program['id']}', account: account.id, name: account.name, program: program),
        if (result['local'] is Map) (id: 'opencode', account: localAccount, name: AgentIdentity.of('local').name, program: null),
      ];
      setState(() {
        agents = found;
        projects = [for (final value in (result['projects'] as List? ?? []).cast<Map<String, dynamic>>()) ProjectChoice(value)];
        folder = '${result['defaultFolder'] ?? ''}';
        loading = false;
      });
      if (before == null) {
        final usual = found.where((item) => item.id == result['defaultProvider']).firstOrNull ?? found.firstOrNull;
        if (usual != null) choose(usual);
        final last = [...projects]..sort((a, b) => (b.openedAt ?? DateTime(0)).compareTo(a.openedAt ?? DateTime(0)));
        setState(() {
          project = last.firstOrNull;
          projectChosen = true;
        });
      } else {
        follow(found.where(_uses).firstOrNull?.program, _model);
      }
    } catch (_) {
      if (!mounted) return;
      setState(() {
        loading = false;
        unread = 'Could not load your agents and projects.';
      });
    }
  }

  static List<({String id, String name})> _accounts(Map program) {
    final label = '${program['name']}', accounts = (program['accounts'] as List? ?? []).whereType<Map>().where((item) => item['hidden'] != true);
    if (accounts.isEmpty) return [(id: '${program['id']}:default', name: label)];
    return [
      for (final item in accounts) (id: '${item['id']}', name: item['label'] == label ? label : '$label, ${item['label']}'),
    ];
  }

  /// Reads the models of an agent, and keeps the one that was chosen.
  void follow(Map<String, dynamic>? program, String model) {
    unawaited(options.follow(program, remote: false));
    options.set(() => options.model = model);
  }

  void choose(_Agent chosen) {
    // Another account of the same agent has the same models.
    final same = chosen.program != null && chosen.id == (agent?.id ?? before?.launch['provider']);
    setState(() => agent = chosen);
    follow(chosen.program, same ? options.model : '');
  }

  Future<void> pickAgent() async {
    final now = DateTime.now();
    final chosen = await chooseOne<_Agent?>(
      context,
      options: agents,
      value: agent ?? agents.where(_uses).firstOrNull,
      words: (item) => item!.name,
      detail: (item) => item!.account == localAccount ? '' : accountAllowance(client.state['usage'], item.account, now).text,
      mark: (item) => AgentMark(item!.account == localAccount ? 'local' : item.id, size: 30),
    );
    if (chosen != null && mounted) choose(chosen);
  }

  Future<void> pickModel() async {
    final names = {'': 'Agent default', for (final model in options.models) '${model['id']}': '${model['name']}'};
    final chosen = await chooseOne<String>(context, options: names.keys.toList(), value: options.model, words: (id) => names[id]!);
    if (chosen != null) options.set(() => options.model = chosen);
  }

  Future<void> pickProject() async {
    final chosen = await showModalBottomSheet<({ProjectChoice? project})>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
        child: ProjectList(projects: projects, folder: folder, onChosen: (value) => Navigator.pop(context, (project: value))),
      ),
    );
    if (chosen == null || !mounted) return;
    var index = 0;
    if (chosen.project case final picked? when picked.folders.length > 1) {
      final found = await pickFolder(context, picked);
      if (found == null || !mounted) return;
      index = found;
    }
    setState(() {
      project = chosen.project;
      folderIndex = index;
      projectChosen = true;
    });
  }

  /// The times of a schedule read "09:00" everywhere, so the clock does too.
  Future<void> pickTime(TimeOfDay value, ValueChanged<TimeOfDay> onChosen) async {
    final chosen = await showTimePicker(
      context: context,
      initialTime: value,
      builder: (context, child) => MediaQuery(data: MediaQuery.of(context).copyWith(alwaysUse24HourFormat: true), child: child!),
    );
    if (chosen != null && mounted) setState(() => onChosen(chosen));
  }

  Future<void> pickDate() async {
    final today = DateUtils.dateOnly(DateTime.now());
    final chosen = await showDatePicker(
      context: context,
      initialDate: date.isBefore(today) ? today : date,
      firstDate: today,
      lastDate: DateUtils.addDaysToDate(today, 730),
    );
    if (chosen != null && mounted) setState(() => date = chosen);
  }

  Map<String, dynamic> get _when => once
      ? {'kind': 'once', 'date': '${date.year}-${'${date.month}'.padLeft(2, '0')}-${'${date.day}'.padLeft(2, '0')}', 'time': _clock(time)}
      : {'kind': 'days', 'days': days.toList()..sort(), 'time': _clock(time), if (hours > 0) ...{'hours': hours, 'to': _clock(until)}};

  Future<void> save() async {
    if (busy.isNotEmpty) return;
    setState(() {
      busy = 'save';
      error = text.text.trim().isEmpty ? 'Write what the agent should do.' : '';
    });
    try {
      if (error.isNotEmpty) return;
      await client.request('schedules.put', {
        if (before != null) 'id': before!.id,
        'name': name.text,
        'text': text.text,
        'when': _when,
        'chat': sameChat ? 'same' : 'new',
        'late': late,
        // Saving a suggestion is a yes as well.
        if (before?.proposed == true) 'on': true,
        'launch': {
          if (agent != null) ...{'provider': agent!.id, 'accountId': agent!.account == '${agent!.id}:default' ? null : agent!.account},
          if (agent != null || options.model != _model) 'model': options.model,
          if (projectChosen) ...{'projectId': project?.id, 'folderIndex': folderIndex},
        },
      });
      if (before == null) _drafts.remove(client.activePC);
      if (mounted) Navigator.pop(context, true);
    } catch (problem) {
      error = '$problem'.replaceFirst('Bad state: ', '');
    } finally {
      if (mounted) setState(() => busy = '');
    }
  }

  Future<void> remove() async {
    final sure = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text('Delete \u201c${before!.name}\u201d?'),
        content: before!.runs.isEmpty ? null : const Text('The list of its runs goes as well. Its chats stay.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Keep')),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('Delete')),
        ],
      ),
    );
    if (sure != true || !mounted || busy.isNotEmpty) return;
    setState(() {
      busy = 'remove';
      error = '';
    });
    try {
      await client.request('schedules.remove', {'id': before!.id});
      if (mounted) Navigator.pop(context, false);
    } catch (problem) {
      error = '$problem'.replaceFirst('Bad state: ', '');
    } finally {
      if (mounted) setState(() => busy = '');
    }
  }

  void _keepDraft() {
    if (before != null) return;
    if (text.text.trim().isEmpty) {
      _drafts.remove(client.activePC);
    } else {
      _drafts[client.activePC] = (text: text.text, name: name.text);
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(
    onPopInvokedWithResult: (_, saved) {
      if (saved != true) _keepDraft();
    },
    child: Scaffold(
      appBar: AppBar(title: Text(before == null ? 'New schedule' : before!.proposed ? 'Suggested schedule' : 'Edit schedule')),
      body: SafeArea(
        top: false,
        child: ListenableBuilder(
          listenable: Listenable.merge([client, options]),
          builder: (context, _) => Column(
            children: [
              Expanded(
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
                  children: [
                    TextField(
                      key: const ValueKey('schedule-text'),
                      controller: text,
                      autofocus: before == null && text.text.isEmpty,
                      minLines: 3,
                      maxLines: 8,
                      maxLength: 16000,
                      buildCounter: (_, {required currentLength, required isFocused, maxLength}) => null,
                      textCapitalization: TextCapitalization.sentences,
                      decoration: const InputDecoration(labelText: 'What the agent should do', alignLabelWithHint: true),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      key: const ValueKey('schedule-name'),
                      controller: name,
                      maxLength: 60,
                      buildCounter: (_, {required currentLength, required isFocused, maxLength}) => null,
                      textCapitalization: TextCapitalization.sentences,
                      decoration: const InputDecoration(labelText: 'Name', hintText: 'The first words of the message'),
                    ),
                    SettingsGroup(title: 'When', children: _times()),
                    SettingsGroup(title: 'Runs with', children: _launch()),
                    SettingsGroup(title: 'Chat', children: _chat()),
                    if (before != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 20),
                        child: TextButton.icon(
                          onPressed: client.connected ? () => unawaited(remove()) : null,
                          icon: BusyIcon(Icons.delete_outline, busy: busy == 'remove'),
                          label: const Text('Delete schedule'),
                        ),
                      ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (error.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Semantics(
                          liveRegion: true,
                          child: Text(error, style: TextStyle(color: Theme.of(context).colorScheme.error)),
                        ),
                      ),
                    FilledButton.icon(
                      key: const ValueKey('schedule-save'),
                      onPressed: client.connected && (!loading || before != null) ? () => unawaited(save()) : null,
                      icon: BusyIcon(Icons.check, busy: busy == 'save'),
                      label: Text(before?.proposed == true ? 'Save and turn on' : 'Save schedule'),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    ),
  );

  List<Widget> _times() => [
    SettingsChoice(
      title: 'How often',
      options: const {'days': 'On days of the week', 'once': 'Once'},
      value: once ? 'once' : 'days',
      onChanged: (value) => setState(() => once = value == 'once'),
    ),
    if (!once) WeekdayBar(chosen: days, onChanged: (value) => setState(() => days = value)),
    if (once)
      SettingsRow(
        icon: Icons.calendar_today_outlined,
        title: 'Date',
        value: '${weekdays[date.weekday - 1]}, ${dayOf(date)}${date.year == DateTime.now().year ? '' : ' ${date.year}'}',
        onTap: () => unawaited(pickDate()),
      ),
    SettingsRow(icon: Icons.schedule, title: 'Time', value: _clock(time), onTap: () => unawaited(pickTime(time, (value) => time = value))),
    if (!once)
      SettingsRow(
        icon: Icons.repeat,
        title: 'Again',
        value: _againWords(hours),
        onTap: () => unawaited(chooseOne<int>(context, options: _every, value: hours, words: _againWords).then((value) {
          if (value != null && mounted) setState(() => hours = value);
        })),
      ),
    if (!once && hours > 0)
      SettingsRow(icon: Icons.stop_circle_outlined, title: 'Until', value: _clock(until), onTap: () => unawaited(pickTime(until, (value) => until = value))),
  ];

  static String _againWords(int hours) => hours == 0 ? 'No' : hours == 1 ? 'Every hour' : 'Every $hours hours';

  List<Widget> _launch() {
    if (unread.isNotEmpty) {
      return [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 8, 8),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(unread),
              TextButton(onPressed: client.connected ? () => unawaited(load()) : null, child: const Text('Try again')),
            ],
          ),
        ),
      ];
    }
    if (loading) {
      return const [
        Padding(padding: EdgeInsets.all(20), child: Center(child: CircularProgressIndicator())),
      ];
    }
    final launch = before?.launch ?? const {};
    final kept = (client.state['projects'] as List? ?? []).whereType<Map>().where((item) => item['id'] == launch['projectId']).firstOrNull;
    final where = projectChosen
        ? project?.name ?? 'No project'
        : kept != null
        ? '${kept['name']}'
        : launch['projectId'] != null
        ? 'Deleted project'
        : '${launch['folder'] ?? ''}';
    final model = options.model.isEmpty ? 'Agent default' : '${options.models.where((item) => item['id'] == options.model).firstOrNull?['name'] ?? options.model}';
    return [
      SettingsRow(
        icon: Icons.smart_toy_outlined,
        title: 'Agent',
        value: agent?.name ?? (before == null ? 'None is ready' : scheduleAccount(client, launch)),
        onTap: () => unawaited(pickAgent()),
      ),
      if (options.models.isNotEmpty || options.model.isNotEmpty)
        SettingsRow(icon: Icons.tune, title: 'Model', value: model, onTap: () => unawaited(pickModel())),
      SettingsRow(icon: Icons.folder_outlined, title: 'Project', value: where, onTap: () => unawaited(pickProject())),
    ];
  }

  List<Widget> _chat() => [
    SettingsChoice(
      title: 'Chat of each run',
      options: const {'new': 'A new one', 'same': 'Always the same'},
      value: sameChat ? 'same' : 'new',
      onChanged: (value) => setState(() => sameChat = value == 'same'),
    ),
    Padding(
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
      child: Text(
        sameChat ? 'The agent still knows what it did the last time.' : 'The chat of the last run closes, unless you wrote in it.',
        style: const TextStyle(color: muted, height: 1.4),
      ),
    ),
    SwitchListTile(
      contentPadding: const EdgeInsets.fromLTRB(16, 4, 12, 4),
      title: const Text('Run late when Paddock was closed'),
      value: late,
      onChanged: (value) => setState(() => late = value),
    ),
  ];
}
