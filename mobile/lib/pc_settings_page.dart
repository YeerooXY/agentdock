import 'package:flutter/material.dart';

import 'dock_client.dart';
import 'dock_style.dart';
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
      data = null;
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
        setState(() => error = e.toString().replaceFirst('Bad state: ', ''));
      }
    } finally {
      if (mounted && currentRequest == request) setState(() => loading = false);
    }
  }

  static Color _statusColor(Object? status) => switch (status) {
    'Connected' => const Color(0xff74c69a),
    'Off' || 'Not checked' => muted,
    'Failing' => const Color(0xffff8a94),
    _ => const Color(0xffffcd75),
  };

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
    return RefreshIndicator(
      onRefresh: load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
        children: [
          if (requests.isNotEmpty)
            SettingsGroup(
              title: 'Waiting for you',
              children: [
                for (final item in requests)
                  _entry(
                    title: '${item['agent']}: ${item['name']}',
                    label: 'Request: ${item['name']}. From ${item['agent']}.',
                    state: '${item['kind']}',
                    lines: ['${item['action']}'],
                  ),
              ],
            ),
          if (loading)
            const Padding(
              padding: EdgeInsets.only(top: 20),
              child: LinearProgressIndicator(),
            ),
          if (error.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 20),
              child: Column(
                children: [
                  Text(error, style: TextStyle(color: pink)),
                  TextButton(onPressed: load, child: const Text('Retry')),
                ],
              ),
            ),
          if (!loading && error.isEmpty && widget.category == 'Instructions')
            SettingsGroup(
              children: [
                Padding(
                  padding: const EdgeInsets.all(16),
                  child: instructions.isEmpty
                      ? const Text('None configured.')
                      : SelectableText(
                          instructions,
                          style: const TextStyle(height: 1.5),
                        ),
                ),
              ],
            ),
          if (!loading &&
              error.isEmpty &&
              widget.category != 'Instructions' &&
              !keysOnPC &&
              items.isEmpty)
            const Padding(
              padding: EdgeInsets.fromLTRB(8, 20, 8, 0),
              child: Text('None configured.'),
            ),
          if (items.isNotEmpty)
            SettingsGroup(
              // The page's title names it unless requests stand above.
              title: requests.isEmpty ? null : widget.category,
              children: [
                for (final item in items)
                  if (toolStatus)
                    _entry(
                      title: '${item['name'] ?? 'Tool'}',
                      state: '${item['status'] ?? 'Needs setup'}',
                      stateColor: _statusColor(item['status']),
                      error: item['error'] as String? ?? '',
                      lines: [
                        // A connected tool needs nothing from the person.
                        if (item['status'] != 'Connected')
                          '${item['action'] ?? ''}',
                      ],
                    )
                  else
                    _entry(
                      title: '${item['name'] ?? item['id']}',
                      state: switch (widget.category) {
                        'Keys' => '',
                        'Tools' =>
                          item['enabled'] == true ? 'Enabled' : 'Disabled',
                        _ => '${item['protocol'] ?? item['id']}',
                      },
                    ),
              ],
            ),
          if (!toolStatus)
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 16, 8, 0),
              child: Text(
                keysOnPC
                    ? 'View saved keys in Paddock on your PC.'
                    : 'Edit these settings in Paddock on your PC.',
                style: const TextStyle(color: muted),
              ),
            ),
        ],
      ),
    );
  }

  /// A name with its state beside it, and below it what is wrong or left to do.
  Widget _entry({
    required String title,
    String? label,
    String state = '',
    Color stateColor = muted,
    String error = '',
    List<String> lines = const [],
  }) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 12,
          runSpacing: 4,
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
        if (error.isNotEmpty) ...[
          const SizedBox(height: 6),
          Text(error, style: TextStyle(color: pink)),
        ],
        for (final line in lines)
          if (line.isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(line, style: const TextStyle(color: muted, height: 1.4)),
          ],
      ],
    ),
  );
}
