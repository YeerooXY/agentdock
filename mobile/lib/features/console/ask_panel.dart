import 'dart:async';

import 'package:flutter/material.dart';

import '../../agent_dialog.dart';
import '../../agent_dialog_choice.dart';
import '../../agent_dialog_frame.dart';
import '../../agent_question.dart';
import '../../dock_client.dart';
import 'composer_controller.dart';

/// What an agent asks when the PC can hand it the answer, as with OpenCode: its
/// questions one after the other, or its wish to use a tool. Nothing is typed
/// into the agent's screen, and only the person answers.
class AskPanel extends StatefulWidget {
  const AskPanel({
    super.key,
    required this.client,
    required this.session,
    required this.composer,
    required this.onTypeAnswer,
  });
  final DockClient client;
  final Map<String, dynamic> session;
  final ComposerController composer;

  /// Opens the message box, which takes an answer in the person's own words.
  final VoidCallback onTypeAnswer;

  @override
  State<AskPanel> createState() => _AskPanelState();
}

class _AskPanelState extends State<AskPanel> {
  final _rows = FocusNode(canRequestFocus: false, skipTraversal: true);
  final _first = FocusNode();

  /// The console and the request on the panel.
  (Object?, Object?, String)? _shown;
  List<AgentQuestion> _questions = const [];
  ({String title, String text, String always})? _wish;

  /// One list for each question. The last one that is open is at [_at].
  List<List<String>> _answers = const [];
  int _at = 0;
  Key _place = UniqueKey();
  bool _busy = false, _answered = false, _missing = false;
  String _error = '';

  (Object?, Object?, String)? get _open {
    final s = widget.session, ask = s['ask'];
    return ask is String && s['alive'] == true
        ? (s['id'], s['launchId'], ask)
        : null;
  }

  @override
  void initState() {
    super.initState();
    _follow();
  }

  @override
  void didUpdateWidget(AskPanel old) {
    super.didUpdateWidget(old);
    _follow();
  }

  @override
  void dispose() {
    if (widget.composer.answers == _typed) widget.composer.answers = null;
    _rows.dispose();
    _first.dispose();
    super.dispose();
  }

  void _follow() {
    if (_open != _shown) {
      _shown = _open;
      _questions = const [];
      _wish = null;
      _busy = _answered = _missing = false;
      _error = '';
      _turnTo(0);
    }
    // After a lost connection the ticks are still there.
    final empty = _wish == null && _questions.isEmpty && !_answered;
    if (_shown != null && empty && !_missing && widget.client.connected) {
      unawaited(_load());
    }
  }

  Future<dynamic> _request(String method, [Map<String, dynamic>? more]) {
    final (id, launchId, _) = _shown!;
    return widget.client.request(method, {
      'id': id,
      'launchId': launchId,
      ...?more,
    });
  }

  Future<void> _load() async {
    if (_busy) return;
    _busy = true;
    final shown = _shown;
    try {
      final value = await _request('console.question');
      if (!mounted || shown != _shown) return;
      final wish = value is Map ? value['request'] : null;
      setState(() {
        _missing = false;
        _questions = AgentQuestion.parse(
          value is Map ? value['questions'] : null,
        );
        _answers = [for (final _ in _questions) const []];
        _wish = wish is Map
            ? (
                title: '${wish['title']}',
                text: '${wish['text']}',
                always: '${wish['always']}',
              )
            : null;
        _turnTo(0);
      });
    } catch (_) {
      if (mounted && shown == _shown) {
        setState(() => _missing = widget.client.connected);
      }
    } finally {
      if (mounted && shown == _shown) setState(() => _busy = false);
    }
  }

