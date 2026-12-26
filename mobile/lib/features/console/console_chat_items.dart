import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../dock_style.dart';

const _mono = TextStyle(fontFamily: 'monospace', fontSize: 13, height: 1.4);

/// A message the user sent, right-aligned with an image count.
class ChatUserMessage extends StatelessWidget {
  const ChatUserMessage({super.key, required this.item});
  final Map<String, dynamic> item;

  @override
  Widget build(BuildContext context) {
    final images = item['images'] as int? ?? 0;
    return Align(
      alignment: Alignment.centerRight,
      child: FractionallySizedBox(
        widthFactor: .86,
        alignment: Alignment.centerRight,
        child: Align(
          alignment: Alignment.centerRight,
          child: DecoratedBox(
            decoration: BoxDecoration(
              color: blue.withValues(alpha: .2),
              borderRadius: BorderRadius.circular(DockRadius.control),
            ),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  SelectableText(
                    item['text'] as String? ?? '',
                    style: const TextStyle(color: consoleText, fontSize: 15),
                  ),
                  if (images > 0)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(
                        images == 1 ? '1 image' : '$images images',
                        style: const TextStyle(color: muted, fontSize: 13),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The agent's reply, rendered as Markdown.
class ChatAgentMessage extends StatelessWidget {
  const ChatAgentMessage({super.key, required this.item});
  final Map<String, dynamic> item;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final body = theme.textTheme.bodyMedium!.copyWith(
      color: consoleText,
      fontSize: 15,
      height: 1.45,
    );
    return MarkdownBody(
      data: item['text'] as String? ?? '',
      selectable: true,
      onTapLink: (_, href, _) {
        final uri = Uri.tryParse(href ?? '');
        if (uri != null && ['http', 'https'].contains(uri.scheme)) {
          unawaited(launchUrl(uri, mode: LaunchMode.externalApplication));
        }
      },
      styleSheet: MarkdownStyleSheet.fromTheme(theme).copyWith(
        p: body,
        listBullet: body,
        a: body.copyWith(color: blue, decoration: TextDecoration.underline),
        code: _mono.copyWith(
          color: consoleText,
          backgroundColor: const Color(0x33ffffff),
        ),
        codeblockDecoration: BoxDecoration(
          color: const Color(0x22ffffff),
          borderRadius: BorderRadius.circular(DockRadius.small),
        ),
        blockquoteDecoration: BoxDecoration(
          color: const Color(0x14ffffff),
          borderRadius: BorderRadius.circular(DockRadius.small),
        ),
        h1: body.copyWith(fontSize: 19, fontWeight: FontWeight.w600),
        h2: body.copyWith(fontSize: 17, fontWeight: FontWeight.w600),
        h3: body.copyWith(fontWeight: FontWeight.w600),
        strong: const TextStyle(fontWeight: FontWeight.w600),
        tableBody: body.copyWith(fontSize: 13),
        tableHead: body.copyWith(fontSize: 13, fontWeight: FontWeight.w600),
      ),
    );
  }
}

/// One tool call: status, tool and target on one line; tap for details.
class ChatToolRow extends StatelessWidget {
  const ChatToolRow({
    super.key,
    required this.item,
    required this.open,
    required this.onToggle,
    this.onPreview,
  });
  final Map<String, dynamic> item;
  final bool open;
  final VoidCallback onToggle;

  /// Set for a row that leads to pictures or ideas.
  final VoidCallback? onPreview;

  @override
  Widget build(BuildContext context) {
    final status = item['status'] as String? ?? 'done';
    final detail = item['detail'] as String? ?? '';
    final output = item['output'] as String? ?? '';
    final expandable = detail.isNotEmpty || output.isNotEmpty;
    final still = MediaQuery.disableAnimationsOf(context);
    final motion = still ? Duration.zero : const Duration(milliseconds: 180);
    final statusIcon = switch (status) {
      // Reduced motion shows a still mark in place of the spinner.
      'running' when still => Icon(
        Icons.pending_outlined,
        size: 18,
        color: blue,
      ),
      'running' => SizedBox.square(
        dimension: 16,
        child: CircularProgressIndicator(strokeWidth: 2, color: blue),
      ),
      'error' => const Icon(
        Icons.error_outline,
        size: 18,
        color: Color(0xffff8a8a),
      ),
      _ => Icon(
        onPreview == null ? Icons.check : Icons.image_outlined,
        size: 18,
        color: onPreview == null ? muted : blue,
      ),
    };
    final label =
        '${item['name']}, ${item['summary']}, ${status == 'running'
            ? 'running'
            : status == 'error'
            ? 'failed'
            : 'done'}';
    final details = !open
        ? const SizedBox(width: double.infinity)
        : Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (detail.isNotEmpty) ChatCode(text: detail),
                if (detail.isNotEmpty && output.isNotEmpty)
                  const SizedBox(height: 8),
                if (output.isNotEmpty) ChatCode(text: output, quiet: true),
              ],
            ),
          );
    return DecoratedBox(
      decoration: BoxDecoration(
        color: const Color(0x14ffffff),
        borderRadius: BorderRadius.circular(DockRadius.control),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            button: expandable || onPreview != null,
            expanded: expandable ? open : null,
            label: label,
            excludeSemantics: true,
            child: InkWell(
              borderRadius: BorderRadius.circular(DockRadius.control),
              onTap: onPreview ?? (expandable ? onToggle : null),
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 44),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  child: Row(
                    children: [
                      SizedBox(width: 20, child: Center(child: statusIcon)),
                      const SizedBox(width: 10),
                      Text(
                        item['name'] as String? ?? 'Tool',
                        style: const TextStyle(
                          color: consoleText,
                          fontWeight: FontWeight.w600,
                          fontSize: 14,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          item['summary'] as String? ?? '',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(color: muted, fontSize: 14),
                        ),
                      ),
                      if (expandable)
                        AnimatedRotation(
                          turns: open ? .5 : 0,
                          duration: motion,
                          child: const Icon(
                            Icons.expand_more,
                            color: muted,
                            size: 20,
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          // AnimatedSize cannot run with zero duration; reduced motion
          // shows the details at once.
          if (still)
            details
          else
            AnimatedSize(
              duration: motion,
              alignment: Alignment.topCenter,
              child: details,
            ),
        ],
      ),
    );
  }
}

/// Monospace block. Diff lines are tinted when the block is not output.
class ChatCode extends StatelessWidget {
  const ChatCode({super.key, required this.text, this.quiet = false});
  final String text;
  final bool quiet;

  @override
  Widget build(BuildContext context) {
    final lines = text.split('\n');
    final diff =
        !quiet &&
        lines.any((x) => x.startsWith('+')) &&
        lines.any((x) => x.startsWith('-'));
    return DecoratedBox(
      decoration: BoxDecoration(
        color: const Color(0x33000000),
        borderRadius: BorderRadius.circular(DockRadius.small),
      ),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.all(10),
        child: SelectableText.rich(
          TextSpan(
            children: [
              for (final (index, line) in lines.indexed)
                TextSpan(
                  text: index == lines.length - 1 ? line : '$line\n',
                  style: _mono.copyWith(
                    color: quiet
                        ? muted
                        : diff &&
                              line.startsWith('+') &&
                              !line.startsWith('+++')
                        ? const Color(0xff8fe3a5)
                        : diff &&
                              line.startsWith('-') &&
                              !line.startsWith('---')
                        ? const Color(0xffff9a9a)
                        : consoleText,
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
