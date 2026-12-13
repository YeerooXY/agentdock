import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'dock_client.dart';
import 'dock_style.dart';

export 'features/console/new_console_sheet.dart';

class ConsoleFilesSheet extends StatefulWidget {
  final DockClient client;
  final String sessionId;
  const ConsoleFilesSheet({
    super.key,
    required this.client,
    required this.sessionId,
  });
  @override
  State<ConsoleFilesSheet> createState() => _ConsoleFilesSheetState();
}

class _ConsoleFilesSheetState extends State<ConsoleFilesSheet> {
  final query = TextEditingController();
  String directory = '', error = '';
  List<Map<String, dynamic>> entries = [];
  bool loading = false, truncated = false;
  int revision = 0;
  Timer? debounce;
  late final pc = widget.client.activePC;
  late final generation = widget.client.generation;
  bool get current =>
      widget.client.connected &&
      widget.client.foreground &&
      widget.client.activePC == pc &&
      widget.client.selected == widget.sessionId &&
      widget.client.generation == generation &&
      widget.client.sessions.any((s) => s['id'] == widget.sessionId);

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    final request = ++revision;
    if (!current) return;
    setState(() {
      loading = true;
      error = '';
    });
    try {
      final result = await widget.client.request('console.files', {
        'id': widget.sessionId,
        'directory': directory,
        'query': query.text,
      });
      if (!mounted || !current || request != revision) return;
      setState(() {
        entries = (result['entries'] as List).cast<Map<String, dynamic>>();
        truncated = result['truncated'] == true;
        loading = false;
      });
    } catch (_) {
      if (mounted && request == revision) {
        setState(() {
          loading = false;
          error = 'Could not list this folder. Retry or choose its parent.';
        });
      }
    }
  }

  void navigate(String value) {
    debounce?.cancel();
    setState(() {
      directory = value;
      query.clear();
    });
    load();
  }

  @override
  void dispose() {
    debounce?.cancel();
    query.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: widget.client,
    builder: (context, _) => SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          16,
          0,
          16,
          MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: Column(
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'Files',
                    style: TextStyle(color: pink, fontSize: 22),
                  ),
                ),
                IconButton(
                  onPressed: () => Navigator.pop(context),
                  tooltip: 'Close files',
                  icon: const Icon(Icons.close),
                ),
              ],
            ),
            TextField(
              controller: query,
              enabled: current,
              decoration: const InputDecoration(
                labelText: 'Filter this folder',
                prefixIcon: Icon(Icons.search),
              ),
              onChanged: (_) {
                debounce?.cancel();
                ++revision; // Ignore an earlier listing while the query changes.
                debounce = Timer(const Duration(milliseconds: 350), load);
              },
            ),
            Row(
              children: [
                IconButton(
                  tooltip: 'Parent folder',
                  onPressed: current && !loading && directory.isNotEmpty
                      ? () => navigate(
                          directory
                              .split('/')
                              .take(directory.split('/').length - 1)
                              .join('/'),
                        )
                      : null,
                  icon: const Icon(Icons.arrow_upward),
                ),
                Expanded(
                  child: Text(
                    directory.isEmpty ? 'Working folder' : directory,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(color: muted),
                  ),
                ),
              ],
            ),
            if (loading) const LinearProgressIndicator(),
            if (!current || error.isNotEmpty)
              ListTile(
                title: Text(
                  !current ? 'Console changed. Reopen Files.' : error,
                ),
                trailing: current
                    ? IconButton(
                        onPressed: load,
                        tooltip: 'Retry files',
                        icon: const Icon(Icons.refresh),
                      )
                    : null,
              ),
            if (truncated && !loading)
              const Text(
                'Showing a limited list. Filter by name.',
                style: TextStyle(color: muted),
              ),
            Expanded(
              child: ListView(
                children: [
                  if (!loading && error.isEmpty && entries.isEmpty)
                    const ListTile(title: Text('No matching files')),
                  for (final entry in entries)
                    ListTile(
                      enabled: current && !loading && error.isEmpty,
                      leading: Icon(
                        entry['directory'] == true
                            ? Icons.folder_outlined
                            : Icons.insert_drive_file_outlined,
                        color: blue,
                      ),
                      title: Text(
                        entry['name'] as String,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                      trailing: entry['directory'] == true
                          ? const Icon(Icons.chevron_right)
                          : null,
                      onTap: current && !loading && error.isEmpty
                          ? () => entry['directory'] == true
                                ? navigate(entry['path'] as String)
                                : Navigator.pop(
                                    context,
                                    entry['path'] as String,
                                  )
                          : null,
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    ),
  );
}

class ConsoleCopySheet extends StatelessWidget {
  final String text;
  const ConsoleCopySheet({super.key, required this.text});
  @override
  Widget build(BuildContext context) => SafeArea(
    child: Column(
      children: [
        ListTile(
          title: const Text('Copy text'),
          trailing: TextButton(
            onPressed: text.isEmpty
                ? null
                : () async {
                    await Clipboard.setData(ClipboardData(text: text));
                    if (context.mounted) {
                      ScaffoldMessenger.of(
                        context,
                      ).showSnackBar(const SnackBar(content: Text('Copied')));
                    }
                  },
            child: const Text('Copy all'),
          ),
        ),
        Expanded(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: SizedBox(
              width: double.infinity,
              child: SelectableText(
                text,
                style: const TextStyle(
                  fontFamily: 'monospace',
                  fontSize: 16,
                  height: 1.45,
                ),
              ),
            ),
          ),
        ),
      ],
    ),
  );
}
