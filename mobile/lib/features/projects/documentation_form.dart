import 'package:flutter/material.dart';

import '../../account_usage.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import 'documentation.dart';

/// A button's icon, or the spinner while its action runs.
class DocumentBusyIcon extends StatelessWidget {
  const DocumentBusyIcon(this.icon, {super.key, required this.busy});
  final IconData icon;
  final bool busy;

  @override
  Widget build(BuildContext context) => busy
      ? SizedBox.square(
          dimension: 18,
          child: CircularProgressIndicator(
            strokeWidth: 2,
            color: IconTheme.of(context).color,
          ),
        )
      : Icon(icon);
}

/// Who writes, from which folder and with what wishes.
class DocumentationForm extends StatelessWidget {
  const DocumentationForm({
    super.key,
    required this.client,
    required this.data,
    required this.account,
    required this.folder,
    required this.wish,
    required this.busy,
    required this.again,
    required this.onAccount,
    required this.onFolder,
    required this.onSubmit,
  });
  final DockClient client;
  final Documentation data;
  final String account;
  final int folder;
  final TextEditingController wish;
  final bool busy, again;
  final ValueChanged<String> onAccount;
  final ValueChanged<int> onFolder;
  final VoidCallback onSubmit;

  String _name(DocumentWriterChoice writer) {
    if (writer.local) return writer.label;
    final left = accountAllowance(
      client.state['usage'],
      writer.accountId,
      DateTime.now(),
    ).left;
    return left == null
        ? writer.label
        : '${writer.label}, ${left.round()}% left';
  }

  @override
  Widget build(BuildContext context) {
    final writer = data.writer(account);
    if (writer == null) {
      return const Text(
        'No agent can write now. Sign in to one on your PC, or wait until its limit resets.',
        style: TextStyle(color: muted),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 6),
        // What each account has left can change while the page is open.
        ListenableBuilder(
          listenable: client,
          builder: (context, _) => DropdownButtonFormField<String>(
            key: ValueKey(data.writers.map((item) => item.accountId).join('|')),
            initialValue: writer.accountId,
            isExpanded: true,
            borderRadius: BorderRadius.circular(DockRadius.control),
            decoration: InputDecoration(
              labelText: 'Written by',
              helperText: writer.local
                  ? null
                  : writer.model.isEmpty
                  ? 'Its default model'
                  : writer.model,
            ),
            items: [
              for (final item in data.writers)
                DropdownMenuItem(
                  value: item.accountId,
                  child: Text(_name(item), overflow: TextOverflow.ellipsis),
                ),
            ],
            onChanged: (value) => onAccount(value ?? ''),
          ),
        ),
        if (data.folders.length > 1) ...[
          const SizedBox(height: 14),
          DropdownButtonFormField<int>(
            initialValue: folder < data.folders.length ? folder : 0,
            isExpanded: true,
            borderRadius: BorderRadius.circular(DockRadius.control),
            decoration: const InputDecoration(labelText: 'Folder'),
            items: [
              for (final (index, label) in data.folders.indexed)
                DropdownMenuItem(
                  value: index,
                  child: Text(label, overflow: TextOverflow.ellipsis),
                ),
            ],
            onChanged: (value) => onFolder(value ?? 0),
          ),
        ],
        const SizedBox(height: 14),
        // Without its own key the field reads the open state of the section
        // around it as its scroll position.
        TextField(
          key: const PageStorageKey('documentation-wish'),
          controller: wish,
          maxLength: 1000,
          minLines: 2,
          maxLines: 5,
          textCapitalization: TextCapitalization.sentences,
          decoration: const InputDecoration(
            labelText: 'Your wishes',
            hintText: 'For example: in Hungarian, short, for people who do not write code',
            hintMaxLines: 3,
            counterText: '',
          ),
        ),
        const SizedBox(height: 10),
        Text(
          'The agent reads the project and changes no files. It can take up to '
          '${writer.local
              ? '45 minutes.'
              : writer.perUse
              ? '20 minutes and is paid per use on this account.'
              : '20 minutes and counts toward the usage of this account.'}'
          '${again ? ' The new text replaces this one when it is finished.' : ''}',
          style: const TextStyle(color: muted),
        ),
        const SizedBox(height: 14),
        FilledButton.icon(
          onPressed: onSubmit,
          icon: DocumentBusyIcon(Icons.edit_note, busy: busy),
          label: Text(
            again ? 'Write a new version' : 'Write the documentation',
          ),
        ),
      ],
    );
  }
}
