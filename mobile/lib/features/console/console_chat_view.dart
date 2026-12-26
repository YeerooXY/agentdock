import 'dart:async';

import 'package:flutter/material.dart';

import '../../dock_client.dart';
import '../../dock_style.dart';
import '../../latest_output_button.dart';
import '../previews/chat_preview.dart';
import '../previews/chat_preview_page.dart';
import 'console_chat_items.dart';

/// The console's conversation as chat: messages, then one row per tool call.
/// The PC reads the agent's own record when asked. This view asks when the
/// console's terminal changes, so it does not poll while the agent is idle.
class ConsoleChatView extends StatefulWidget {
  const ConsoleChatView({
    super.key,
    required this.client,
    required this.session,
    required this.onShowTerminal,
  });

  final DockClient client;
  final Map<String, dynamic> session;
  final VoidCallback onShowTerminal;

  @override
  State<ConsoleChatView> createState() => _ConsoleChatViewState();
}

enum _Status { loading, ready, waiting, failed }

class _ConsoleChatViewState extends State<ConsoleChatView> {
  final _scroll = ScrollController();
  final _items = <String, Map<String, dynamic>>{};
  final _open = <String>{};
  List<Map<String, dynamic>> _list = const [];
  _Status _status = _Status.loading;
  String? _epoch;
  int _cursor = 0;
  bool _busy = false, _again = false, _atEnd = true, _fresh = false;
  Timer? _soon, _settle;
  late String _id = widget.session['id'] as String;
  late Listenable _signal = widget.client.terminalSignal(_id);

  @override
  void initState() {
    super.initState();
    _signal.addListener(_changed);
    _scroll.addListener(_scrolled);
    _fetch();
  }

  @override
  void didUpdateWidget(ConsoleChatView old) {
    super.didUpdateWidget(old);
    final id = widget.session['id'] as String;
    if (id == _id && widget.session['launchId'] == old.session['launchId']) {
      return;
    }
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
    _fetch();
  }

  @override
  void dispose() {
    _signal.removeListener(_changed);
    _soon?.cancel();
    _settle?.cancel();
    _scroll.dispose();
    super.dispose();
  }

  /// Terminal output means the record may have grown. Ask shortly after,
  /// and once more when output settles, because the agent writes its record
  /// around the same time it draws.
  void _changed() {
    _soon?.cancel();
    _settle?.cancel();
    _soon = Timer(const Duration(milliseconds: 500), _fetch);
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
        if (_status != _Status.waiting) {
          setState(() => _status = _Status.waiting);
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
        }
        for (final item in incoming) {
          _items[item['id'] as String] = item;
        }
        _list = _items.values.toList()
          ..sort((a, b) => (a['n'] as int).compareTo(b['n'] as int));
        _epoch = value['epoch'] as String?;
        _cursor = value['cursor'] as int? ?? _cursor;
        _status = _Status.ready;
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

  void _toEnd() => WidgetsBinding.instance.addPostFrameCallback((_) {
    if (mounted && _scroll.hasClients) {
      _scroll.jumpTo(_scroll.position.maxScrollExtent);
    }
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
    if (_status != _Status.ready || _list.isEmpty) return _notice();
    return Stack(
      children: [
        Positioned.fill(
          child: ListView.builder(
            key: const ValueKey('console-chat-list'),
            controller: _scroll,
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 24),
            itemCount: _list.length,
            itemBuilder: (context, index) {
              final item = _list[index];
              return Padding(
                key: ValueKey(item['id']),
                padding: const EdgeInsets.only(bottom: 10),
                child: switch (item['kind']) {
                  'user' => ChatUserMessage(item: item),
                  'tool' => ChatToolRow(
                    item: item,
                    open: _open.contains(item['id']),
                    onPreview: _previewOf(item),
                    onToggle: () => setState(() {
                      final id = item['id'] as String;
                      if (!_open.remove(id)) _open.add(id);
                    }),
                  ),
                  _ => ChatAgentMessage(item: item),
                },
              );
            },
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
      _ => ('The chat appears after the agent saves its first message.', false),
    };
    if (_status == _Status.loading) {
      return const Center(child: CircularProgressIndicator());
    }
    return Center(
      child: Padding(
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
            Wrap(
              spacing: 8,
              alignment: WrapAlignment.center,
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
