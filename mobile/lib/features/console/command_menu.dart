import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../dock_client.dart';
import '../../dock_style.dart';
import 'composer_controller.dart';
import 'soft_size.dart';

/// One of the agent's own commands, such as /btw in Claude Code.
class AgentCommand {
  final String name, about, follows;
  const AgentCommand(this.name, this.about, this.follows);
  factory AgentCommand.fromMap(Map map) => AgentCommand(
    '${map['name'] ?? ''}',
    '${map['about'] ?? ''}',
    '${map['follows'] ?? ''}',
  );
}

/// The commands for what is typed after "/". Names that begin with it come
/// first, then names and explanations that have it somewhere.
List<AgentCommand> matchingCommands(List<AgentCommand> all, String typed) {
  final word = typed.toLowerCase();
  int rank(AgentCommand x) => x.name.startsWith(word)
      ? 0
      : x.name.contains(word)
      ? 1
      : word.length > 2 && x.about.toLowerCase().contains(word)
      ? 2
      : 3;
  return [
    for (var place = 0; place < 3; place++)
      ...all.where((x) => rank(x) == place),
  ];
}

/// Opens above the message box while its text is "/" or the beginning of a
/// command. A tap puts the command into the box; sending it stays a step of
/// its own.
class CommandMenu extends StatefulWidget {
  final DockClient client;
  final Map<String, dynamic> session;
  final ComposerController composer;

  /// The height above the message box.
  final double room;
  const CommandMenu({
    super.key,
    required this.client,
    required this.session,
    required this.composer,
    required this.room,
  });

  @override
  State<CommandMenu> createState() => _CommandMenuState();
}

class _CommandMenuState extends State<CommandMenu> {
  static final _start = RegExp(r'^/([\w-]*)$');
  List<AgentCommand> _all = const [];

  /// The console whose commands are here or on their way.
  Object? _asked;

  Object get _console =>
      (widget.session['consoleKey'], widget.session['launchId']);

  Future<void> _load() async {
    final console = _console;
    if (_asked == console || !widget.client.connected) return;
    _asked = console;
    _all = const [];
    try {
      final value = await widget.client.request('console.commands', {
        'id': widget.session['id'],
        'launchId': widget.session['launchId'],
        'consoleKey': widget.session['consoleKey'],
      });
      if (!mounted || _asked != console) return;
      setState(
        () => _all = [
          for (final x in (value as Map)['commands'] as List? ?? const [])
            AgentCommand.fromMap(x as Map),
        ],
      );
    } catch (_) {
      // Typing goes on without the list. The next "/" asks again.
      if (_asked == console) _asked = null;
    }
  }

  void _choose(AgentCommand command) {
    final text = '/${command.name} ';
    widget.composer.editor.value = TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
    widget.composer.edited();
    widget.composer.focus.requestFocus();
  }

  @override
  Widget build(BuildContext context) {
    final start = widget.client.supports('console.commands')
        ? _start.firstMatch(widget.composer.editor.text)
        : null;
    final typed = start?.group(1);
    if (typed != null && _asked != _console) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _load();
      });
    }
    final shown = typed == null || _asked != _console
        ? const <AgentCommand>[]
        : matchingCommands(_all, typed);
    final height = math.min(320.0, widget.room - 8);
    return SoftSize(
      child: shown.isEmpty || height < 48
          ? const SizedBox(width: double.infinity)
          : Container(
              key: const ValueKey('command-menu'),
              margin: const EdgeInsets.fromLTRB(8, 4, 8, 0),
              constraints: BoxConstraints(maxHeight: height),
              child: Material(
                color: const Color(0xff141926),
                borderRadius: BorderRadius.circular(DockRadius.control),
                clipBehavior: Clip.antiAlias,
                child: Semantics(
                  container: true,
                  label: 'Commands',
                  child: ListView.builder(
                    // Another filter starts at the top again.
                    key: ValueKey(typed),
                    shrinkWrap: true,
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    itemCount: shown.length,
                    itemBuilder: (context, index) => _row(shown[index]),
                  ),
                ),
              ),
            ),
    );
  }

  Widget _row(AgentCommand command) => MergeSemantics(
    child: Semantics(
      button: true,
      child: InkWell(
        onTap: () => _choose(command),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 48),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 2,
              children: [
                Text.rich(
                  TextSpan(
                    text: '/${command.name}',
                    style: TextStyle(
                      color: blue,
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                    ),
                    children: [
                      if (command.follows.isNotEmpty)
                        TextSpan(
                          text: '  ${command.follows}',
                          style: const TextStyle(
                            color: muted,
                            fontSize: 13,
                            fontWeight: FontWeight.w400,
                          ),
                        ),
                    ],
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                if (command.about.isNotEmpty)
                  Text(
                    command.about,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 13, height: 1.3),
                  ),
              ],
            ),
          ),
        ),
      ),
    ),
  );
}
