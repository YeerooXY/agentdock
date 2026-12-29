import 'dart:async';

import 'package:flutter/material.dart';
import 'package:xterm/xterm.dart' show Terminal;

import '../../action_row.dart';
import '../../agent_dialog_parser.dart';
import '../../console_drafts.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import '../../latest_output_button.dart';
import '../goals/goal.dart';
import '../goals/goal_round_card.dart';
import '../previews/chat_preview.dart';
import '../previews/chat_preview_page.dart';
import 'chat_answering.dart';
import 'console_chat_items.dart';
import 'console_chat_steps.dart';
import 'still_running.dart';

/// The console's conversation as chat: messages, and the steps between them.
/// The PC reads the agent's own record when asked. This view asks when the
/// console's terminal changes, so it does not poll while the agent is idle.
class ConsoleChatView extends StatefulWidget {
  const ConsoleChatView({
    super.key,
    required this.client,
    required this.session,
    required this.draftKey,
    required this.onShowTerminal,
    this.terminal,
  });

  final DockClient client;
  final Map<String, dynamic> session;

  /// The console's screen, where the agent's questions stand.
  final Terminal? terminal;

  /// The key of this console's draft and of what was sent to it.
  final String draftKey;
  final VoidCallback onShowTerminal;

  @override
  State<ConsoleChatView> createState() => _ConsoleChatViewState();
}

enum _Status { loading, ready, waiting, failed }

bool _isCommand(WaitingMessage message) => message.text.startsWith('/');

/// Whether the conversation's message [said] is what the phone sent. Programs
/// change line breaks, join waiting messages and note a command by its name.
bool _isSame(String said, WaitingMessage sent) {
  String plain(String text) => text.replaceAll(RegExp(r'\s+'), ' ').trim();
  final a = plain(said), b = plain(sent.text);
  return _isCommand(sent)
      ? a.split(' ').first == b.split(' ').first
      : a.contains(b.length > 200 ? b.substring(0, 200) : b);
}

class _ConsoleChatViewState extends State<ConsoleChatView> {
  final _scroll = ScrollController();
  final _items = <String, Map<String, dynamic>>{};
  final _open = <String>{};
  List<Map<String, dynamic>> _list = const [];
  _Status _status = _Status.loading;
  String? _epoch;
  int _cursor = 0;
  double _height = 0;
  bool _busy = false, _again = false, _atEnd = true, _fresh = false;

  /// The record holds more than the PC sends.
  bool _earlier = false;
  late bool _online = widget.client.connected;
  Timer? _soon, _settle, _unanswered, _unreadSoon;
  late String _id = widget.session['id'] as String;
  late Listenable _signal = widget.client.terminalSignal(_id);
  late final StreamSubscription<SentMessage> _submitted;

  /// A command was sent a moment ago, and the conversation does not have it.
  bool _silent = false;

  /// A step waits for an answer, and the phone cannot read the question.
  bool _unread = false;

  List<WaitingMessage> get _waiting => [
    for (final x in widget.client.drafts.waiting[widget.draftKey] ?? const [])
      if (x.launch == widget.session['launchId']) x,
  ];
  set _waiting(List<WaitingMessage> value) {
    widget.client.drafts.waiting[widget.draftKey] = value;
    _unanswered?.cancel();
    _silent = false;
    if (value.any(_isCommand)) {
      _unanswered = Timer(
        const Duration(seconds: 3),
        () => setState(() => _silent = true),
      );
    }
  }

  AgentDialog? get _question => widget.terminal == null
      ? null
      : activeAgentDialog(
          widget.terminal!,
          '${widget.session['provider']}'.toLowerCase(),
        );

  /// The screen and the conversation arrive one after the other, and both
  /// change when an answer is given.
  void _lookForQuestion() {
    if (widget.terminal != null &&
        widget.session['ask'] == null &&
        unfinishedStep(widget.session['state']) == 'waiting' &&
        _list.any((x) => x['status'] == 'running') &&
        _question == null) {
      _unreadSoon ??= Timer(
        const Duration(seconds: 3),
        () => setState(() => _unread = true),
      );
      return;
    }
    _unreadSoon?.cancel();
    _unreadSoon = null;
    _unread = false;
  }

  @override
  void initState() {
    super.initState();
    _signal.addListener(_changed);
    _scroll.addListener(_scrolled);
    _submitted = widget.client.drafts.submitted.listen(_sent);
    _waiting = _waiting;
    _fetch();
  }

  /// Shows a message from this phone at once. The conversation has it when the
  /// agent reads it, which can take a while.
  void _sent(SentMessage message) {
    if (message.key != widget.draftKey) return;
    setState(() {
      _waiting = [
        ..._waiting,
        (launch: widget.session['launchId'], text: message.text),
      ];
    });
    _jumpToLatest();
    _changed();
  }

