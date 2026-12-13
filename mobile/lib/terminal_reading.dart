import 'dart:async';
import 'dart:math';

import 'package:flutter/material.dart';

import 'dock_style.dart';
import 'package:xterm/xterm.dart';

import 'terminal_styles.dart';
export 'terminal_styles.dart' show terminalReadingText;
import 'console_drafts.dart';
import 'latest_output_button.dart';

class TerminalReadingView extends StatefulWidget {
  final Terminal terminal;
  final TerminalTheme theme;
  final ConsoleDrafts? positions;
  final String positionKey;
  const TerminalReadingView({
    super.key,
    required this.terminal,
    this.theme = TerminalThemes.defaultTheme,
    this.positions,
    this.positionKey = '',
  });

  @override
  State<TerminalReadingView> createState() => _TerminalReadingViewState();
}

class _TerminalReadingViewState extends State<TerminalReadingView> {
  // Bound text layout on long chats. Older rows load above as the reader
  // scrolls up, so every retained row stays reachable without page buttons.
  static const _pageRows = 120;
  // Load older rows when the reader is this close to the top.
  static const _loadMargin = 400.0;
  final _scroll = ScrollController();
  final _readingFocus = FocusNode();
  TextSpan _span = const TextSpan();
  // Rows in the window. The window ends at the newest row while following.
  int _rows = _pageRows;
  BufferLine? _anchor;
  int _start = 0, _end = 0, _bufferLength = 0;
  Timer? _timer;
  bool _selecting = false;
  // New output arrived while the reader was scrolled up or selecting.
  bool _pending = false;
  // Whether the reader is at the newest output.
  bool _atEnd = true;
  bool _loadingEarlier = false;
  double _height = 0;

  @override
  void initState() {
    super.initState();
    _restoreRows();
    _span = _readPage(follow: true);
    _scroll.addListener(_scrolled);
    widget.terminal.addListener(_changed);
    _restorePlace();
  }

