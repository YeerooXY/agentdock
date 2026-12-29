import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../dock_style.dart';

const _mono = TextStyle(fontFamily: 'monospace', fontSize: 13, height: 1.4);
const _codePadding = 10.0;

/// Says its own text to a screen reader. Android drops the words of anything
/// that shares its place with a text to select.
class _Apart extends StatelessWidget {
  const _Apart({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) =>
      Semantics(container: true, child: child);
}

/// A message the user sent, right-aligned with an image count. One that is
/// [waiting] has not reached the conversation.
class ChatUserMessage extends StatelessWidget {
  const ChatUserMessage({super.key, required this.item, this.waiting = false});
  final Map<String, dynamic> item;
  final bool waiting;

  @override
  Widget build(BuildContext context) {
    final images = item['images'] as int? ?? 0;
    final bubble = DecoratedBox(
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
                child: _Apart(
                  child: Text(
                    images == 1 ? '1 image' : '$images images',
                    style: const TextStyle(color: muted, fontSize: 13),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
    return Align(
      alignment: Alignment.centerRight,
      child: FractionallySizedBox(
        widthFactor: .86,
        alignment: Alignment.centerRight,
        child: Align(
          alignment: Alignment.centerRight,
          // The clock stands beside the message, so that nothing moves when it
          // goes away.
          child: !waiting
              ? bubble
              : Stack(
                  clipBehavior: Clip.none,
                  children: [
                    Opacity(opacity: .6, child: bubble),
                    const Positioned(
                      left: -24,
                      bottom: 12,
                      child: _Apart(
                        child: Icon(
                          Icons.schedule,
                          size: 16,
                          color: muted,
                          semanticLabel: 'Not read yet',
                        ),
                      ),
                    ),
                  ],
                ),
        ),
      ),
    );
  }
}

/// The agent's reply, rendered as Markdown. Its thoughts have a quieter [color].
class ChatAgentMessage extends StatelessWidget {
  const ChatAgentMessage({
    super.key,
    required this.item,
    this.color = consoleText,
  });
  final Map<String, dynamic> item;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final body = theme.textTheme.bodyMedium!.copyWith(
      color: color,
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
          color: color,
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

/// Monospace block. Diff lines are tinted when the block is not output.
class ChatCode extends StatelessWidget {
  const ChatCode({
    super.key,
    required this.text,
    this.quiet = false,
    this.wrap = false,
    this.maxLines,
  });
  final String text;
  final bool quiet;

  /// Long lines go on in the next row, up to [maxLines] rows. Without it they
  /// scroll sideways.
  final bool wrap;
  final int? maxLines;

  /// Whether [text] needs more than [lines] rows in a wrapping block of this
  /// [width].
  static bool exceeds(
    BuildContext context,
    String text,
    double width,
    int lines,
  ) {
    final painter = TextPainter(
      text: TextSpan(
        text: text,
        style: DefaultTextStyle.of(context).style.merge(_mono),
      ),
      textDirection: Directionality.of(context),
      textScaler: MediaQuery.textScalerOf(context),
      maxLines: lines,
    )..layout(maxWidth: width - 2 * _codePadding);
    final exceeded = painter.didExceedMaxLines;
    painter.dispose();
    return exceeded;
  }

  @override
  Widget build(BuildContext context) {
    final lines = text.split('\n');
    final diff =
        !quiet &&
        lines.any((x) => x.startsWith('+')) &&
        lines.any((x) => x.startsWith('-'));
    final content = TextSpan(
      children: [
        for (final (index, line) in lines.indexed)
          TextSpan(
            text: index == lines.length - 1 ? line : '$line\n',
            style: _mono.copyWith(
              color: quiet
                  ? muted
                  : diff && line.startsWith('+') && !line.startsWith('+++')
                  ? const Color(0xff8fe3a5)
                  : diff && line.startsWith('-') && !line.startsWith('---')
                  ? const Color(0xffff9a9a)
                  : consoleText,
            ),
          ),
      ],
    );
    return DecoratedBox(
      decoration: BoxDecoration(
        color: const Color(0x33000000),
        borderRadius: BorderRadius.circular(DockRadius.small),
      ),
      child: wrap
          ? Padding(
              padding: const EdgeInsets.all(_codePadding),
              child: Text.rich(
                content,
                maxLines: maxLines,
                overflow: maxLines == null ? null : TextOverflow.ellipsis,
              ),
            )
          : SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.all(_codePadding),
              child: SelectableText.rich(content),
            ),
    );
  }
}
