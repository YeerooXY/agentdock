import 'package:flutter/material.dart';

import '../../dock_client.dart';
import '../../dock_style.dart';
import '../console/console_chat_items.dart';
import 'document_files.dart';
import 'documentation_form.dart';

/// One part to read, with the parts it leads to.
class DocumentPartPage extends StatefulWidget {
  const DocumentPartPage({
    super.key,
    required this.client,
    required this.project,
    required this.part,
    required this.title,
  });
  final DockClient client;
  final String project, part, title;

  @override
  State<DocumentPartPage> createState() => _DocumentPartPageState();
}

class _DocumentPartPageState extends State<DocumentPartPage> {
  Map? shown;
  String error = '';
  bool making = false;

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    setState(() => error = '');
    try {
      final value = await widget.client.request('projects.document.read', {
        'id': widget.project,
        'part': widget.part,
      }) as Map;
      if (mounted) setState(() => shown = value);
    } catch (e) {
      if (mounted) setState(() => error = documentError(e));
    }
  }

  Future<void> openPdf() async {
    if (making) return;
    final messenger = ScaffoldMessenger.of(context);
    setState(() => making = true);
    try {
      await DocumentFiles.open(
        widget.client,
        widget.project,
        ids: [widget.part],
        wanted: () => mounted,
      );
    } catch (e) {
      if (mounted) {
        messenger.showSnackBar(SnackBar(content: Text(documentError(e))));
      }
    }
    if (mounted) setState(() => making = false);
  }

  @override
  Widget build(BuildContext context) {
    final shown = this.shown;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Documentation'),
        actions: [
          if (shown != null)
            IconButton(
              tooltip: making ? 'Making the PDF' : 'Open this part as PDF',
              onPressed: openPdf,
              icon: DocumentBusyIcon(
                Icons.picture_as_pdf_outlined,
                busy: making,
              ),
            ),
        ],
      ),
      body: SafeArea(
        top: false,
        child: shown != null
            ? _text(context, shown)
            : Center(
                child: error.isEmpty
                    ? const CircularProgressIndicator(
                        semanticsLabel: 'Loading the text',
                      )
                    : Padding(
                        padding: const EdgeInsets.all(24),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(error, textAlign: TextAlign.center),
                            const SizedBox(height: 12),
                            OutlinedButton(
                              onPressed: load,
                              child: const Text('Try again'),
                            ),
                          ],
                        ),
                      ),
              ),
      ),
    );
  }

  Widget _text(BuildContext context, Map shown) {
    final files = (shown['files'] as List? ?? []).cast<String>();
    final links = (shown['links'] as List? ?? []).whereType<Map>().toList();
    final title = '${shown['title'] ?? widget.title}';
    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            header: true,
            child: Text(title, style: Theme.of(context).textTheme.titleLarge),
          ),
          const SizedBox(height: 12),
          if (shown['changed'] == true) ...[
            const Text(
              'The code behind this part changed after it was written.',
              style: TextStyle(color: Color(0xffffcf70)),
            ),
            const SizedBox(height: 12),
          ],
          ChatAgentMessage(item: {'text': '${shown['text'] ?? ''}'}),
          if (files.isNotEmpty)
            Theme(
              data: Theme.of(context)
                  .copyWith(dividerColor: Colors.transparent),
              child: ExpansionTile(
                tilePadding: EdgeInsets.zero,
                childrenPadding: const EdgeInsets.only(bottom: 12),
                expandedCrossAxisAlignment: CrossAxisAlignment.start,
                title: Text('Code files (${files.length})'),
                children: [
                  for (final file in files)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 6),
                      child: SelectableText(
                        file,
                        style: const TextStyle(
                          fontFamily: 'monospace',
                          fontSize: 13,
                          color: muted,
                        ),
                      ),
                    ),
                ],
              ),
            ),
          if (links.isNotEmpty) ...[
            const SizedBox(height: 12),
            Semantics(
              header: true,
              child: Text(
                'See also',
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ),
            for (final link in links)
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton(
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => DocumentPartPage(
                        client: widget.client,
                        project: widget.project,
                        part: '${link['id']}',
                        title: '${link['title']}',
                      ),
                    ),
                  ),
                  child: Text('${link['title']}'),
                ),
              ),
          ],
        ],
      ),
    );
  }
}
