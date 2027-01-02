import 'package:flutter/material.dart';

import '../../account_usage.dart';
import '../../agent_identity.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import '../previews/chat_preview.dart';
import 'command_target.dart';
import 'console_terminal_pane.dart';
import 'continue_chat_sheet.dart';
import 'limit_wait.dart';

const _green = Color(0xff74c69a),
    _amber = Color(0xffefbc7a),
    _red = Color(0xffff8a94),
    _sky = Color(0xff7fc4ff),
    _violet = Color(0xffb9a8ff);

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
    required this.onContinue,
    required this.onWait,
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
  final ValueChanged<LaunchTarget> onContinue;
  final void Function(LaunchTarget target, String method) onWait;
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
    if (action == 'continue') {
      if (target != null) {
        widget.onContinue(target);
      } else {
        _tell('This console changed. Open its menu again.');
      }
      return;
    }
    if (action.startsWith('waits.')) {
      if (target != null) {
        widget.onWait(target, action);
      } else {
        _tell('This console changed. Open its menu again.');
      }
      return;
    }
    const change = 'account-switch:';
    if (action.startsWith(change)) {
      if (target == null) {
        _tell('Console changed. Open its account menu again.');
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
      constraints: const BoxConstraints(minWidth: 264, maxWidth: 328),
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
        // On a console it is only needed to connect again. The overview and the
        // other pages always have it.
        if (!widget.consoleItems || menuSession == null || !c.connected)
          PopupMenuItem(
            value: 'app',
            child: _line(
              _icon(Icons.phonelink_setup, _sky),
              'App & connection',
            ),
          ),
      ],
    );
  }

  List<PopupMenuEntry<String>> _consoleItems(
    DockClient c,
    Map<String, dynamic> session,
  ) {
    final worker = session['taskId'] != null;
    // Why the account cannot change now, in the PC's words.
    final blocked = session['switching'] == true
        ? '${session['switchTitle'] ?? 'Switching'}, ${'${session['switchStep'] ?? 'in progress'}'.toLowerCase()}'
        : session['switchBlock'] as String?;
    final usage = c.state['usage'], now = DateTime.now();
    Allowance allowance(Object? id) => accountAllowance(usage, id, now);
    final readyTargets = switchTargets(session, usage, now);
    final own = consoleAllowance(session, usage, now);
    final wait = limitWait(c, session, own), waits = goesOnText(session, now);
    final project = (c.state['projects'] as List? ?? const [])
        .whereType<Map>()
        .where((item) => item['id'] == session['projectId'])
        .firstOrNull;
    final color = project?['color'] is String
        ? int.tryParse((project!['color'] as String).replaceFirst('#', ''), radix: 16)
        : null;
    final mark = AgentMark('${session['provider']}', size: 32);
    final hasAccount = session['accountLabel'] is String;
    return [
      if (hasAccount)
        PopupMenuItem(
          enabled: false,
          child: _account(
            mark,
            'Account, ${session['accountLabel']}',
            own,
          ),
        ),
      if (wait != null)
        PopupMenuItem(
          value: wait.method,
          enabled: c.connected,
          child: _line(
            _icon(
              waits.isEmpty ? Icons.play_arrow_rounded : Icons.stop_rounded,
              _amber,
            ),
            wait.label,
            more: waits.isEmpty ? null : waits,
          ),
        ),
      for (final target in readyTargets)
        PopupMenuItem(
          value: 'account-switch:${target['id']}',
          enabled: blocked == null,
          child: _account(
            mark,
            'Switch to ${target['label']}',
            allowance(target['id']),
            blocked: blocked,
          ),
        ),
      if (canContinueElsewhere(c, session))
        PopupMenuItem(
          value: 'continue',
          enabled: c.connected,
          child: _line(_icon(Icons.fork_right, _violet), continueTitle),
        ),
      if (hasAccount || readyTargets.isNotEmpty) const PopupMenuDivider(),
      if (ChatPreview.ofChat(c, session['consoleKey']).isNotEmpty)
        PopupMenuItem(
          value: 'previews',
          child: _line(_icon(Icons.image_outlined, _violet), 'Previews'),
        ),
      if (c.supports('code.read') &&
          session['remote'] == null &&
          !['code', 'web'].contains(session['purpose']))
        PopupMenuItem(
          value: 'code',
          enabled: c.connected,
          child: _line(_icon(Icons.code, _sky), 'Code'),
        ),
      if (ConsoleTerminalPane.chatAvailable(c, session))
        widget.chatShown()
            ? PopupMenuItem(
                value: 'terminal',
                child: _line(_icon(Icons.terminal, _green), 'Show terminal'),
              )
            : PopupMenuItem(
                value: 'chat',
                child: _line(_icon(Icons.forum_outlined, _green), 'Show chat'),
              ),
      if (c.supports('console.manage') && !worker) ...[
        PopupMenuItem(
          value: 'project',
          enabled: c.connected && session['alive'] == true,
          child: _line(
            _icon(
              Icons.folder_outlined,
              color == null ? blue : Color(0xff000000 | color),
            ),
            'Project',
            detail: '${project?['name'] ?? ''}',
          ),
        ),
        PopupMenuItem(
          value: 'rename',
          enabled: c.connected && session['alive'] == true,
          child: _line(_icon(Icons.edit_outlined, _amber), 'Rename'),
        ),
      ],
      PopupMenuItem(
        value: 'view',
        child: _line(_icon(Icons.text_fields, _sky), 'View options'),
      ),
      const PopupMenuDivider(),
      PopupMenuItem(
        value: 'close',
        enabled: c.connected,
        child: _line(
          _icon(worker ? Icons.stop_circle_outlined : Icons.close, _red),
          worker ? 'Stop worker' : 'Close console',
          color: _red,
        ),
      ),
    ];
  }

  Widget _account(
    Widget mark,
    String title,
    Allowance allowance, {
    String? blocked,
  }) => _line(
    mark,
    title,
    detail: allowance.text,
    detailColor: switch (allowance.left) {
      null => muted,
      <= lowPercent => _red,
      <= 50 => _amber,
      _ => _green,
    },
    more: blocked,
  );

  Widget _icon(IconData icon, Color color) => DecoratedBox(
    decoration: BoxDecoration(
      color: color.withValues(alpha: .16),
      borderRadius: BorderRadius.circular(DockRadius.small),
    ),
    child: SizedBox.square(
      dimension: 32,
      child: Icon(icon, size: 20, color: color),
    ),
  );

  Widget _line(
    Widget picture,
    String title, {
    Color? color,
    String detail = '',
    Color detailColor = muted,
    String? more,
  }) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 6),
    child: Row(
      children: [
        ExcludeSemantics(child: picture),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(title, style: TextStyle(color: color)),
              if (detail.isNotEmpty)
                Text(
                  detail,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12, color: detailColor),
                ),
              if (more != null)
                Text(more, style: const TextStyle(fontSize: 12, color: muted)),
            ],
          ),
        ),
      ],
    ),
  );
}
