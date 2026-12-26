import 'package:flutter/material.dart';

import '../../dock_client.dart';
import '../../dock_style.dart';
import 'document_files.dart';
import 'documentation.dart';
import 'documentation_form.dart';

Future<void> shareDocumentation(
  BuildContext context,
  DockClient client,
  String project, {
  String title = 'Share a copy',
  required List<DocumentPart> parts,
  List<DocumentPart> notes = const [],
}) => showModalBottomSheet<void>(
  context: context,
  isScrollControlled: true,
  useSafeArea: true,
  showDragHandle: true,
  builder: (_) => _ShareSheet(
    client: client,
    project: project,
    title: title,
    parts: parts,
    notes: notes,
  ),
);

/// The person chooses what a copy contains and then, in Android's own sheet,
/// which app gets it.
class _ShareSheet extends StatefulWidget {
  const _ShareSheet({
    required this.client,
    required this.project,
    required this.title,
    required this.parts,
    required this.notes,
  });
  final DockClient client;
  final String project, title;
  final List<DocumentPart> parts, notes;

  @override
  State<_ShareSheet> createState() => _ShareSheetState();
}

class _ShareSheetState extends State<_ShareSheet> {
  late final parts = widget.parts;
  late final chosen = {for (final part in parts) part.id};
  bool notes = false, files = true, making = false;
  String error = '';

  Future<void> share() async {
    if (making) return;
    final ids = [
      for (final part in parts)
        if (chosen.contains(part.id)) part.id,
      if (notes) ...widget.notes.map((note) => note.id),
    ];
    setState(() => error = ids.isEmpty ? 'Choose at least one part.' : '');
    if (ids.isEmpty) return;
    setState(() => making = true);
    try {
      await DocumentFiles.open(
        widget.client,
        widget.project,
        ids: ids,
        files: files,
        share: true,
        wanted: () => mounted,
      );
      if (mounted) Navigator.pop(context);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        making = false;
        error = documentError(e);
      });
    }
  }

  Widget _check(String label, bool? value, ValueChanged<bool> onChanged) =>
      CheckboxListTile(
        dense: true,
        tristate: value == null,
        value: value,
        controlAffinity: ListTileControlAffinity.leading,
        contentPadding: EdgeInsets.zero,
        title: Text(label),
        onChanged: (next) => setState(() => onChanged(next ?? false)),
      );

  @override
  Widget build(BuildContext context) {
    final all = chosen.length == parts.length;
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            header: true,
            child: Text(
              widget.title,
              style: Theme.of(context).textTheme.titleMedium,
            ),
          ),
          Flexible(
            child: SingleChildScrollView(
              padding: const EdgeInsets.only(top: 8, bottom: 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    'Paddock takes out keys and passwords it recognizes. Read the copy before you pass it on.',
                    style: TextStyle(color: muted),
                  ),
                  const SizedBox(height: 8),
                  if (parts.length > 1)
                    _check(
                      'Everything',
                      all ? true : (chosen.isEmpty ? false : null),
                      (_) => all
                          ? chosen.clear()
                          : chosen.addAll(parts.map((part) => part.id)),
                    ),
                  Padding(
                    padding: EdgeInsets.only(left: parts.length > 1 ? 20 : 0),
                    child: Column(
                      children: [
                        for (final part in parts)
                          _check(
                            part.title,
                            chosen.contains(part.id),
                            (on) => on
                                ? chosen.add(part.id)
                                : chosen.remove(part.id),
                          ),
                      ],
                    ),
                  ),
                  if (widget.notes.isNotEmpty)
                    _check(
                      'Notes from agents (${widget.notes.length})',
                      notes,
                      (on) => notes = on,
                    ),
                  _check(
                    'Names of the code files',
                    files,
                    (on) => files = on,
                  ),
                ],
              ),
            ),
          ),
          if (error.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Semantics(
                liveRegion: true,
                child: Text(
                  error,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
            ),
          FilledButton.icon(
            onPressed: share,
            icon: DocumentBusyIcon(Icons.share_outlined, busy: making),
            label: Text(making ? 'Making the PDF' : 'Choose an app'),
          ),
        ],
      ),
    );
  }
}
