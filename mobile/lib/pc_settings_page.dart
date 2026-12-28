import 'package:flutter/material.dart';

import 'dock_client.dart';
import 'dock_style.dart';
import 'settings_hero.dart';
import 'settings_rows.dart';

class PCSettingsPage extends StatefulWidget {
  final DockClient client;
  final String category;
  const PCSettingsPage({
    super.key,
    required this.client,
    required this.category,
  });
  @override
  State<PCSettingsPage> createState() => _PCSettingsPageState();
}

class _PCSettingsPageState extends State<PCSettingsPage> {
  Map? data;
  String error = '';
  bool loading = true;
  late String? pc;
  late int generation;
  int request = 0;
  @override
  void initState() {
    super.initState();
    pc = widget.client.activePC;
    generation = widget.client.generation;
    widget.client.addListener(connectionChanged);
    load();
  }

  void connectionChanged() {
    final c = widget.client;
    if (c.activePC == pc && c.generation == generation) return;
    pc = c.activePC;
    generation = c.generation;
    data = null;
    load();
  }

  @override
  void dispose() {
    widget.client.removeListener(connectionChanged);
    request++;
    super.dispose();
  }

  Future<void> load() async {
    final currentRequest = ++request;
    final c = widget.client,
        pc = widget.client.activePC,
        generation = widget.client.generation;
    setState(() {
      loading = true;
      error = '';
    });
    try {
      final value = await c.request('settings.summary');
      if (!mounted ||
          currentRequest != request ||
          c.activePC != pc ||
          c.generation != generation) {
        return;
      }
      if (value is! Map) {
        throw StateError('Update Paddock on your PC to view these settings.');
      }
      setState(() => data = value);
    } catch (e) {
      if (mounted && currentRequest == request) {
        setState(() {
          error = e.toString().replaceFirst('Bad state: ', '');
          data = null;
        });
      }
    } finally {
      if (mounted && currentRequest == request) setState(() => loading = false);
    }
  }

  static (Color, IconData) _status(Object? status) => switch (status) {
    'Connected' => (const Color(0xff74c69a), Icons.check),
    'Off' => (muted, Icons.power_settings_new),
    'Not checked' => (muted, Icons.question_mark),
    'Failing' => (const Color(0xffff8a94), Icons.priority_high),
    _ => (const Color(0xffffcd75), Icons.build),
  };

  /// The large text of the page and the line below it.
  (String, String) _head(List items, bool toolStatus, bool keysOnPC) {
    const edit = 'Edit these settings in Paddock on your PC.';
    final count = items.length;
    if (keysOnPC) {
      final saved = items.isEmpty
          ? null
          : RegExp(r'(\d+)$').firstMatch('${items.first['name']}')?[1];
      return (
        saved == null || saved == '0' ? 'None saved' : '$saved saved',
        'View saved keys in Paddock on your PC.',
      );
    }
    if (widget.category == 'Instructions') {
      final empty = (data?['instructions'] as String? ?? '').isEmpty;
      return (empty ? 'None yet' : 'For all agents', edit);
    }
    if (count == 0) {
      return ('None yet', toolStatus ? 'Add them in Paddock on your PC.' : edit);
    }
    if (!toolStatus) return ('$count added', edit);
    final ready = items.where((item) => item['status'] == 'Connected').length;
    return (
      '$ready of $count',
      '${count == 1 ? 'tool' : 'tools'} ${ready == 1 ? 'is' : 'are'} connected',
    );
  }