  @override
  void didUpdateWidget(TerminalReadingView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.terminal != widget.terminal) {
      oldWidget.terminal.removeListener(_changed);
      widget.terminal.addListener(_changed);
      _timer?.cancel();
      _selecting = _pending = false;
      _atEnd = true;
      _restoreRows();
      _span = _readPage(follow: true);
      _restorePlace();
    } else if (oldWidget.theme != widget.theme) {
      _span = _readPage(follow: false);
    }
  }

  /// Reads [_rows] rows. Following ends at the newest row; otherwise the
  /// window keeps its first row, located again if scrollback rolled.
  TextSpan _readPage({required bool follow}) {
    final lines = widget.terminal.buffer.lines;
    final length = lines.length;
    if (follow) {
      _end = length;
      _start = max(0, _end - _rows);
    } else {
      var start = 0;
      for (var y = 0; y < length; y++) {
        if (identical(lines[y], _anchor)) {
          start = y;
          break;
        }
      }
      _start = start;
      _end = min(length, _start + _rows);
    }
    _rows = _end - _start;
    _bufferLength = length;
    _anchor = length > 0 ? lines[_start] : null;
    return terminalReadingSpan(
      widget.terminal,
      widget.theme,
      start: _start,
      end: _end,
    );
  }

  void _restoreRows() {
    final rows = widget.positions?.position(widget.positionKey, 'readingRows');
    _rows = rows != null && rows >= _pageRows ? rows.toInt() : _pageRows;
  }

  void _rememberRows() =>
      widget.positions?.remember(widget.positionKey, 'readingRows', _rows);

  void _scrolled() {
    if (!_scroll.hasClients) return;
    final position = _scroll.position;
    final atEnd = position.extentAfter < 24;
    widget.positions?.remember(
      widget.positionKey,
      'reading',
      atEnd ? -1 : _scroll.offset,
    );
    if (atEnd != _atEnd) {
      setState(() => _atEnd = atEnd);
      // Back at the bottom: catch up on output that arrived meanwhile.
      if (atEnd && _pending && !_selecting) _catchUp();
    }
    if (position.pixels < _loadMargin && _start > 0) _loadEarlier();
  }

  /// Adds older rows above the window and keeps the visible text in place.
  void _loadEarlier() {
    if (_loadingEarlier || _selecting) return;
    _loadingEarlier = true;
    final before = _scroll.position.maxScrollExtent;
    final lines = widget.terminal.buffer.lines;
    var anchorAt = _start;
    for (var y = 0; y < lines.length; y++) {
      if (identical(lines[y], _anchor)) {
        anchorAt = y;
        break;
      }
    }
    final start = max(0, anchorAt - _pageRows);
    _rows = min(lines.length, anchorAt + _rows) - start;
    _anchor = lines[start];
    setState(() => _span = _readPage(follow: false));
    _rememberRows();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _loadingEarlier = false;
      if (!mounted || !_scroll.hasClients) return;
      final added = _scroll.position.maxScrollExtent - before;
      _scroll.jumpTo(
        (_scroll.offset + added).clamp(0.0, _scroll.position.maxScrollExtent),
      );
    });
  }

  /// Shows the newest output in a page-sized window, following new output.
  void _catchUp() {
    setState(() {
      _rows = _pageRows;
      _pending = false;
      _atEnd = true;
      _span = _readPage(follow: true);
    });
    _rememberRows();
    _followEnd();
  }

  void _jumpToLatest() {
    _selecting = false;
    _catchUp();
    // The button disappears; keep keyboard focus in the reader.
    _readingFocus.requestFocus();
  }

  void _restorePlace() {
    final saved = widget.positions?.position(widget.positionKey, 'reading');
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_scroll.hasClients) return;
      _scroll.jumpTo(
        saved == null || saved < 0
            ? _scroll.position.maxScrollExtent
            : saved.toDouble().clamp(0.0, _scroll.position.maxScrollExtent),
      );
    });
  }

  void _followEnd() => WidgetsBinding.instance.addPostFrameCallback((_) {
    if (mounted && _scroll.hasClients && !_selecting) {
      _scroll.jumpTo(_scroll.position.maxScrollExtent);
    }
  });

  void _changed() {
    if (_timer?.isActive == true) return;
    _timer = Timer(const Duration(milliseconds: 150), () {
      if (!mounted) return;
      if (widget.terminal.buffer.lines.length < _bufferLength) {
        // Scrollback was cleared; an older window no longer exists.
        _selecting = false;
        _catchUp();
        return;
      }
      if (_selecting || !_atEnd) {
        if (!_pending) setState(() => _pending = true);
        return;
      }
      // Following trims the window back to one page; older rows stay
      // reachable by scrolling up.
      _rows = _pageRows;
      final span = _readPage(follow: true);
      if (_span.compareTo(span) == RenderComparison.identical) return;
      setState(() => _span = span);
      _followEnd();
    });
  }

  @override
  void dispose() {
    widget.terminal.removeListener(_changed);
    _timer?.cancel();
    _scroll.dispose();
    _readingFocus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        Positioned.fill(
          child: LayoutBuilder(
            builder: (context, box) {
              // The keyboard and the chat field resize this view; keep the
              // prompt in sight when the reader was following the output.
              if (box.maxHeight != _height) {
                // The first layout keeps the place _restorePlace chose.
                if (_height != 0 && _atEnd) _followEnd();
                _height = box.maxHeight;
              }
              return SingleChildScrollView(
                key: const ValueKey('terminal-reading-scroll'),
                controller: _scroll,
                padding: const EdgeInsets.all(12),
                child: SizedBox(
                  width: double.infinity,
                  child: SelectableText.rich(
                    _span,
                    focusNode: _readingFocus,
                    key: ValueKey(widget.positionKey),
                    // Native selection handles and Copy; selection never
                    // requests terminal input or sends anything to the PC.
                    style: const TextStyle(
                      fontFamily: 'monospace',
                      fontSize: 16,
                      height: 1.45,
                      color: consoleText,
                    ),
                    cursorColor: widget.theme.cursor,
                    showCursor: false,
                    onSelectionChanged: (selection, _) {
                      _selecting = !selection.isCollapsed;
                      if (!_selecting && _pending && _atEnd) _catchUp();
                    },
                  ),
                ),
              );
            },
          ),
        ),
        Positioned(
          right: 12,
          bottom: 12,
          child: LatestOutputButton(
            visible: !_atEnd,
            fresh: _pending,
            onPressed: _jumpToLatest,
          ),
        ),
      ],
    );
  }
}
