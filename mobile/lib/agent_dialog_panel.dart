import 'dart:async';

import 'package:flutter/material.dart';
import 'package:xterm/xterm.dart';

import 'action_row.dart';
import 'agent_dialog_parser.dart';
import 'agent_dialog_choice.dart';
import 'agent_question.dart';
import 'dock_client.dart';
import 'dock_style.dart';
import 'features/console/console_chat_items.dart' show ChatCode;

/// Tappable choices for a dialog the CLI is showing, such as a question, a
/// permission request or a trust prompt.
///
/// Opening the panel sends nothing. A tap moves the CLI's own selector one row
/// at a time, waits for the screen to confirm each move, then presses Enter.
/// Every step stops if the connection, console or dialog changes, and nothing
/// is replayed. Only the person tapping chooses; Paddock never picks a default.
class AgentDialogPanel extends StatefulWidget {
  final DockClient client;

  /// Opens Terminal keys.
  final VoidCallback? onTerminalKeys;

  /// Focuses the message box after a free-text row is selected, so the answer
  /// is typed there and sent with Enter. Falls back to [onTerminalKeys].
  final VoidCallback? onTypeAnswer;
  const AgentDialogPanel({
    super.key,
    required this.client,
    this.onTerminalKeys,
    this.onTypeAnswer,
  });

  @override
  State<AgentDialogPanel> createState() => _AgentDialogPanelState();
}

class _AgentDialogPanelState extends State<AgentDialogPanel> {
  DockClient get c => widget.client;
  Terminal? terminal;
  bool busy = false;
  String error = '';
  AgentDialog? _shown;

  /// A new one for each question, which starts at its top.
  Key _place = UniqueKey();
  final _scroll = ScrollController();

  final _record = AgentQuestionReader();

  /// The dialog whose full question was asked for, so one dialog asks once.
  AgentDialog? _asked;
  int _asks = 0;

  /// What a permission question is about: the ID the PC gave the question, and
  /// the command, file or plan. The text is null until the PC answers and empty
  /// when it has none. Two questions can look the same in a small console, so
  /// it counts only for its own ID.
  ({String id, String? text})? _request;
  String get _requestId => '${session['request'] ?? ''}';
  Timer? _askAgain, _gone;

  Map get session =>
      c.sessions.where((s) => s['id'] == c.selected).firstOrNull ?? {};
  String get provider => '${session['provider']}'.toLowerCase();

  AgentDialog? get dialog {
    if (!c.connected || session['taskId'] != null || terminal == null) {
      return null;
    }
    return _read();
  }

  AgentDialog? _read() {
    final seen = activeAgentDialog(terminal!, provider);
    return seen == null ? null : _record.complete(seen);
  }

  /// Asks the PC for the question behind [seen]. Claude writes its record
  /// around the same time it draws the dialog, so an empty answer is retried.
  Future<void> _ask(AgentDialog? seen) async {
    if (seen == null) {
      // A redraw can blank the dialog for a moment. Forget it only once gone.
      if (_asked != null && !(_gone?.isActive ?? false)) {
        _gone = Timer(const Duration(milliseconds: 1500), _forget);
      }
      return;
    }
    _gone?.cancel();
    final request = _requestId, known = request == (_request?.id ?? '');
    if (known && (_asked?.sameAs(seen) ?? false)) return;
    // The next of several questions came with the first.
    if (known && !identical(_record.complete(seen), seen)) return;
    _askAgain?.cancel();
    _asks = 0;
    _asked = seen;
    if (!known) {
      _request = request.isEmpty ? null : (id: request, text: null);
      if (_request != null) _place = UniqueKey();
    }
    if (session['chat'] != true || !c.supports('console.question')) {
      if (_request != null) _request = (id: request, text: '');
      return;
    }
    // Only a question has a row for a typed answer, which may be hidden.
    if (_request?.text != null ||
        _request == null &&
            !seen.partial &&
            !seen.options.any((o) => o.needsText)) {
      return;
    }
    await _fetch();
  }

  void _forget() {
    _askAgain?.cancel();
    _gone?.cancel();
    _asked = null;
    _request = null;
    _record.clear();
  }

  Future<void> _fetch() async {
    final id = c.selected, asked = _asked, wanted = _request?.id;
    try {
      final value = await c.request('console.question', {
        'id': id,
        'launchId': session['launchId'],
      });
      if (!mounted || id != c.selected || asked != _asked) return;
      final found = AgentQuestion.parse(value is Map ? value['questions'] : 0);
      final call = value is Map ? value['request'] : null;
      if (wanted != null && call is Map && call['id'] == wanted) {
        setState(() => _request = (id: wanted, text: '${call['text']}'));
      } else if (found.isNotEmpty) {
        setState(() => _record.questions = found);
      } else if (++_asks < 4) {
        _askAgain = Timer(const Duration(milliseconds: 700), _fetch);
      } else if (wanted != null) {
        setState(() => _request = (id: wanted, text: ''));
      }
    } catch (_) {
      // The visible options still work without the record.
    }
  }

