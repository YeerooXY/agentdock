import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:xterm/xterm.dart';

import 'dock_client.dart';
import 'dock_style.dart';

/// A full keyboard that types straight into the console, docked below the
/// live terminal: letters, numbers and symbols plus Esc, Tab, Ctrl, Alt,
/// arrows and Ctrl+C. Nothing is sent on opening.
///
/// Every key is pinned to the console it opened on. Keys pressed quickly are
/// sent in order; a failed delivery drops the keys queued behind it and is
/// never replayed.
class TerminalKeys extends StatefulWidget {
  final DockClient client;

  /// Hides the keyboard.
  final VoidCallback? onClose;

  /// Switches to the message box and the phone keyboard.
  final VoidCallback? onMessageBox;
  const TerminalKeys({
    super.key,
    required this.client,
    this.onClose,
    this.onMessageBox,
  });

  @override
  State<TerminalKeys> createState() => _TerminalKeysState();
}

enum _Layer { letters, numbers, symbols }

class _TerminalKeysState extends State<TerminalKeys> {
  DockClient get c => widget.client;
  late final pc = c.activePC, id = c.selected, generation = c.generation;
  late final session = c.sessions.where((s) => s['id'] == id).firstOrNull;
  late final provider = session?['provider'],
      chat = session?['providerSessionId'];
  late final Terminal? terminal = c.screens[id]?.terminal;
  final mods = <String>{};
  var layer = _Layer.letters;
  Future<void> queue = Future.value();
  int pending = 0;
  bool failed = false;
  String error = '';

  bool get current {
    final now = c.sessions.where((s) => s['id'] == id).firstOrNull;
    return mounted &&
        c.connected &&
        c.foreground &&
        c.activePC == pc &&
        c.selected == id &&
        c.generation == generation &&
        now != null &&
        now['alive'] != false &&
        now['provider'] == provider &&
        now['providerSessionId'] == chat &&
        terminal != null &&
        identical(c.screens[id]?.terminal, terminal);
  }

  @override
  void initState() {
    super.initState();
    c.addListener(changed);
    terminal?.addListener(changed);
  }

