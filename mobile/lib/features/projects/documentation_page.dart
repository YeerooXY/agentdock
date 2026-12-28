import 'package:flutter/material.dart';

import '../../action_row.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import 'document_files.dart';
import 'documentation.dart';
import 'documentation_form.dart';
import 'documentation_part_page.dart';
import 'documentation_share_sheet.dart';

/// The documentation of one project: its contents, who writes it, and the PDF
/// to open or to pass on.
class DocumentationPage extends StatefulWidget {
  const DocumentationPage({super.key, required this.client, required this.id});
  final DockClient client;
  final String id;

  @override
  State<DocumentationPage> createState() => _DocumentationPageState();
}

class _DocumentationPageState extends State<DocumentationPage> {
  static const groups = {
    'overview': 'Overview',
    'flow': 'How it works',
    'part': 'Parts',
    'goal': 'Goals',
  };
  final wish = TextEditingController();
  late final pc = client.activePC;
  late Object stamp;
  Documentation? data;
  String error = '', busy = '', account = '';
  int folder = 0, ticket = 0;

  DockClient get client => widget.client;
  bool get off => liveProject(client, widget.id)?['knowledgeMode'] == 'off';

  /// Whatever can change the documentation, or who may write it.
  Object _stamp() {
    final live = liveProject(client, widget.id), usage = client.state['usage'];
    return (
      [
        for (final item in (usage is List ? usage : const []).whereType<Map>())
          if (item['check'] case final Map check)
            '${item['id']} ${check['status']} ${check['observedAt']}',
      ].join(','),
      client.connected,
      client.activePC,
      live?['knowledgeMode'],
      live?['knowledgeVersion'],
      live?['documentVersion'],
    );
  }

  @override
  void initState() {
    super.initState();
    stamp = _stamp();
    client.addListener(changed);
    load();
  }

  @override
  void dispose() {
    client.removeListener(changed);
    wish.dispose();
    super.dispose();
  }

  void changed() {
    final next = _stamp();
    if (next == stamp) return;
    stamp = next;
    load();
  }

  Future<void> load() async {
    final request = ++ticket;
    setState(() => error = '');
    if (off || client.activePC != pc || !client.connected) return;
    try {
      final next = Documentation(
        await client.request('projects.document', {'id': widget.id}) as Map,
      );
      if (!mounted || request != ticket) return;
      setState(() {
        if (data == null) wish.text = next.written?.wish ?? '';
        data = next;
      });
    } catch (e) {
      if (!mounted || request != ticket) return;
      setState(() => error = documentError(e));
    }
  }

  /// One action at a time. Its button shows that it works until the PC answers.
  Future<void> run(String name, Future<void> Function() work) async {
    if (busy.isNotEmpty) return;
    final messenger = ScaffoldMessenger.of(context);
    setState(() => busy = name);
    try {
      await work();
    } catch (e) {
      if (mounted) {
        messenger.showSnackBar(SnackBar(content: Text(documentError(e))));
      }
    }
    if (!mounted) return;
    setState(() => busy = '');
    if (name != 'open') await load();
  }

  void openPdf() => run(
    'open',
    () => DocumentFiles.open(client, widget.id, wanted: () => mounted),
  );

  void write({bool update = false}) => run(
    update ? 'update' : 'write',
    () => client.request('projects.document.write', {
      'id': widget.id,
      'update': update,
      'folderIndex': folder,
      'accountId': ?data?.writer(account)?.accountId,
      'wish': wish.text,
    }),
  );