  void _showAnswer() {
    _waiting = [
      for (final x in _waiting)
        if (!_isCommand(x)) x,
    ];
    widget.onShowTerminal();
  }

  /// Messages arrive in the order they were sent.
  void _arrived(String said) {
    final waiting = _waiting;
    final last = waiting.lastIndexWhere((x) => _isSame(said, x));
    if (last >= 0) _waiting = waiting.sublist(last + 1);
  }

  @override
  void didUpdateWidget(ConsoleChatView old) {
    super.didUpdateWidget(old);
    final id = widget.session['id'] as String, online = widget.client.connected;
    if (id == _id && widget.session['launchId'] == old.session['launchId']) {
      // The end of a turn and a restored connection may leave the terminal
      // as it is.
      if (online && !_online ||
          widget.session['state'] != old.session['state']) {
        _changed();
      }
      _online = online;
      _lookForQuestion();
      return;
    }
    _online = online;
    _signal.removeListener(_changed);
    _id = id;
    _signal = widget.client.terminalSignal(id)..addListener(_changed);
    _items.clear();
    _open.clear();
    _list = const [];
    _epoch = null;
    _cursor = 0;
    _status = _Status.loading;
    _atEnd = true;
    _fresh = false;
    _waiting = _waiting;
    _lookForQuestion();
    _fetch();
  }

  @override
  void dispose() {
    _signal.removeListener(_changed);
    unawaited(_submitted.cancel());
    _soon?.cancel();
    _settle?.cancel();
    _unanswered?.cancel();
    _unreadSoon?.cancel();
    _scroll.dispose();
    super.dispose();
  }

  /// Terminal output means the record may have grown. A working agent draws
  /// all the time, so this asks at most every 700 ms, and once more when output
  /// settles, because the record is written around the same time.
  void _changed() {
    if (!(_soon?.isActive ?? false)) {
      _soon = Timer(const Duration(milliseconds: 700), _fetch);
    }
    _settle?.cancel();
    _settle = Timer(const Duration(milliseconds: 2500), _fetch);
  }

  void _scrolled() {
    if (!_scroll.hasClients) return;
    final atEnd = _scroll.position.extentAfter < 24;
    if (atEnd != _atEnd) {
      setState(() {
        _atEnd = atEnd;
        if (atEnd) _fresh = false;
      });
    }
  }

  /// Keeps the newest message in view while the message box or the keyboard
  /// takes room from the chat.
  bool _resized(ScrollMetricsNotification change) {
    final height = change.metrics.viewportDimension;
    if (_height != height && _atEnd && change.metrics.extentAfter > 0) {
      _scroll.jumpTo(change.metrics.maxScrollExtent);
    }
    _height = height;
    return false;
  }

  Future<void> _fetch() async {
    final c = widget.client;
    if (!mounted || !c.connected) return;
    if (_busy) {
      _again = true;
      return;
    }
    _busy = true;
    final id = _id, launchId = widget.session['launchId'];
    try {
      final result = await c.request('console.chat', {
        'id': id,
        'launchId': launchId,
        if (_epoch != null) 'epoch': _epoch,
        'after': _cursor,
      });
      if (!mounted || id != _id) return;
      final value = Map<String, dynamic>.from(result as Map);
      if (value['available'] != true) {
        // A new conversation that has no record yet.
        if (_status != _Status.waiting) {
          setState(() {
            _status = _Status.waiting;
            _items.clear();
            _list = const [];
          });
        }
        return;
      }
      final incoming = (value['items'] as List? ?? [])
          .map((x) => Map<String, dynamic>.from(x as Map))
          .toList();
      final reset = value['reset'] == true;
      final follow = reset || _atEnd;
      setState(() {
        if (reset) {
          _items.clear();
          _open.clear();
          _earlier = value['earlier'] == true;
        }
        for (final item in incoming) {
          final id = item['id'] as String;
          if (item['kind'] == 'user' && !_items.containsKey(id)) {
            _arrived(item['text'] as String? ?? '');
          }
          _items[id] = item;
        }
        _list = _items.values.toList()
          ..sort((a, b) => (a['n'] as int).compareTo(b['n'] as int));
        _epoch = value['epoch'] as String?;
        _cursor = value['cursor'] as int? ?? _cursor;
        _status = _Status.ready;
        _lookForQuestion();
        if (!follow && incoming.isNotEmpty) _fresh = true;
      });
      if (follow) _toEnd();
    } catch (_) {
      if (mounted && id == _id && _list.isEmpty) {
        setState(() => _status = _Status.failed);
      }
    } finally {
      _busy = false;
      if (_again && mounted) {
        _again = false;
        unawaited(_fetch());
      }
    }
  }

