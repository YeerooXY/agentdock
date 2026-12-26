import 'package:flutter/material.dart';

import '../../account_usage.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import '../previews/chat_preview.dart';
import 'command_target.dart';
import 'console_terminal_pane.dart';

/// The app bar's More options menu.
///
/// Console items act on the launch that was showing when the menu opened.
/// That launch is pinned, so a console change while the menu is open cannot
/// redirect a rename, project change or account switch to another console.
class ConsoleMoreMenu extends StatefulWidget {
  const ConsoleMoreMenu({
    super.key,
    required this.client,
    required this.consoleItems,
    required this.current,
    required this.chatShown,
    required this.onOpened,
    required this.onCode,
    required this.onManage,
    required this.onSwitchAccount,
    required this.onSetupAccount,
    required this.onApp,
    required this.onView,
    required this.onConsoleAction,
  });

  final DockClient client;

  /// Whether console items are shown (the console page with a console open).
  final bool consoleItems;

  /// The console showing now, or null on the overview.
  final Map<String, dynamic>? current;
  final bool Function() chatShown;
  final VoidCallback onOpened;
  final ValueChanged<LaunchTarget> onCode;
  final void Function(String action, LaunchTarget target) onManage;
  final void Function(LaunchTarget target, String accountId) onSwitchAccount;
  final void Function(LaunchTarget target, String accountId) onSetupAccount;
  final VoidCallback onApp;
  final ValueChanged<Map<String, dynamic>> onView;
  final void Function(String action, Map<String, dynamic> session)
  onConsoleAction;

  @override
  State<ConsoleMoreMenu> createState() => _ConsoleMoreMenuState();
}

class _ConsoleMoreMenuState extends State<ConsoleMoreMenu> {
  LaunchTarget? pinned;

  void _tell(String message) =>
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(message)));

  void _selected(String action) {
    final c = widget.client, current = widget.current;
    final target = pinned;
    pinned = null;
    if (action == 'code') {
      if (target != null &&
          c.activePC == target.pc &&
          c.generation == target.generation &&
          c.connected) {
        widget.onCode(target);
      }
      return;
    }
    if (action == 'rename' || action == 'project') {
      if (target != null) {
        widget.onManage(action, target);
      } else {
        _tell('This console changed. Open its menu again.');
      }
      return;
    }
    const setup = 'account-setup:', change = 'account-switch:';
    if (action.startsWith(change) || action.startsWith(setup)) {
      if (target == null) {
        _tell('Console changed. Open its account menu again.');
      } else if (action.startsWith(setup)) {
        widget.onSetupAccount(target, action.substring(setup.length));
      } else {
        widget.onSwitchAccount(target, action.substring(change.length));
      }
      return;
    }
    if (action == 'app') widget.onApp();
    if (action == 'view' && current != null) {
      widget.onView(Map<String, dynamic>.from(current));
    }
    if (current != null) widget.onConsoleAction(action, current);
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.client;
    final menuSession = pinned?.session ?? widget.current;
    return PopupMenuButton<String>(
      tooltip: 'More options',
      icon: Icon(Icons.more_vert, color: pink),
      onOpened: () {
        final current = widget.current;
        pinned = current == null ? null : LaunchTarget.capture(c, current);
        widget.onOpened();
      },
      onCanceled: () => pinned = null,
      onSelected: _selected,
      itemBuilder: (_) => [
        if (widget.consoleItems && menuSession != null)
          ..._consoleItems(c, menuSession),
        const PopupMenuItem(value: 'app', child: Text('App & connection')),
      ],
    );
  }

  List<PopupMenuEntry<String>> _consoleItems(
    DockClient c,
    Map<String, dynamic> session,
  ) {
    final worker = session['taskId'] != null;
    final readyTargets = (session['switchTargets'] as List? ?? [])
        .whereType<Map>()
        .where((target) => target['ready'] == true)
        .toList();
    // Why the account cannot change now, in the PC's words.
    final blocked = session['switching'] == true
        ? '${session['switchTitle'] ?? 'Switching'}, ${'${session['switchStep'] ?? 'in progress'}'.toLowerCase()}'
        : session['switchBlock'] as String?;
    final usage = c.state['usage'], now = DateTime.now();
    ({double? left, String text}) allowance(Object? id) =>
        accountAllowance(usage, id, now);
    // The account with the most left comes first; unknown ones come last.
    readyTargets.sort(
      (a, b) => (allowance(b['id']).left ?? -1).compareTo(
        allowance(a['id']).left ?? -1,
      ),
    );
    PopupMenuItem<String> current() => PopupMenuItem(
      enabled: false,
      child: _account(
        'Account, ${session['accountLabel']}',
        allowance(session['accountId']),
      ),
    );
    return [
      if (c.supports('code.read') &&
          session['remote'] == null &&
          !['code', 'web'].contains(session['purpose']))
        PopupMenuItem(
          value: 'code',
          enabled: c.connected,
          child: const Text('Code'),
        ),
      if (c.supports('console.manage') && !worker) ...[
        PopupMenuItem(
          value: 'rename',
          enabled: c.connected && session['alive'] == true,
          child: const Text('Rename'),
        ),
        PopupMenuItem(
          value: 'project',
          enabled: c.connected && session['alive'] == true,
          child: const Text('Project'),
        ),
      ],
      if (!worker &&
          (session['switchMethod'] == 'resume' ||
              (session['switchMethod'] == null &&
                  ['codex', 'claude'].contains(session['provider']))) &&
          session['draftSupported'] == true) ...[
        if (session['accountLabel'] is String) current(),
        for (final target in readyTargets)
          PopupMenuItem(
            value: 'account-switch:${target['id']}',
            enabled: blocked == null,
            child: _account(
              'Switch to ${target['label']}',
              allowance(target['id']),
              blocked: blocked,
            ),
          ),
        for (final target in readyTargets)
          PopupMenuItem(
            value: 'account-setup:${target['id']}',
            enabled: blocked == null,
            child: Text('Set up ${target['label']}'),
          ),
      ] else if (session['accountLabel'] is String)
        current(),
      if (ChatPreview.ofChat(c, session['consoleKey']).isNotEmpty)
        const PopupMenuItem(value: 'previews', child: Text('Previews')),
      if (ConsoleTerminalPane.chatAvailable(c, session))
        widget.chatShown()
            ? const PopupMenuItem(
                value: 'terminal',
                child: Text('Show terminal'),
              )
            : const PopupMenuItem(value: 'chat', child: Text('Show chat')),
      const PopupMenuItem(value: 'view', child: Text('View options')),
      PopupMenuItem(
        value: 'keyboard',
        enabled: c.connected && !worker,
        child: const Text('Type directly in terminal'),
      ),
      PopupMenuItem(
        value: 'close',
        enabled: c.connected,
        child: Text(worker ? 'Stop worker' : 'Close console'),
      ),
      const PopupMenuDivider(),
    ];
  }

  Widget _account(
    String title,
    ({double? left, String text}) allowance, {
    String? blocked,
  }) {
    final low = (allowance.left ?? 100) <= 10;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(title),
          Text(
            allowance.text,
            style: TextStyle(fontSize: 12, color: low ? pink : muted),
          ),
          if (blocked != null)
            Text(blocked, style: const TextStyle(fontSize: 12, color: muted)),
        ],
      ),
    );
  }
}