  /// Shows question [at]. The message box answers it, when it takes words.
  void _turnTo(int at) {
    _at = at;
    _place = UniqueKey();
    widget.composer.answers =
        !_answered && _questions.isNotEmpty && _questions[at].typed
        ? _typed
        : null;
    if (!_rows.hasFocus) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final answers = _first.context?.mounted == true;
      (answers ? _first : widget.composer.focus).requestFocus();
    });
  }

  Future<void> _typed(String text) => _next([
    if (_questions[_at].multiple) ..._answers[_at],
    text.trim(),
  ], fail: true);

  /// Keeps the answer to this question and goes on, or sends all of them.
  Future<void> _next(List<String> given, {bool fail = false}) async {
    if (_busy) return _send(const {}, fail: fail);
    final last = _at + 1 == _questions.length;
    setState(() {
      _answers = [..._answers]..[_at] = given;
      if (!last) _turnTo(_at + 1);
    });
    if (last) await _send({'answers': _answers}, fail: fail);
  }

  /// With [fail] the message box shows what went wrong and keeps the text.
  Future<void> _send(Map<String, dynamic> answer, {bool fail = false}) async {
    if (_busy) {
      if (!fail) return;
      throw StateError(
        'Your last answer is still being sent. Your message stays here.',
      );
    }
    final shown = _shown!;
    setState(() {
      _busy = true;
      _error = '';
    });
    try {
      await _request('console.answer', {'request': shown.$3, ...answer});
      if (!mounted || shown != _shown) return;
      final focused = _rows.hasFocus;
      setState(() {
        _answered = true;
        _turnTo(_at);
      });
      if (focused) widget.composer.focus.requestFocus();
    } catch (error) {
      if (fail) rethrow;
      if (mounted && shown == _shown) {
        setState(
          () => _error = '$error'.replaceFirst(RegExp(r'^[\w ]+: '), ''),
        );
      }
    } finally {
      if (mounted && shown == _shown) setState(() => _busy = false);
    }
  }

  void _tick(String label) => setState(() {
    final given = [..._answers[_at]];
    if (!given.remove(label)) given.add(label);
    _answers = [..._answers]..[_at] = given;
  });

  Widget _row(
    AgentDialogOption option,
    VoidCallback onTap, {
    bool chosen = false,
  }) => AgentDialogChoice(
    key: ValueKey('ask-$_at-${option.number ?? option.label}'),
    option: option,
    // The answer that was chosen before.
    selected: option.checked == null && chosen,
    focusNode: option.number == 1 ? _first : null,
    onTap: _busy ? () {} : onTap,
  );

  List<Widget> _wishRows(({String title, String text, String always}) wish) => [
    _row(
      const AgentDialogOption('Allow once', number: 1),
      () => _send({'reply': 'once'}),
    ),
    if (wish.always.isNotEmpty)
      _row(
        AgentDialogOption(
          'Allow always',
          detail: wish.always == '*'
              ? 'Every time until this console closes'
              : 'Until this console closes: ${wish.always}',
          number: 2,
        ),
        () => _send({'reply': 'always'}),
      ),
  ];

  List<Widget> _questionRows(AgentQuestion question) => [
    for (final (i, option) in question.options.indexed)
      _row(
        AgentDialogOption(
          option.label,
          detail: option.description,
          number: i + 1,
          checked: question.multiple
              ? _answers[_at].contains(option.label)
              : null,
        ),
        () => question.multiple ? _tick(option.label) : _next([option.label]),
        chosen: _answers[_at].contains(option.label),
      ),
    if (question.typed)
      _row(
        AgentDialogOption(
          'Type something else',
          number: question.options.length + 1,
          needsText: true,
        ),
        widget.onTypeAnswer,
      ),
    if (question.multiple)
      _row(
        AgentDialogOption(
          _at + 1 < _questions.length ? 'Next' : 'Submit',
          submit: true,
        ),
        () => _next(_answers[_at]),
      ),
  ];

  @override
  Widget build(BuildContext context) {
    final wish = _wish, question = _questions.elementAtOrNull(_at);
    if (_shown == null ||
        _answered ||
        !widget.client.connected ||
        wish == null && question == null && !_missing) {
      return const SizedBox.shrink();
    }
    return Focus(
      focusNode: _rows,
      child: AgentDialogFrame(
        busy: _busy,
        error: _error,
        place: _place,
        buttons: [
          if (_missing)
            TextButton(
              onPressed: () => setState(() => unawaited(_load())),
              child: const Text('Try again'),
            ),
          if (_at > 0)
            TextButton(
              onPressed: () => _busy ? null : setState(() => _turnTo(_at - 1)),
              child: const Text('Previous question'),
            ),
          // The way out stays in sight below a long list.
          if (question != null || wish != null)
            TextButton(
              onPressed: () =>
                  _send({'reply': wish == null ? 'cancel' : 'reject'}),
              child: Text(wish == null ? 'Cancel dialog' : 'Reject'),
            ),
        ],
        children: [
          if (_questions.length > 1)
            Padding(
              padding: const EdgeInsets.fromLTRB(6, 0, 6, 8),
              child: AgentDialogProgress(
                tabs: [
                  for (final (i, q) in _questions.indexed)
                    AgentDialogTab(
                      q.header.isEmpty ? '${i + 1}' : q.header,
                      answered: i < _at,
                    ),
                ],
              ),
            ),
          Padding(
            padding: const EdgeInsets.fromLTRB(6, 0, 6, 8),
            child: Semantics(
              liveRegion: true,
              child: AgentDialogTitle(
                _missing
                    ? 'The question could not be loaded.'
                    : question?.question ?? wish!.title,
                request: wish?.text ?? '',
              ),
            ),
          ),
          if (wish != null) ..._wishRows(wish),
          if (question != null) ..._questionRows(question),
        ],
      ),
    );
  }
}