  void stop() => run(
    'stop',
    () => client.request('projects.document.stop', {'id': widget.id}),
  );

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Documentation')),
    body: SafeArea(top: false, child: _body(context)),
  );

  Widget _body(BuildContext context) {
    if (client.activePC != pc) {
      return _message(
        'This project is on another PC. Go back and open a project of the connected one.',
      );
    }
    if (off) {
      return _message(
        'Documentation is off for this project. Turn it on on the project\'s page in Paddock on your PC.',
      );
    }
    final data = this.data;
    if (data == null) {
      if (error.isNotEmpty) return _message(error, retry: true);
      return client.connected
          ? const Center(
              child: CircularProgressIndicator(
                semanticsLabel: 'Loading the documentation',
              ),
            )
          : _message('Reconnect to your PC to read the documentation.');
    }
    return RefreshIndicator(
      onRefresh: load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(16),
        children: [
          if (error.isNotEmpty) ...[_error(error), const SizedBox(height: 12)],
          if (data.written != null)
            ..._written(context, data)
          else
            ..._empty(context, data),
          ..._notes(context, data),
        ],
      ),
    );
  }

  Widget _message(String text, {bool retry = false}) => Center(
    child: SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Column(
        children: [
          Text(text, textAlign: TextAlign.center),
          if (retry) ...[
            const SizedBox(height: 12),
            OutlinedButton(onPressed: load, child: const Text('Try again')),
          ],
        ],
      ),
    ),
  );

  Widget _error(String text) => Semantics(
    liveRegion: true,
    child: Text(
      text,
      style: TextStyle(color: Theme.of(context).colorScheme.error),
    ),
  );

  Widget get _pdfIcon =>
      BusyIcon(Icons.picture_as_pdf_outlined, busy: busy == 'open');

  Widget _heading(String text) => Padding(
    padding: const EdgeInsets.only(top: 20, bottom: 8),
    child: Semantics(
      header: true,
      child: Text(text, style: Theme.of(context).textTheme.titleMedium),
    ),
  );

  List<Widget> _written(BuildContext context, Documentation data) {
    final parts = data.documented, written = data.written!;
    final changed = parts.where((part) => part.changed).length;
    final writer = data.writer(account);
    final date = written.at == null
        ? ''
        : '${MaterialLocalizations.of(context).formatShortDate(written.at!)}, ';
    return [
      Text(
        '${date}written by ${written.by.isEmpty ? 'an agent' : written.by}',
        style: const TextStyle(color: muted),
      ),
      const SizedBox(height: 12),
      ActionRow(
        children: [
          FilledButton.icon(
            onPressed: openPdf,
            icon: _pdfIcon,
            label: Text(busy == 'open' ? 'Making the PDF' : 'Open PDF'),
          ),
          TextButton.icon(
            onPressed: () => shareDocumentation(
              context,
              client,
              widget.id,
              parts: parts,
              notes: data.notes,
            ),
            icon: const Icon(Icons.share_outlined),
            label: const Text('Share a copy'),
          ),
        ],
      ),
      if (data.run != null) ..._run(context, data),
      if (changed > 0 && !data.writing)
        Card(
          margin: const EdgeInsets.only(top: 16),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${changed == 1 ? 'One part describes' : '$changed parts describe'} code that changed since.'
                  '${writer?.perUse ?? false ? ' The update is paid per use.' : ''}',
                ),
                const SizedBox(height: 10),
                if (writer == null)
                  const Text(
                    'To update it, sign in to an agent on your PC or wait until its limit resets.',
                    style: TextStyle(color: muted),
                  )
                else
                  ActionRow(
                    children: [
                      TextButton.icon(
                        onPressed: () => write(update: true),
                        icon: BusyIcon(
                          Icons.refresh,
                          busy: busy == 'update',
                        ),
                        label: Text('Update with ${writer.label}'),
                      ),
                    ],
                  ),
              ],
            ),
          ),
        ),
      for (final MapEntry(:key, :value) in groups.entries)
        if (parts.where((part) => part.kind == key).toList() case final group
            when group.isNotEmpty) ...[
          _heading(value),
          _list(group),
        ],
      if (!data.writing) ...[
        const SizedBox(height: 12),
        _section('again', 'Write it again', [_form(data, again: true)]),
      ],
    ];
  }

  List<Widget> _empty(BuildContext context, Documentation data) => [
    if (data.writing)
      ..._run(context, data)
    else ...[
      Semantics(
        header: true,
        child: Text(
          'Nothing is written yet',
          style: Theme.of(context).textTheme.titleMedium,
        ),
      ),
      const SizedBox(height: 8),
      const Text(
        'An agent can write down what this project does, how it works and where things are. You read it here or as a PDF, and you decide who gets a copy.',
      ),
      if (data.run != null) ..._run(context, data),
      const SizedBox(height: 16),
      _form(data),
    ],
  ];

  List<Widget> _run(BuildContext context, Documentation data) {
    final run = data.run!;
    if (!data.writing) {
      final text = run.error.isEmpty
          ? 'The documentation could not be written.'
          : run.error;
      return [
        const SizedBox(height: 16),
        run.state == 'stopped'
            ? Text(text, style: const TextStyle(color: muted))
            : _error(text),
      ];
    }
    final since = run.since == null
        ? ''
        : TimeOfDay.fromDateTime(run.since!).format(context);
    final model = run.model.isEmpty ? 'Since' : '${run.model}, since';
    return [
      Card(
        margin: EdgeInsets.only(top: data.written == null ? 0 : 16),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Semantics(
                liveRegion: true,
                child: Row(
                  children: [
                    const SizedBox.square(
                      dimension: 20,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        '${run.by} is ${run.update ? 'updating' : 'writing'} the documentation',
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 8),
              Text(
                '${since.isEmpty ? '' : '$model $since. '}You can leave this page.',
                style: const TextStyle(color: muted),
              ),
              const SizedBox(height: 10),
              ActionRow(
                children: [
                  TextButton.icon(
                    onPressed: stop,
                    icon: BusyIcon(Icons.stop, busy: busy == 'stop'),
                    label: const Text('Stop'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    ];
  }

  Widget _form(Documentation data, {bool again = false}) => DocumentationForm(
    client: client,
    data: data,
    account: account,
    folder: folder,
    wish: wish,
    busy: busy == 'write',
    again: again,
    onAccount: (value) => setState(() => account = value),
    onFolder: (value) => setState(() => folder = value),
    onSubmit: write,
  );

  List<Widget> _notes(BuildContext context, Documentation data) {
    final notes = data.notes;
    if (notes.isEmpty && data.upkeep.isEmpty) return const [];
    return [
      const SizedBox(height: 4),
      _section('notes', 'Notes from agents (${notes.length})', [
        Text(
          'Agents wrote these for each other. Nobody checked them.'
          '${data.upkeep.isEmpty ? '' : ' Their automatic update is waiting: ${data.upkeep}'}',
          style: const TextStyle(color: muted),
        ),
        const SizedBox(height: 10),
        // The documentation has these buttons at the top once it is written.
        if (notes.isNotEmpty && data.written == null) ...[
          ActionRow(
            children: [
              TextButton.icon(
                onPressed: openPdf,
                icon: _pdfIcon,
                label: Text(
                  busy == 'open' ? 'Making the PDF' : 'Open notes as PDF',
                ),
              ),
              TextButton.icon(
                onPressed: () => shareDocumentation(
                  context,
                  client,
                  widget.id,
                  title: 'Share a copy of the notes',
                  parts: notes,
                ),
                icon: const Icon(Icons.share_outlined),
                label: const Text('Share the notes'),
              ),
            ],
          ),
          const SizedBox(height: 12),
        ],
        if (notes.isNotEmpty) _list(notes),
      ]),
    ];
  }

  Widget _section(String key, String title, List<Widget> children) => Theme(
    data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
    child: ExpansionTile(
      key: PageStorageKey('documentation-$key'),
      tilePadding: EdgeInsets.zero,
      childrenPadding: const EdgeInsets.only(bottom: 12),
      expandedCrossAxisAlignment: CrossAxisAlignment.stretch,
      title: Text(title),
      children: children,
    ),
  );

  Widget _list(List<DocumentPart> parts) => Card(
    margin: EdgeInsets.zero,
    clipBehavior: Clip.antiAlias,
    child: Column(
      children: [
        for (final part in parts)
          ListTile(
            key: ValueKey('part-${part.id}'),
            title: Text(part.title),
            subtitle: part.line.isEmpty && !part.changed
                ? null
                : Text.rich(
                    TextSpan(
                      children: [
                        TextSpan(text: part.line),
                        if (part.changed)
                          TextSpan(
                            text:
                                '${part.line.isEmpty ? '' : '\n'}Code changed',
                            style: const TextStyle(color: Color(0xffffcf70)),
                          ),
                      ],
                    ),
                    style: const TextStyle(color: muted),
                  ),
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) => DocumentPartPage(
                  client: client,
                  project: widget.id,
                  part: part.id,
                  title: part.title,
                ),
              ),
            ),
          ),
      ],
    ),
  );
}
