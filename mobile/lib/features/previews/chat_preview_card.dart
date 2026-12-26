import 'dart:async';

import 'package:flutter/material.dart';

import '../../dock_client.dart';
import '../../dock_style.dart';
import 'chat_preview.dart';
import 'chat_preview_page.dart';
import 'preview_picture.dart';

/// The newest open preview of a console, above the message box.
class ChatPreviewCard extends StatelessWidget {
  const ChatPreviewCard({
    super.key,
    required this.client,
    required this.session,
    required this.run,
  });

  final DockClient client;
  final Map<String, dynamic> session;
  final Future<void> Function(Future<dynamic> Function()) run;

  @override
  Widget build(BuildContext context) {
    final preview = ChatPreview.ofChat(
      client,
      session['consoleKey'],
    ).where((x) => x.open).firstOrNull;
    if (preview == null || !client.connected) return const SizedBox.shrink();
    final letters = [
      for (var i = 0; i < preview.items.length; i++) ChatPreview.letter(i),
    ];
    final action = !preview.choice
        ? 'View'
        : 'Choose ${letters.sublist(0, letters.length - 1).join(', ')} or ${letters.last}';
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 6, 10, 0),
      child: Material(
        color: const Color(0xff11131e),
        borderRadius: BorderRadius.circular(DockRadius.control),
        clipBehavior: Clip.antiAlias,
        child: Row(
          children: [
            Expanded(
              child: Semantics(
                button: true,
                label: '${preview.question} $action',
                excludeSemantics: true,
                onTap: () => showChatPreview(context, client, preview.id),
                child: InkWell(
                  key: const ValueKey('chat-preview'),
                  onTap: () => showChatPreview(context, client, preview.id),
                  child: Padding(
                    padding: const EdgeInsets.all(10),
                    child: Row(
                      children: [
                        for (final (index, item)
                            in preview.items.take(3).indexed)
                          if (item.image != null || preview.choice)
                            Padding(
                              padding: const EdgeInsets.only(right: 6),
                              child: _thumb(preview, index),
                            ),
                        const SizedBox(width: 4),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                preview.question,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                              ),
                              const SizedBox(height: 2),
                              Text(
                                action,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  color: pink,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
            IconButton(
              tooltip: 'Close preview',
              onPressed: () => unawaited(
                run(
                  () => client.request('previews.close', {'id': preview.id}),
                ),
              ),
              icon: const Icon(Icons.close, color: muted),
            ),
          ],
        ),
      ),
    );
  }

  Widget _thumb(ChatPreview preview, int index) {
    final image = preview.items[index].image;
    return ClipRRect(
      borderRadius: BorderRadius.circular(DockRadius.small),
      child: Container(
        width: 40,
        height: 48,
        color: const Color(0xff1c1f2e),
        alignment: Alignment.center,
        child: image == null
            ? Text(
                ChatPreview.letter(index),
                textScaler: TextScaler.noScaling,
                style: const TextStyle(fontWeight: FontWeight.w600),
              )
            : SizedBox.expand(
                child: PreviewPicture(
                  key: ValueKey(image),
                  client: client,
                  id: image,
                  label: '',
                  small: true,
                  fit: BoxFit.cover,
                ),
              ),
      ),
    );
  }
}
