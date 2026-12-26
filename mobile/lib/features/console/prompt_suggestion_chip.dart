import 'package:flutter/material.dart';
import 'package:xterm/xterm.dart';

import '../../agent_dialog_parser.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import '../../prompt_suggestion.dart';
import 'composer_controller.dart';

/// Claude's suggested next prompt, above the message box. Tap sends it, as
/// Tab then Enter would on the PC; long press puts it in the message box to
/// edit first. Hidden while a draft, a dialog or a worker console is showing.
class PromptSuggestionChip extends StatefulWidget {
  const PromptSuggestionChip({
    super.key,
    required this.client,
    required this.composer,
    required this.run,
  });

  final DockClient client;
  final ComposerController composer;
  final Future<void> Function(Future<dynamic> Function() action) run;

  @override
  State<PromptSuggestionChip> createState() => _PromptSuggestionChipState();
}

class _PromptSuggestionChipState extends State<PromptSuggestionChip> {
  DockClient get c => widget.client;
  Terminal? terminal;
  bool sending = false;

  @override
  void initState() {
    super.initState();
    c.addListener(changed);
    widget.composer.addListener(changed);
    listen();
  }

  void listen() {
    final next = c.screens[c.selected]?.terminal;
    if (next == terminal) return;
    terminal?.removeListener(changed);
    terminal = next;
    terminal?.addListener(changed);
  }

  void changed() {
    if (!mounted) return;
    listen();
    setState(() {});
  }

  @override
  void dispose() {
    c.removeListener(changed);
    widget.composer.removeListener(changed);
    terminal?.removeListener(changed);
    super.dispose();
  }

  String? get suggestion {
    final session = c.selectedSession;
    final screen = terminal;
    if (!c.connected ||
        session == null ||
        session.taskId != null ||
        screen == null ||
        widget.composer.editor.text.isNotEmpty ||
        widget.composer.sending) {
      return null;
    }
    final provider = session.provider.toLowerCase();
    if (activeAgentDialog(screen, provider) != null) {
      return null;
    }
    return promptSuggestion(screen, provider);
  }

  Future<void> send(String text) async {
    if (sending) return;
    setState(() => sending = true);
    final key = widget.composer.draftKey;
    await widget.run(() async {
      await c.submit(text);
      if (key != null) c.drafts.recordSent(key, text);
    });
    if (mounted) setState(() => sending = false);
  }

  void edit(String text) {
    final composer = widget.composer;
    composer.editor.value = TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
    composer.edited();
    composer.focus.requestFocus();
  }

  @override
  Widget build(BuildContext context) {
    final text = suggestion;
    if (text == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 6, 12, 0),
      child: Semantics(
        button: true,
        label: 'Send suggested prompt: $text',
        hint: 'Long press to edit it first',
        excludeSemantics: true,
        onTap: sending ? null : () => send(text),
        onLongPress: () => edit(text),
        child: Material(
          color: blue.withValues(alpha: .10),
          shape: dockShape(
            side: BorderSide(color: blue.withValues(alpha: .45)),
          ),
          child: InkWell(
            key: const ValueKey('prompt-suggestion'),
            borderRadius: BorderRadius.circular(DockRadius.control),
            onTap: sending ? null : () => send(text),
            onLongPress: () => edit(text),
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 44),
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 8,
                ),
                child: Row(
                  children: [
                    Icon(Icons.auto_awesome_outlined, size: 18, color: blue),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        text,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    const SizedBox(width: 8),
                    sending
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : Icon(Icons.send, size: 18, color: pink),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
