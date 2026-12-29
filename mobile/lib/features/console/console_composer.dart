import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../agent_selection.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import '../../state_models.dart';
import 'attachment_controller.dart';
import 'composer_controller.dart';
import 'model_controls.dart';
import 'skills_sheet.dart';
import 'soft_size.dart';
import '../goals/goal.dart';
import '../goals/goal_button.dart';

/// The reply box below a console: message controls,
/// latest-image shortcut, notices and the message field.
class ConsoleChatPanel extends StatelessWidget {
  const ConsoleChatPanel({
    super.key,
    required this.client,
    required this.session,
    required this.composer,
    required this.attachments,
    required this.chatShown,
    required this.showModel,
    required this.onLiveControls,
    required this.onTerminalKeys,
    required this.onAttach,
    required this.onAttachRecent,
    required this.onSend,
    required this.onDictate,
  });

  final DockClient client;
  final Map<String, dynamic> session;
  final ComposerController composer;
  final AttachmentController attachments;

  /// The chat has the message that was sent, so this needs no copy of it.
  final bool chatShown;

  /// The model has its own row in the box, see [showsModelRow].
  final bool showModel;
  final ValueChanged<String> onLiveControls;
  final VoidCallback onTerminalKeys;

  /// `files` or `image`.
  final ValueChanged<String> onAttach;

  /// Attaches the latest accessible phone image.
  final VoidCallback onAttachRecent;
  final VoidCallback onSend, onDictate;