  /// The list only guesses its length until its last rows are laid out, so one
  /// jump can end short of the newest message.
  void _toEnd([int tries = 8]) =>
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted || !_scroll.hasClients) return;
        final end = _scroll.position.maxScrollExtent;
        if (_scroll.offset >= end) return;
        _scroll.jumpTo(end);
        if (tries > 0) _toEnd(tries - 1);
      });

  void _jumpToLatest() {
    setState(() {
      _fresh = false;
      _atEnd = true;
    });
    _toEnd();
  }

  /// Opens the pictures an agent showed at this point of the chat.
  VoidCallback? _previewOf(Map<String, dynamic> item) {
    final id = item['preview'];
    if (id == null || !ChatPreview.all(widget.client).any((x) => x.id == id)) {
      return null;
    }
    return () => showChatPreview(context, widget.client, '$id');
  }

  @override
  Widget build(BuildContext context) {
    final waiting = _waiting;
    if (_status == _Status.loading ||
        _status == _Status.failed ||
        _list.isEmpty && waiting.isEmpty) {
      return _notice();
    }
    final state = widget.session['state'];
    final unfinished = unfinishedStep(state);
    final lines = chatLines(_list, _open, (x) => _previewOf(x) != null);
    final below = [
      for (final message in waiting)
        ChatUserMessage(item: {'text': message.text}, waiting: true),
      if (_unread || _silent && state != 'active' && _question == null)
        ChatElsewhere(question: _unread, onShowTerminal: _showAnswer),
      if (state == 'active')
        ChatAnswering(provider: '${widget.session['provider']}')
      else if (onlyStillRunning(widget.session))
        ChatStillRunning(names: stillRunning(widget.session)),
    ];
    final first = _earlier ? 1 : 0;
    final goal = Goal.ofConsole(widget.client, widget.session['consoleKey']);
    final round = _list
        .where((x) => x['kind'] == 'user' && isGoalRound(x['text']))
        .lastOrNull?['id'];
    void toggle(String id) => setState(() {
      if (!_open.remove(id)) _open.add(id);
    });
    return Stack(
      children: [
        Positioned.fill(
          child: NotificationListener<ScrollMetricsNotification>(
            onNotification: _resized,
            child: ListView.builder(
              key: const ValueKey('console-chat-list'),
              controller: _scroll,
              padding: const EdgeInsets.fromLTRB(12, 12, 12, 24),
              itemCount: first + lines.length + below.length,
              itemBuilder: (context, index) {
                if (index < first) return const ChatEarlier();
                if (index >= first + lines.length) {
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: below[index - first - lines.length],
                  );
                }
                final line = lines[index - first], item = line.item;
                final id = item == null
                    ? stepsId(line.folded)
                    : '${item['id']}';
                return Padding(
                  key: ValueKey(id),
                  padding: const EdgeInsets.only(bottom: 10),
                  child: switch (item?['kind']) {
                    null => ChatStepsRow(
                      line: line,
                      open: _open.contains(id),
                      unfinished: unfinished,
                      onToggle: () => toggle(id),
                    ),
                    'user' when isGoalRound(item!['text']) => GoalRoundCard(
                      client: widget.client,
                      text: '${item['text']}',
                      goal: item['id'] == round ? goal : null,
                    ),
                    'user' when isGoalTask(item!['text']) => GoalTaskCard(
                      '${item['text']}',
                    ),
                    'user' => ChatUserMessage(
                      item: {
                        ...item!,
                        'text': goalMessage('${item['text'] ?? ''}'),
                      },
                    ),
                    'tool' => ChatToolRow(
                      item: item!,
                      open: _open.contains(id),
                      unfinished: unfinished,
                      onPreview: _previewOf(item),
                      onToggle: () => toggle(id),
                    ),
                    _ => ChatAgentMessage(item: item!),
                  },
                );
              },
            ),
          ),
        ),
        Positioned(
          right: 12,
          bottom: 12,
          child: LatestOutputButton(
            visible: !_atEnd,
            fresh: _fresh,
            onPressed: _jumpToLatest,
          ),
        ),
      ],
    );
  }

  Widget _notice() {
    final (text, retry) = switch (_status) {
      _Status.loading => ('', false),
      _Status.failed => ('Could not load the chat.', true),
      _ => ('No messages yet.', false),
    };
    if (_status == _Status.loading) {
      return const Center(child: CircularProgressIndicator());
    }
    return Center(
      // A question or the list below can leave very little room.
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              text,
              textAlign: TextAlign.center,
              style: const TextStyle(color: muted),
            ),
            const SizedBox(height: 12),
            ActionRow(
              children: [
                if (retry)
                  FilledButton(
                    onPressed: () {
                      setState(() => _status = _Status.loading);
                      _fetch();
                    },
                    child: const Text('Retry'),
                  ),
                OutlinedButton.icon(
                  onPressed: widget.onShowTerminal,
                  icon: const Icon(Icons.terminal),
                  label: const Text('Show terminal'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