  @override
  void initState() {
    super.initState();
    c.addListener(changed);
    changed();
  }

  void listen() {
    final next = c.screens[c.selected]?.terminal;
    if (next == terminal) return;
    _forget();
    terminal?.removeListener(changed);
    terminal = next;
    terminal?.addListener(changed);
  }

  void changed() {
    if (!mounted) return;
    listen();
    final ready = c.connected && session['taskId'] == null && terminal != null;
    unawaited(_ask(ready ? activeAgentDialog(terminal!, provider) : null));
    setState(() {});
  }

  @override
  void dispose() {
    _forget();
    c.removeListener(changed);
    terminal?.removeListener(changed);
    _scroll.dispose();
    super.dispose();
  }

  /// Runs [step] against the dialog the person tapped. [stillHere] is false
  /// once anything it was pinned to has changed.
  Future<void> drive(
    Future<void> Function(bool Function() stillHere) step,
  ) async {
    if (busy) return;
    setState(() {
      busy = true;
      error = '';
    });
    try {
      await step(() => mounted);
    } catch (e) {
      if (mounted) {
        setState(() => error = e.toString().replaceFirst('Bad state: ', ''));
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  /// The dialog still on screen, or an error once it is not [shown].
  AgentDialog Function() _pin(AgentDialog shown) {
    final pc = c.activePC, id = c.selected, generation = c.generation;
    final chat = session['providerSessionId'], kind = provider;
    _pinned = () =>
        mounted &&
        c.connected &&
        c.foreground &&
        c.activePC == pc &&
        c.selected == id &&
        c.generation == generation &&
        provider == kind &&
        session['providerSessionId'] == chat;
    return () {
      final now = _pinned() && terminal != null ? _read() : null;
      if (now == null || !now.sameAs(shown)) {
        throw StateError('The dialog changed. Check the terminal.');
      }
      return now;
    };
  }

  bool Function() _pinned = () => false;

  /// Moves the CLI's selector one row and waits until the screen shows it.
  Future<AgentDialog> _step(AgentDialog Function() current, bool down) async {
    final from = current();
    final before = from.options[from.selected];
    await c.input(down ? '\x1b[B' : '\x1b[A', id: c.selected);
    await _waitFor(() {
      final now = current(), row = now.options[now.selected];
      if (row.number != null || before.number != null || row.submit) {
        return now.indexOf(before) != now.selected;
      }
      return row.label != before.label;
    });
    return current();
  }

  Future<void> choose(AgentDialog shown, AgentDialogOption option) =>
      drive((_) async {
        final id = c.selected, current = _pin(shown);
        var now = current();
        bool? down;
        for (var moves = 0; ; moves++) {
          final row = now.indexOf(option);
          if (row == now.selected) break;
          // A list that skips or wraps past the row would never arrive.
          if (row < 0 || moves > 60 || down == row < now.selected) {
            throw StateError('The choice moved. Check the terminal.');
          }
          down = row > now.selected;
          now = await _step(current, down);
        }
        final live = now.options[now.selected];
        if (live.needsText) {
          // The row is now a text field in the CLI; Enter would submit it
          // empty. The message box pastes the typed answer and presses Enter.
          (widget.onTypeAnswer ?? widget.onTerminalKeys)?.call();
          return;
        }
        if (option.checked != null) {
          // Space ticks or clears the row and leaves the selector where it is.
          // A row that was hidden may already be in the state asked for.
          if (live.checked != option.checked) return;
          await c.input(' ', id: id);
          await _waitFor(() {
            final now = current();
            return now.options[now.selected].checked != option.checked;
          });
          return;
        }
        final request = _requestId;
        await c.input('\r', id: id);
        await _waitFor(() => _answered(shown, request));
      });

  /// Scrolls the CLI's list by moving its selector past the last visible row.
  /// The panel follows, since the new rows can be below its own edge.
  Future<void> reveal(AgentDialog shown, bool down) => drive((_) async {
    final current = _pin(shown);
    final rows = shown.options.where((o) => !o.submit).toList();
    final edge = down ? rows.last : rows.first;
    var now = current();
    while (now.indexOf(edge) >= 0 &&
        (down
            ? now.selected <= now.indexOf(edge)
            : now.selected >= now.indexOf(edge))) {
      now = await _step(current, down);
      if (now.options[now.selected].submit) break;
    }
    if (!down || !mounted) return;
    await WidgetsBinding.instance.endOfFrame;
    if (!mounted || !_scroll.hasClients) return;
    final end = _scroll.position.maxScrollExtent;
    if (MediaQuery.disableAnimationsOf(context)) return _scroll.jumpTo(end);
    await _scroll.animateTo(
      end,
      duration: const Duration(milliseconds: 220),
      curve: Curves.easeOutCubic,
    );
  });

  /// Presses one key of the CLI's own and waits until the screen moved on.
  Future<void> _press(AgentDialog shown, String key) => drive((_) async {
    _pin(shown)();
    final request = _requestId;
    await c.input(key, id: c.selected);
    await _waitFor(() => _answered(shown, request));
  });

  /// [shown] is off the screen, or the PC reports the next question, which can
  /// look the same in a low console.
  bool _answered(AgentDialog shown, String request) =>
      !(_read()?.sameAs(shown) ?? false) ||
      _requestId.isNotEmpty && _requestId != request;

  Future<void> _waitFor(bool Function() ready) async {
    // Counted in 50 ms polls so the six-second limit follows the app clock.
    for (var waited = 0; ; waited += 50) {
      if (!_pinned()) throw StateError('Connection or chat changed.');
      if (ready()) return;
      if (waited >= 6000) {
        throw StateError(
          'Could not confirm the choice. Check the terminal before trying again.',
        );
      }
      await Future<void>.delayed(const Duration(milliseconds: 50));
    }
  }

  @override
  Widget build(BuildContext context) {
    final shown = dialog;
    if (shown == null) {
      _shown = null;
      return const SizedBox.shrink();
    }
    if (_shown?.sameAs(shown) != true) {
      error = '';
      _place = UniqueKey();
    }
    _shown = shown;
    // Small screens and large text keep the room for the choices.
    final height = MediaQuery.sizeOf(context).height;
    final tight =
        height < 600 || MediaQuery.textScalerOf(context).scale(10) > 13;
    final buttons = [
      TextButton(
        onPressed: () => _press(shown, shown.fullView ? 'q' : '\x1b'),
        child: Text(shown.fullView ? 'Back to the question' : 'Cancel dialog'),
      ),
      if (widget.onTerminalKeys != null)
        TextButton(
          onPressed: widget.onTerminalKeys,
          child: const Text('Terminal keys'),
        ),
    ];
    final actions = Padding(
      padding: const EdgeInsets.fromLTRB(10, 4, 10, 10),
      child: ActionRow(children: buttons),
    );
    Widget more(bool down) =>
        AgentDialogMore(down: down, onTap: () => reveal(shown, down));
    final request = _request?.id == _requestId ? _request?.text : null;
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 6, 10, 0),
      child: Material(
        color: const Color(0xff11131e),
        borderRadius: BorderRadius.circular(DockRadius.panel),
        clipBehavior: Clip.antiAlias,
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: height * (tight ? 0.56 : 0.46),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              SizedBox(
                height: 2,
                child: busy ? const LinearProgressIndicator() : null,
              ),
              Flexible(
                child: SingleChildScrollView(
                  key: _place,
                  controller: _scroll,
                  padding: const EdgeInsets.fromLTRB(8, 8, 8, 4),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (shown.tabs.length > 1)
                        Padding(
                          padding: const EdgeInsets.fromLTRB(6, 0, 6, 8),
                          child: AgentDialogProgress(tabs: shown.tabs),
                        ),
                      if (shown.fullView)
                        Semantics(
                          liveRegion: true,
                          child: ChatCode(text: shown.title, wrap: true),
                        )
                      else if (shown.title.isNotEmpty || request != null)
                        Padding(
                          padding: const EdgeInsets.fromLTRB(6, 0, 6, 8),
                          child: AgentDialogTitle(
                            shown.title,
                            request: request ?? '',
                            cutOff: shown.cutOff,
                          ),
                        ),
                      if (shown.clipped && provider == 'codex')
                        TextButton.icon(
                          onPressed: () => _press(shown, '\x01'),
                          icon: const Icon(Icons.unfold_more, size: 20),
                          label: const Text('Show the whole request'),
                        )
                      else if (shown.clipped && request == '')
                        const Padding(
                          padding: EdgeInsets.fromLTRB(6, 0, 6, 8),
                          child: Text(
                            'This console is too small to show the whole request. Make it larger on the PC to read it.',
                            style: TextStyle(color: muted),
                          ),
                        ),
                      if (shown.unsupported != null)
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 6),
                          child: Text(
                            shown.unsupported!,
                            style: const TextStyle(color: muted),
                          ),
                        ),
                      if (shown.moreAbove) more(false),
                      for (final (i, option) in shown.options.indexed) ...[
                        if (option.submit && shown.moreBelow) more(true),
                        AgentDialogChoice(
                          key: ValueKey(
                            'choice-${option.submit ? 'submit' : option.number ?? option.label}',
                          ),
                          option: option,
                          selected: i == shown.selected,
                          onTap: () => choose(shown, option),
                        ),
                      ],
                      if (shown.fullView && shown.moreBelow)
                        AgentDialogMore(
                          down: true,
                          label: 'More below',
                          onTap: () => _press(shown, '\x1b[6~'),
                        )
                      else if (shown.moreBelow && !shown.options.last.submit)
                        more(true),
                      if (tight) actions,
                    ],
                  ),
                ),
              ),
              if (error.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.fromLTRB(14, 4, 14, 0),
                  child: Semantics(
                    liveRegion: true,
                    child: Text(error, style: TextStyle(color: accentText)),
                  ),
                ),
              if (!tight) actions,
            ],
          ),
        ),
      ),
    );
  }
}