  @override
  Widget build(BuildContext context) {
    final key = {
      'API': 'apis',
      'Keys': 'keys',
      'Tools': 'tools',
    }[widget.category];
    final items = key == null ? <dynamic>[] : data?[key] as List? ?? [];
    final toolStatus = widget.category == 'Tools' &&
        widget.client.supports('tools.status');
    final keysOnPC = widget.category == 'Keys' &&
        widget.client.supports('tools.status');
    final requests = toolStatus
        ? (data?['setupRequests'] as List? ?? []).whereType<Map>().toList()
        : <Map>[];
    final instructions = data?['instructions'] as String? ?? '';
    final (title, line) = data == null
        ? ('', '')
        : _head(items, toolStatus, keysOnPC);
    return RefreshIndicator(
      onRefresh: load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
        children: [
          SettingsHero(
            picture: switch (widget.category) {
              'API' => 'models',
              final name => name.toLowerCase(),
            },
            busy: loading && data == null,
            title: error.isEmpty ? title : 'No answer',
            lines: [
              if (error.isNotEmpty) error else if (line.isNotEmpty) line,
            ],
            action: error.isEmpty
                ? null
                : FilledButton(onPressed: load, child: const Text('Try again')),
          ),
          if (requests.isNotEmpty)
            SettingsGroup(
              title: 'Waiting for you',
              children: [
                for (final item in requests)
                  _entry(
                    icon: const SettingsIcon(Icons.pan_tool_alt),
                    title: '${item['agent']}: ${item['name']}',
                    label: 'Request: ${item['name']}. From ${item['agent']}.',
                    state: '${item['kind']}',
                    lines: ['${item['action']}'],
                  ),
              ],
            ),
          if (widget.category == 'Instructions' && instructions.isNotEmpty)
            SettingsGroup(
              children: [
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(16),
                  child: SelectableText(
                    instructions,
                    style: const TextStyle(height: 1.5),
                  ),
                ),
              ],
            ),
          if (items.isNotEmpty && !keysOnPC)
            SettingsGroup(
              indent: 66,
              // The page's title names it unless requests stand above.
              title: requests.isEmpty ? null : widget.category,
              children: [
                for (final item in items)
                  if (toolStatus)
                    _entry(
                      title: '${item['name'] ?? 'Tool'}',
                      state: '${item['status'] ?? 'Needs setup'}',
                      stateColor: _status(item['status']).$1,
                      icon: SettingsIcon(
                        _status(item['status']).$2,
                        color: _status(item['status']).$1,
                      ),
                      error: item['error'] as String? ?? '',
                      lines: [
                        // A connected tool needs nothing from the person.
                        if (item['status'] != 'Connected')
                          '${item['action'] ?? ''}',
                      ],
                    )
                  else
                    _entry(
                      icon: SettingsIcon(switch (widget.category) {
                        'Keys' => Icons.key,
                        'Tools' => Icons.handyman,
                        _ => Icons.memory,
                      }),
                      title: '${item['name'] ?? item['id']}',
                      state: switch (widget.category) {
                        'Keys' => '',
                        'Tools' =>
                          item['enabled'] == true ? 'Enabled' : 'Disabled',
                        _ => '${item['protocol'] ?? ''}',
                      },
                    ),
              ],
            ),
        ],
      ),
    );
  }

  /// A name with its state beside it, and below it what is wrong or left to do.
  Widget _entry({
    required Widget icon,
    required String title,
    String? label,
    String state = '',
    Color stateColor = muted,
    String error = '',
    List<String> lines = const [],
  }) => Padding(
    padding: const EdgeInsets.fromLTRB(14, 12, 16, 12),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        ExcludeSemantics(child: icon),
        const SizedBox(width: 16),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 36),
                child: Wrap(
                  alignment: WrapAlignment.spaceBetween,
                  runAlignment: WrapAlignment.center,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  spacing: 12,
                  runSpacing: 2,
                  children: [
                    Semantics(
                      container: true,
                      header: true,
                      label: label,
                      excludeSemantics: label != null,
                      child: Text(title, style: const TextStyle(fontSize: 16)),
                    ),
                    if (state.isNotEmpty)
                      Text(state, style: TextStyle(color: stateColor)),
                  ],
                ),
              ),
              if (error.isNotEmpty) ...[
                const SizedBox(height: 4),
                Text(error, style: TextStyle(color: accentText)),
              ],
              for (final line in lines)
                if (line.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(line, style: const TextStyle(color: muted, height: 1.4)),
                ],
            ],
          ),
        ),
      ],
    ),
  );
}
