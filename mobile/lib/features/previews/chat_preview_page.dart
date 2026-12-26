import 'dart:math';

import 'package:flutter/material.dart';

import '../../console_drafts.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import '../console/console_chat_items.dart';
import 'chat_preview.dart';
import 'preview_picture.dart';

Future<void> showChatPreview(
  BuildContext context,
  DockClient client,
  String id,
) => Navigator.of(context).push(
  MaterialPageRoute<void>(
    builder: (_) => ChatPreviewPage(client: client, id: id),
  ),
);

/// One preview: its pictures and ideas under each other, or side by side when
/// there is room. A choice is sent to the agent as the next message.
class ChatPreviewPage extends StatefulWidget {
  const ChatPreviewPage({super.key, required this.client, required this.id});
  final DockClient client;
  final String id;

  @override
  State<ChatPreviewPage> createState() => _ChatPreviewPageState();
}

class _ChatPreviewPageState extends State<ChatPreviewPage> {
  late String id = widget.id;

  Future<void> choose(ChatPreview preview, int? item) async {
    final navigator = Navigator.of(context);
    final sent = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) =>
          _ChoiceSheet(client: widget.client, preview: preview, item: item),
    );
    if (sent == true && mounted) navigator.pop();
  }

  void enlarge(ChatPreview preview, int index) => Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (_) =>
          _PicturePage(client: widget.client, preview: preview, first: index),
    ),
  );

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.client,
    builder: (context, _) {
      final all = ChatPreview.all(widget.client);
      final preview = all.where((x) => x.id == id).firstOrNull;
      final chat = [
        for (final x in all)
          if (x.consoleKey == preview?.consoleKey) x,
      ];
      final at = chat.indexWhere((x) => x.id == id);
      return Scaffold(
        appBar: AppBar(
          title: const Text('Preview'),
          actions: [
            if (chat.length > 1) ...[
              IconButton(
                tooltip: 'Earlier preview',
                onPressed: at == chat.length - 1
                    ? null
                    : () => setState(() => id = chat[at + 1].id),
                icon: const Icon(Icons.chevron_left),
              ),
              IconButton(
                tooltip: 'Later preview',
                onPressed: at == 0
                    ? null
                    : () => setState(() => id = chat[at - 1].id),
                icon: const Icon(Icons.chevron_right),
              ),
            ],
          ],
        ),
        body: SafeArea(
          top: false,
          child: preview == null
              ? const Center(
                  child: Padding(
                    padding: EdgeInsets.all(24),
                    child: Text(
                      'This preview is no longer available. Ask the agent to show it again.',
                      textAlign: TextAlign.center,
                    ),
                  ),
                )
              : LayoutBuilder(
                  key: ValueKey(preview.id),
                  builder: (context, constraints) =>
                      _items(context, preview, constraints),
                ),
        ),
      );
    },
  );

  Widget _items(
    BuildContext context,
    ChatPreview preview,
    BoxConstraints constraints,
  ) {
    final columns = min(
      preview.items.length,
      max(1, (constraints.maxWidth - 16) ~/ 296),
    );
    final width = (constraints.maxWidth - 32 - (columns - 1) * 12) / columns;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Semantics(
          header: true,
          child: Text(
            preview.question,
            style: Theme.of(context).textTheme.titleMedium,
          ),
        ),
        const SizedBox(height: 14),
        Wrap(
          spacing: 12,
          runSpacing: 12,
          children: [
            for (var i = 0; i < preview.items.length; i++)
              SizedBox(
                width: width,
                child: _item(preview, i, constraints.maxHeight),
              ),
          ],
        ),
        if (preview.choice)
          Padding(
            padding: const EdgeInsets.only(top: 16),
            child: OutlinedButton(
              onPressed: () => choose(preview, null),
              child: const Text('None of these'),
            ),
          ),
      ],
    );
  }

  Widget _item(ChatPreview preview, int index, double screenHeight) {
    final item = preview.items[index], chosen = preview.chosen == index;
    return Material(
      color: const Color(0xff11131e),
      borderRadius: BorderRadius.circular(DockRadius.control),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                if (preview.choice) ...[
                  PreviewLetter(index),
                  const SizedBox(width: 10),
                ],
                Expanded(
                  child: Text(
                    item.title,
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                ),
                if (chosen)
                  const Text(
                    'Chosen',
                    style: TextStyle(color: Color(0xff9fdcb8)),
                  ),
              ],
            ),
            if (item.image != null) ...[
              const SizedBox(height: 10),
              Semantics(
                button: true,
                label: 'Enlarge ${preview.label(index)}',
                excludeSemantics: true,
                child: InkWell(
                  borderRadius: BorderRadius.circular(DockRadius.small),
                  onTap: () => enlarge(preview, index),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(DockRadius.small),
                    child: ConstrainedBox(
                      constraints: BoxConstraints(
                        maxHeight: max(200, screenHeight * .7),
                      ),
                      child: AspectRatio(
                        aspectRatio: (item.ratio ?? 4 / 3).clamp(.4, 4),
                        child: ColoredBox(
                          color: const Color(0xff08090f),
                          child: PreviewPicture(
                            key: ValueKey(item.image),
                            client: widget.client,
                            id: item.image!,
                            label: preview.label(index),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ],
            if (item.text.isNotEmpty) ...[
              const SizedBox(height: 10),
              ChatAgentMessage(item: {'text': item.text}),
            ],
            if (preview.choice) ...[
              const SizedBox(height: 12),
              FilledButton(
                onPressed: () => choose(preview, index),
                child: Text('Choose ${ChatPreview.letter(index)}'),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// The A, B or C mark in front of a title.
class PreviewLetter extends StatelessWidget {
  const PreviewLetter(this.index, {super.key});
  final int index;

  @override
  Widget build(BuildContext context) => Container(
    width: 28,
    height: 28,
    alignment: Alignment.center,
    decoration: BoxDecoration(
      gradient: dockGradient,
      borderRadius: BorderRadius.circular(DockRadius.small),
    ),
    child: Text(
      ChatPreview.letter(index),
      textScaler: TextScaler.noScaling,
      style: const TextStyle(color: ink, fontWeight: FontWeight.w700),
    ),
  );
}

/// Confirms the pick and takes a note for the agent.
class _ChoiceSheet extends StatefulWidget {
  const _ChoiceSheet({
    required this.client,
    required this.preview,
    required this.item,
  });
  final DockClient client;
  final ChatPreview preview;
  final int? item;

  @override
  State<_ChoiceSheet> createState() => _ChoiceSheetState();
}

class _ChoiceSheetState extends State<_ChoiceSheet> {
  final note = TextEditingController();
  bool sending = false;
  String error = '';

  @override
  void dispose() {
    note.dispose();
    super.dispose();
  }

  Future<void> send() async {
    if (sending) return;
    setState(() {
      sending = true;
      error = '';
    });
    try {
      final answer = await widget.client.request('previews.choose', {
        'id': widget.preview.id,
        'item': widget.item,
        'note': note.text,
      });
      // The console shows it like a message that was typed there.
      if (answer case {'sent': final String text}) {
        widget.client.drafts.recordSent(
          ConsoleDrafts.key(widget.client.activePC, widget.preview.consoleKey),
          text,
        );
      }
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) {
        setState(() {
          sending = false;
          error = e.toString().replaceFirst('Bad state: ', '');
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
    padding: EdgeInsets.fromLTRB(
      20,
      0,
      20,
      20 + MediaQuery.viewInsetsOf(context).bottom,
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          widget.item == null
              ? 'None of these'
              : 'Choose ${widget.preview.label(widget.item!)}',
          style: Theme.of(context).textTheme.titleMedium,
        ),
        const SizedBox(height: 12),
        TextField(
          controller: note,
          maxLength: 1000,
          minLines: 1,
          maxLines: 4,
          textCapitalization: TextCapitalization.sentences,
          decoration: InputDecoration(
            labelText: widget.item == null
                ? 'What should be different?'
                : 'Note for the agent',
            counterText: '',
          ),
        ),
        if (error.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Semantics(
              liveRegion: true,
              child: Text(
                error,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ),
          ),
        const SizedBox(height: 14),
        FilledButton(
          onPressed: sending ? null : send,
          child: sending
              ? const SizedBox.square(
                  dimension: 20,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('Send'),
        ),
      ],
    ),
  );
}

/// One picture on the whole screen. The letters below swap it in place, which
/// shows small differences better than scrolling.
class _PicturePage extends StatefulWidget {
  const _PicturePage({
    required this.client,
    required this.preview,
    required this.first,
  });
  final DockClient client;
  final ChatPreview preview;
  final int first;

  @override
  State<_PicturePage> createState() => _PicturePageState();
}

class _PicturePageState extends State<_PicturePage> {
  late int index = widget.first;

  @override
  Widget build(BuildContext context) {
    final preview = widget.preview;
    final pictures = [
      for (var i = 0; i < preview.items.length; i++)
        if (preview.items[i].image != null) i,
    ];
    return Scaffold(
      appBar: AppBar(
        title: Text(preview.label(index), overflow: TextOverflow.ellipsis),
      ),
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            Expanded(
              child: InteractiveViewer(
                maxScale: 6,
                child: Center(
                  child: PreviewPicture(
                    key: ValueKey(preview.items[index].image),
                    client: widget.client,
                    id: preview.items[index].image!,
                    label: preview.label(index),
                  ),
                ),
              ),
            ),
            if (pictures.length > 1)
              Padding(
                padding: const EdgeInsets.all(10),
                child: Wrap(
                  spacing: 8,
                  alignment: WrapAlignment.center,
                  children: [
                    for (final i in pictures)
                      ChoiceChip(
                        label: Text(
                          preview.choice ? ChatPreview.letter(i) : '${i + 1}',
                        ),
                        tooltip: preview.label(i),
                        showCheckmark: false,
                        materialTapTargetSize: MaterialTapTargetSize.padded,
                        selected: i == index,
                        onSelected: (_) => setState(() => index = i),
                      ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}