  void changed() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    c.removeListener(changed);
    terminal?.removeListener(changed);
    super.dispose();
  }

  void send(String value) {
    if (!current) return;
    if (pending == 0) {
      failed = false;
      error = '';
    }
    pending++;
    HapticFeedback.selectionClick();
    setState(() {});
    queue = queue.then((_) async {
      try {
        // One acknowledged input each, in order, to the original console.
        if (!failed && current) await c.input(value, id: id);
      } catch (_) {
        failed = true;
        error = 'Could not confirm delivery. Check the terminal before trying again.';
      } finally {
        pending--;
        if (mounted) setState(() {});
      }
    });
  }

  void press(String input) {
    final value = withModifiers(input);
    mods.clear();
    send(value);
  }

  /// xterm encoding: arrows carry 1+Shift(1)+Alt(2)+Ctrl(4); Ctrl turns a
  /// letter into its control code; Alt prefixes Esc.
  String withModifiers(String value) {
    final shift = mods.contains('Shift'),
        alt = mods.contains('Alt'),
        ctrl = mods.contains('Ctrl');
    if (!shift && !alt && !ctrl) return value;
    final cursor = RegExp(r'^\x1b[\[O]([A-D])$').firstMatch(value);
    if (cursor != null) {
      return '\x1b[1;${1 + (shift ? 1 : 0) + (alt ? 2 : 0) + (ctrl ? 4 : 0)}${cursor[1]}';
    }
    if (value == '\t' && shift) return '\x1b[Z';
    if (value == '\x1b' || value == '\x03') return value;
    if (value == ' ' && ctrl) return '\x00';
    var out = value;
    if (RegExp(r'^[a-z]$').hasMatch(value) && shift) out = value.toUpperCase();
    if (ctrl && RegExp(r'^[a-zA-Z@\[\\\]^_]$').hasMatch(value)) {
      out = String.fromCharCode(value.toUpperCase().codeUnitAt(0) & 0x1f);
    }
    return alt ? '\x1b$out' : out;
  }

  Widget key(
    String label, {
    String? input,
    IconData? icon,
    VoidCallback? action,
    int flex = 2,
    bool primary = false,
    String? tooltip,
  }) {
    final modifier = input == null && action == null;
    final selected = modifier && mods.contains(label);
    final enabled = current;
    final VoidCallback? tap = !enabled
        ? null
        : action ??
              (input != null
                  ? () => press(input)
                  : () => setState(
                      () => selected ? mods.remove(label) : mods.add(label),
                    ));
    final button = Material(
      color: selected
          ? pink
          : primary
          ? blue.withValues(alpha: .28)
          : const Color(0xff1d1f2b),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(DockRadius.small),
        side: BorderSide(
          color: selected || primary ? pink : muted.withValues(alpha: .25),
        ),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(DockRadius.small),
        onTap: tap,
        child: SizedBox(
          height: 44,
          child: Center(
            child: icon != null
                ? Icon(icon, size: 20, color: Colors.white)
                : FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 2),
                      child: Text(
                        label,
                        style: TextStyle(
                          fontSize: label.length == 1 ? 18 : 13,
                          color: selected ? ink : Colors.white,
                        ),
                      ),
                    ),
                  ),
          ),
        ),
      ),
    );
    Widget child = Semantics(
      button: true,
      toggled: modifier ? selected : null,
      enabled: enabled,
      label: tooltip ?? label,
      excludeSemantics: true,
      onTap: tap,
      child: button,
    );
    if (tooltip != null) {
      child = Tooltip(
        message: tooltip,
        excludeFromSemantics: true,
        child: child,
      );
    }
    return Expanded(
      flex: flex,
      child: Padding(padding: const EdgeInsets.all(2.5), child: child),
    );
  }

  Widget row(List<Widget> keys) => Row(children: keys);

  Widget chars(String keys, {bool upper = false}) => row([
    for (final ch in keys.split(''))
      key(upper ? ch.toUpperCase() : ch, input: ch),
  ]);

  @override
  Widget build(BuildContext context) {
    final prefix = terminal?.cursorKeysMode == true ? '\x1bO' : '\x1b[';
    final shift = mods.contains('Shift');
    final backspace = key(
      'Backspace',
      input: '\x7f',
      icon: Icons.backspace_outlined,
      flex: 3,
      tooltip: 'Backspace',
    );
    final rows = switch (layer) {
      _Layer.letters => [
        chars('qwertyuiop', upper: shift),
        row([
          const Spacer(),
          for (final ch in 'asdfghjkl'.split(''))
            key(shift ? ch.toUpperCase() : ch, input: ch),
          const Spacer(),
        ]),
        row([
          key('Shift', flex: 3),
          for (final ch in 'zxcvbnm'.split(''))
            key(shift ? ch.toUpperCase() : ch, input: ch),
          backspace,
        ]),
      ],
      _Layer.numbers => [
        chars('1234567890'),
        chars('-/:;()\$&@"'),
        row([
          key(
            '#+=',
            action: () => setState(() => layer = _Layer.symbols),
            flex: 3,
            tooltip: 'More symbols',
          ),
          for (final ch in '.,?!\'*'.split('')) key(ch, input: ch),
          backspace,
        ]),
      ],
      _Layer.symbols => [
        chars('[]{}#%^*+='),
        chars('_\\|~<>`\'"/'),
        row([
          key(
            '123',
            action: () => setState(() => layer = _Layer.numbers),
            flex: 3,
            tooltip: 'Numbers',
          ),
          for (final ch in '.,?!:;'.split('')) key(ch, input: ch),
          backspace,
        ]),
      ],
    };
    return Material(
      color: const Color(0xff10111a),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(4, 2, 4, 4),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                children: [
                  const SizedBox(width: 8),
                  Expanded(
                    child: Semantics(
                      header: true,
                      child: Text(
                        'Terminal keyboard',
                        style: TextStyle(color: pink, fontSize: 13),
                      ),
                    ),
                  ),
                  if (widget.onMessageBox != null)
                    IconButton(
                      tooltip: 'Message box',
                      onPressed: widget.onMessageBox,
                      icon: const Icon(Icons.chat_bubble_outline),
                    ),
                  if (widget.onClose != null)
                    IconButton(
                      tooltip: 'Close terminal keys',
                      onPressed: widget.onClose,
                      icon: const Icon(Icons.keyboard_hide_outlined),
                    ),
                ],
              ),
              SizedBox(
                height: 2,
                child: pending > 0
                    ? const LinearProgressIndicator(
                        semanticsLabel: 'Sending terminal input',
                      )
                    : null,
              ),
              if (!current)
                Semantics(
                  liveRegion: true,
                  child: Padding(
                    padding: const EdgeInsets.all(4),
                    child: Text(
                      'Connection or console changed. Close and reopen Terminal keys.',
                      style: TextStyle(color: pink),
                    ),
                  ),
                ),
              if (error.isNotEmpty)
                Semantics(
                  liveRegion: true,
                  child: Padding(
                    padding: const EdgeInsets.all(4),
                    child: Text(error, style: TextStyle(color: pink)),
                  ),
                ),
              row([
                key('Esc', input: '\x1b'),
                key('Tab', input: '\t'),
                key('Ctrl'),
                key('Alt'),
                key(
                  'Left',
                  input: '${prefix}D',
                  icon: Icons.keyboard_arrow_left,
                  tooltip: 'Left',
                ),
                key(
                  'Up',
                  input: '${prefix}A',
                  icon: Icons.keyboard_arrow_up,
                  tooltip: 'Up',
                ),
                key(
                  'Down',
                  input: '${prefix}B',
                  icon: Icons.keyboard_arrow_down,
                  tooltip: 'Down',
                ),
                key(
                  'Right',
                  input: '${prefix}C',
                  icon: Icons.keyboard_arrow_right,
                  tooltip: 'Right',
                ),
              ]),
              ...rows,
              row([
                key(
                  layer == _Layer.letters ? '?123' : 'ABC',
                  action: () => setState(
                    () => layer = layer == _Layer.letters
                        ? _Layer.numbers
                        : _Layer.letters,
                  ),
                  flex: 3,
                  tooltip: layer == _Layer.letters
                      ? 'Numbers and symbols'
                      : 'Letters',
                ),
                key('Ctrl+C', input: '\x03', flex: 3),
                key('Space', input: ' ', flex: 8),
                key('Enter', input: '\r', flex: 4, primary: true),
              ]),
            ],
          ),
        ),
      ),
    );
  }
}