  @override
  Widget build(BuildContext context) {
    final c = client;
    final typed = Session.fromJson(session);
    final sending = composer.sending || composer.dictating;
    final steering = typed.consoleCapabilities?['steering'] == true;
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (composer.draftKey case final key? when !chatShown)
          if (c.drafts.lastSent(key).isNotEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Row(
                children: [
                  const Text('Sent'),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      c.drafts.lastSent(key),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  IconButton(
                    tooltip: 'View sent message',
                    icon: const Icon(Icons.expand_more),
                    onPressed: () => showDialog<void>(
                      context: context,
                      builder: (context) => AlertDialog(
                        title: const Text('Sent message'),
                        content: SingleChildScrollView(
                          child: SelectableText(c.drafts.lastSent(key)),
                        ),
                        actions: [
                          TextButton(
                            onPressed: () => Navigator.pop(context),
                            child: const Text('Close'),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
        if (c.inputError.isNotEmpty || c.drafts.error.isNotEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Text(
              c.inputError.isNotEmpty ? c.inputError : c.drafts.error,
              style: TextStyle(color: pink, fontSize: 12),
            ),
          ),
        if (typed.taskId != null && typed.steeringState != null)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Text(
              '${typed.steeringState}',
              style: const TextStyle(fontSize: 12),
            ),
          ),
        if (typed.taskId != null && !steering)
          const Padding(
            padding: EdgeInsets.symmetric(horizontal: 16),
            child: Text(
              'Steering unavailable for this CLI',
              style: TextStyle(fontSize: 12),
            ),
          ),
        _ComposerField(
          session: typed,
          composer: composer,
          client: c,
          sessionMap: session,
          showModel: showModel,
          onLiveControls: onLiveControls,
          onTerminalKeys: c.connected && !sending && typed.taskId == null
              ? onTerminalKeys
              : null,
          attachEnabled:
              c.connected &&
              !sending &&
              !attachments.attaching &&
              typed.taskId == null,
          onAttach: onAttach,
          attachments: attachments,
          onAttachRecent: onAttachRecent,
          onDictate: !sending && c.connected ? onDictate : null,
          onSend:
              c.connected &&
                  !sending &&
                  !typed.switching &&
                  composer.editor.text.trim().isNotEmpty &&
                  (typed.taskId == null || steering)
              ? onSend
              : null,
        ),
      ],
    );
  }
}

/// Whether the PC can apply a model or effort change to this console by
/// resuming it (switchMethod 'resume' or 'model'); older PCs omit the field.
bool _canSwitchModel(Map<String, dynamic> session) {
  final provider = (session['provider'] as String).toLowerCase();
  final method =
      session['switchMethod'] as String? ??
      (['claude', 'codex'].contains(provider) ? 'resume' : 'none');
  return ['resume', 'model'].contains(method) && session['taskId'] == null;
}

/// The command that opens the agent's own list of models in its terminal, for
/// an agent whose model this version of the PC cannot change.
String? modelCommand(Map<String, dynamic> session) =>
    !_canSwitchModel(session) &&
        session['provider'] == 'antigravity' &&
        session['purpose'] == 'agent' &&
        session['taskId'] == null
    ? '/model'
    : null;

bool canChangeModel(Map<String, dynamic> session) =>
    _canSwitchModel(session) || modelCommand(session) != null;

/// Whether the message box has a row for the model, or for the effort alone. Without height to spare,
/// such as on its side or on a small phone with the keyboard open, the model
/// stays under "+". Ask above the Scaffold: below it the keyboard is unknown.
bool showsModelRow(BuildContext context, Map<String, dynamic> session) =>
    (canChangeModel(session) || openEfforts(session).length > 1) &&
    MediaQuery.sizeOf(context).height -
            MediaQuery.viewInsetsOf(context).bottom >=
        480;

/// One rounded field, like a messenger: a + button at the bottom left opens
/// attachments, terminal keys, dictation and model controls; the text grows to
/// four lines; the right side shows the microphone until something is typed,
/// then the send button.
class _ComposerField extends StatelessWidget {
  const _ComposerField({
    required this.session,
    required this.sessionMap,
    required this.showModel,
    required this.client,
    required this.composer,
    required this.attachEnabled,
    required this.onAttach,
    required this.onSend,
    required this.onTerminalKeys,
    required this.onLiveControls,
    required this.attachments,
    required this.onAttachRecent,
    required this.onDictate,
  });
  final Session session;
  final Map<String, dynamic> sessionMap;
  final DockClient client;
  final ComposerController composer;
  final bool showModel, attachEnabled;
  final ValueChanged<String> onAttach, onLiveControls;
  final VoidCallback? onSend, onTerminalKeys, onDictate;
  final VoidCallback onAttachRecent;
  final AttachmentController attachments;

  String get _modelText {
    final selection = client.agentSelection(sessionMap['id'] as String);
    return [
      selection.model == null ? 'Choose model' : modelLabel(selection.model!),
      if (selection.effort != null) effortLabel(selection.effort!),
    ].join(' ');
  }

  /// The model the chat uses, and its effort. A new start has a new state.
  Widget _modelButton() => ModelControls(
    key: ValueKey((sessionMap['id'], sessionMap['launchId'])),
    client: client,
    session: sessionMap,
    box: composer.box,
    message: composer.editor,
    showsModel: canChangeModel(sessionMap),
    onModel: client.connected && !composer.sending && !composer.dictating
        ? () => onLiveControls('Model')
        : null,
  );

  Future<void> _more(BuildContext context) async {
    final local = session.remote == null;
    final thumbnail = attachments.latestImage?['thumbnail'];
    final modelEnabled =
        client.connected && !composer.sending && !composer.dictating;
    final planText = composer.editor.text.trim();
    final canPlan =
        local &&
        session.taskId == null &&
        (client.state['capabilities'] as List? ?? const []).contains(
          'tasks.plan',
        );
    final canSkills =
        local &&
        session.purpose == 'agent' &&
        (client.state['capabilities'] as List? ?? const []).contains(
          'console.skills',
        );
    final choice = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (context) {
        ListTile item(
          String value,
          Widget icon,
          String title, {
          bool enabled = true,
          Key? key,
          String? subtitle,
        }) => ListTile(
          key: key,
          leading: icon,
          iconColor: blue,
          title: Text(title),
          subtitle: subtitle == null ? null : Text(subtitle),
          enabled: enabled,
          onTap: () => Navigator.pop(context, value),
        );
        return SafeArea(
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (local && attachments.supported)
                  item(
                    'latest',
                    thumbnail is Uint8List
                        ? ClipRRect(
                            borderRadius: BorderRadius.circular(
                              DockRadius.small,
                            ),
                            child: Image.memory(
                              thumbnail,
                              width: 40,
                              height: 40,
                              fit: BoxFit.cover,
                              gaplessPlayback: true,
                              errorBuilder: (_, _, _) =>
                                  const Icon(Icons.image_outlined),
                            ),
                          )
                        : const Icon(Icons.image_outlined),
                    'Latest phone image',
                    enabled: attachEnabled,
                    key: const ValueKey('latest-image'),
                  ),
                if (local)
                  item(
                    'image',
                    const Icon(Icons.add_photo_alternate_outlined),
                    'Image',
                    enabled: attachEnabled,
                  ),
                item(
                  'files',
                  const Icon(Icons.attach_file),
                  'Files',
                  enabled: attachEnabled,
                ),
                if (canSkills)
                  item(
                    'skills',
                    const Icon(Icons.menu_book_outlined),
                    'Skills and tools',
                    enabled: client.connected,
                    key: const ValueKey('composer-skills'),
                  ),
                item(
                  'keys',
                  const Icon(Icons.keyboard_alt_outlined),
                  'Terminal keys',
                  enabled: onTerminalKeys != null,
                ),
                item(
                  'dictate',
                  const Icon(Icons.mic_none),
                  'Dictate',
                  enabled: onDictate != null,
                ),
                if (canPlan)
                  item(
                    'plan',
                    const Icon(Icons.account_tree_outlined),
                    'Plan this',
                    enabled: planText.isNotEmpty && modelEnabled,
                    subtitle: planText.isEmpty
                        ? 'Type what you want done first'
                        : 'Split into tasks you approve in Tasks',
                    key: const ValueKey('composer-plan'),
                  ),
                if (canChangeModel(sessionMap) && !showModel)
                  item(
                    'model',
                    const Icon(Icons.tune),
                    'Model and effort',
                    enabled: modelEnabled,
                    subtitle: _modelText,
                  ),
              ],
            ),
          ),
        );
      },
    );
    switch (choice) {
      case 'latest':
        onAttachRecent();
      case 'image' || 'files':
        onAttach(choice!);
      case 'keys':
        onTerminalKeys?.call();
      case 'dictate':
        onDictate?.call();
      case 'model':
        onLiveControls('Model');
      case 'plan':
        if (context.mounted) await _plan(context, planText);
      case 'skills':
        if (!context.mounted) return;
        final text = await showSkillsSheet(context, client, sessionMap);
        if (text != null) _insert(text);
    }
  }

  /// Puts a skill or tool request at the start of the draft, ready to finish.
  void _insert(String text) {
    final editor = composer.editor, current = editor.text;
    final next = current.startsWith(text) ? current : text + current.trimLeft();
    editor.value = TextEditingValue(
      text: next,
      selection: TextSelection.collapsed(offset: next.length),
    );
    composer.focus.requestFocus();
  }

  /// Plan mode: the PC splits the message into tasks with this console's
  /// account, and the plan waits in Tasks for approval.
  Future<void> _plan(BuildContext context, String text) async {
    final messenger = ScaffoldMessenger.of(context);
    try {
      await client.request('tasks.plan', {
        'consoleId': sessionMap['id'],
        'text': text,
      });
      if (composer.editor.text.trim() == text) composer.editor.clear();
      messenger.showSnackBar(
        const SnackBar(content: Text('Planning. Approve the plan in Tasks.')),
      );
    } catch (error) {
      messenger.showSnackBar(
        SnackBar(content: Text('$error'.replaceFirst('Bad state: ', ''))),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final still = MediaQuery.disableAnimationsOf(context);
    final showSend = composer.sending || composer.editor.text.trim().isNotEmpty;
    final field = TextField(
      key: composer.field,
      controller: composer.editor,
      scrollController: composer.scroll,
      focusNode: composer.focus,
      onChanged: (_) => composer.edited(),
      minLines: 1,
      maxLines: 4,
      style: const TextStyle(fontSize: 16, height: 1.4),
      textInputAction: TextInputAction.newline,
      autocorrect: false,
      enableSuggestions: false,
      decoration: InputDecoration(
        hintText: session.taskId != null
            ? 'Worker message'
            : composer.asksGoal
            ? 'What should be finished?'
            : composer.answers != null
            ? 'Your own answer'
            : 'Message',
        hintMaxLines: 1,
        isDense: true,
        contentPadding: const EdgeInsets.symmetric(vertical: 10),
        filled: false,
        border: InputBorder.none,
        enabledBorder: InputBorder.none,
        focusedBorder: InputBorder.none,
      ),
    );
    return Padding(
      padding: const EdgeInsets.fromLTRB(8, 4, 8, 8),
      child: IconButtonTheme(
        data: IconButtonThemeData(
          style: IconButton.styleFrom(
            minimumSize: const Size(40, 40),
            maximumSize: const Size(40, 40),
            padding: EdgeInsets.zero,
            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
            foregroundColor: blue,
          ),
        ),
        child: ListenableBuilder(
          listenable: composer.focus,
          builder: (context, _) => CompositedTransformTarget(
            link: composer.box,
            child: AnimatedContainer(
              key: const ValueKey('reply-box'),
              duration: still
                  ? Duration.zero
                  : const Duration(milliseconds: 180),
              padding: const EdgeInsets.all(4),
              decoration: BoxDecoration(
                color: theme.colorScheme.surfaceContainerHigh,
                borderRadius: BorderRadius.circular(DockRadius.control),
                border: Border.all(
                  color: composer.focus.hasFocus ? blue : theme.dividerColor,
                ),
              ),
              child: SoftSize(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (showModel)
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 8),
                        child: field,
                      ),
                    Row(
                      crossAxisAlignment: showModel
                          ? CrossAxisAlignment.center
                          : CrossAxisAlignment.end,
                      children: [
                        IconButton(
                          key: const ValueKey('composer-more'),
                          tooltip: 'More actions',
                          onPressed: () => _more(context),
                          icon: const Icon(Icons.add_circle_outline),
                        ),
                        const SizedBox(width: 4),
                        Expanded(
                          child: showModel
                              ? Align(
                                  alignment: AlignmentDirectional.centerStart,
                                  child: _modelButton(),
                                )
                              : field,
                        ),
                        const SizedBox(width: 4),
                        if (Goal.canAsk(client, sessionMap))
                          GoalButton(
                            client: client,
                            session: sessionMap,
                            composer: composer,
                          ),
                        // Back hides the phone keyboard but keeps the field focused;
                        // offer it again, otherwise offer the terminal keyboard.
                        if (composer.focus.hasFocus &&
                            MediaQuery.viewInsetsOf(context).bottom == 0)
                          IconButton(
                            key: const ValueKey('composer-show-keyboard'),
                            tooltip: 'Show keyboard',
                            onPressed: () => SystemChannels.textInput
                                .invokeMethod<void>('TextInput.show')
                                .catchError((_) {}),
                            icon: const Icon(Icons.keyboard_outlined),
                          )
                        else
                          IconButton(
                            key: const ValueKey('composer-terminal-keyboard'),
                            focusNode: composer.keyboardButton,
                            tooltip: 'Terminal keyboard',
                            onPressed: onTerminalKeys,
                            icon: const Icon(Icons.keyboard_alt_outlined),
                          ),
                        AnimatedSwitcher(
                          duration: still
                              ? Duration.zero
                              : const Duration(milliseconds: 160),
                          transitionBuilder: (child, animation) =>
                              FadeTransition(
                                opacity: animation,
                                child: ScaleTransition(
                                  scale: animation,
                                  child: child,
                                ),
                              ),
                          child: showSend
                              ? SizedBox(
                                  key: const ValueKey('composer-send'),
                                  width: 48,
                                  height: 40,
                                  child: Center(
                                    child: DockSendButton(
                                      compact: true,
                                      onPressed: onSend,
                                      sending: composer.sending,
                                    ),
                                  ),
                                )
                              : IconButton(
                                  key: const ValueKey('composer-dictate'),
                                  tooltip: 'Dictate',
                                  onPressed: onDictate,
                                  icon: Icon(
                                    composer.dictating
                                        ? Icons.mic
                                        : Icons.mic_none,
                                  ),
                                ),
                        ),
                      ],
                    ),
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
