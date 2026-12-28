import 'package:flutter/material.dart';

import '../../account_usage.dart';
import '../../action_row.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import 'command_target.dart';
import 'continue_chat_sheet.dart';

/// What the account of this console has left once that is little, with the ways
/// to go on. It can be closed, and comes back when the account is used up.
class LowUsageCard extends StatefulWidget {
  const LowUsageCard({
    super.key,
    required this.client,
    required this.session,
    required this.closed,
    required this.onSwitch,
    required this.onContinue,
  });

  final DockClient client;
  final Map<String, dynamic> session;

  /// The accounts whose card was closed. The home screen keeps them.
  final Set<String> closed;
  final void Function(LaunchTarget target, String accountId) onSwitch;
  final ValueChanged<LaunchTarget> onContinue;

  @override
  State<LowUsageCard> createState() => _LowUsageCardState();
}

class _LowUsageCardState extends State<LowUsageCard> {
  @override
  Widget build(BuildContext context) {
    final c = widget.client, session = widget.session;
    final account = consoleAccount(session);
    final usage = c.state['usage'], now = DateTime.now();
    final allowance = accountAllowance(usage, account, now);
    final left = allowance.left;
    if (left == null || left > lowPercent) {
      widget.closed.removeWhere((key) => key.startsWith('$account '));
      return const SizedBox.shrink();
    }
    final key = '$account ${left == 0 ? 'used up' : 'low'}';
    if (!c.connected ||
        widget.closed.contains(key) ||
        !canContinueElsewhere(c, session)) {
      return const SizedBox.shrink();
    }
    // The account with the most left keeps the chat itself, so it comes first.
    final target =
        session['switching'] == true || session['switchBlock'] != null
        ? null
        : switchTargets(session, usage, now)
              .where(
                (item) =>
                    (accountAllowance(usage, item['id'], now).left ?? 0) >
                    lowPercent,
              )
              .firstOrNull;
    void act(void Function(LaunchTarget target) run) =>
        run(LaunchTarget.capture(c, session));
    Text label(String text, bool wide) => wide
        ? Text(text, maxLines: 1, overflow: TextOverflow.ellipsis)
        : Text(text);
    Widget actions({required bool wide}) => ActionRow(
      oneLine: wide,
      children: [
        if (target != null)
          TextButton(
            onPressed: () => act(
              (launch) => widget.onSwitch(launch, target['id'] as String),
            ),
            child: label('Switch to ${target['label']}', wide),
          ),
        TextButton(
          onPressed: () => act(widget.onContinue),
          child: label('Use another agent', wide),
        ),
      ],
    );
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 6, 10, 0),
      child: Material(
        key: const ValueKey('low-usage'),
        color: const Color(0xff11131e),
        borderRadius: BorderRadius.circular(DockRadius.control),
        clipBehavior: Clip.antiAlias,
        child: LayoutBuilder(
          builder: (context, box) {
            // A phone on its side has the width for one line and little height.
            final wide =
                box.maxWidth >= 600 &&
                MediaQuery.textScalerOf(context).scale(10) <= 13;
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.only(left: 14),
                        child: Text(allowance.text),
                      ),
                    ),
                    if (wide)
                      SizedBox(
                        width: box.maxWidth * .54,
                        child: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 4),
                          child: actions(wide: true),
                        ),
                      ),
                    IconButton(
                      tooltip: 'Close limit notice',
                      onPressed: () => setState(() => widget.closed.add(key)),
                      icon: const Icon(Icons.close, color: muted),
                    ),
                  ],
                ),
                if (!wide)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(10, 0, 10, 10),
                    child: actions(wide: false),
                  ),
              ],
            );
          },
        ),
      ),
    );
  }
}
