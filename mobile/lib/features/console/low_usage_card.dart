import 'dart:async';

import 'package:flutter/material.dart';

import '../../account_usage.dart';
import '../../action_row.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import 'command_target.dart';
import 'console_composer.dart' show canChangeModel;
import 'continue_chat_sheet.dart';
import 'limit_card.dart';
import 'limit_wait.dart';

/// What the account of this console has left once that is little, with the ways
/// to go on. It can be closed, and comes back when the account is used up and
/// when the chat waits to go on by itself.
class LowUsageCard extends StatefulWidget {
  const LowUsageCard({
    super.key,
    required this.client,
    required this.session,
    required this.closed,
    required this.onModel,
    required this.onSwitch,
    required this.onContinue,
    required this.onWait,
  });

  final DockClient client;
  final Map<String, dynamic> session;

  /// The limits whose card was closed. The home screen keeps them.
  final Set<String> closed;
  final VoidCallback onModel;
  final void Function(LaunchTarget target, String accountId) onSwitch;
  final ValueChanged<LaunchTarget> onContinue;
  final void Function(LaunchTarget target, String method) onWait;

  @override
  State<LowUsageCard> createState() => _LowUsageCardState();
}

class _LowUsageCardState extends State<LowUsageCard> {
  /// The button for waiting then stops it in the same place, so the second of
  /// two quick taps does nothing.
  Timer? _rest;

  void _wait(LaunchTarget target, String method) {
    if (_rest?.isActive ?? false) return;
    _rest = Timer(const Duration(milliseconds: 700), () {});
    widget.onWait(target, method);
  }

  @override
  void dispose() {
    _rest?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.client, session = widget.session;
    final limit = '${consoleAccount(session)} ${session['limitGroup'] ?? ''}';
    final usage = c.state['usage'], now = DateTime.now();
    final allowance = consoleAllowance(session, usage, now);
    final left = allowance.left, low = left != null && left <= lowPercent;
    final note = goesOnText(session, now), wait = limitWait(c, session, allowance);
    final waiting = '$limit ${session['id']} waits';
    if (note.isEmpty) {
      widget.closed.remove(waiting);
      if (!low) {
        widget.closed.removeWhere((key) => key.startsWith('$limit '));
        return const SizedBox.shrink();
      }
    }
    final key = note.isNotEmpty ? waiting : '$limit ${left == 0 ? 'used up' : 'low'}';
    if (!c.connected ||
        widget.closed.contains(key) ||
        !canContinueElsewhere(c, session)) {
      return const SizedBox.shrink();
    }
    // The account with the most left keeps the chat itself, so it comes first.
    final target =
        !low || session['switching'] == true || session['switchBlock'] != null
        ? null
        : switchTargets(session, usage, now)
              .where(
                (item) =>
                    (accountAllowance(usage, item['id'], now).left ?? 0) >
                    lowPercent,
              )
              .firstOrNull;
    final models =
        low && canChangeModel(session) && hasOtherModels(session, usage, now);
    void act(void Function(LaunchTarget target) run) =>
        run(LaunchTarget.capture(c, session));
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 6, 10, 0),
      child: LimitNotice(
        key: const ValueKey('low-usage'),
        limit: low ? allowance : null,
        note: note,
        close: IconButton(
          tooltip: 'Close limit notice',
          onPressed: () => setState(() => widget.closed.add(key)),
          icon: const Icon(Icons.close, color: muted),
        ),
        actions: (oneLine) => ActionRow(
          oneLine: oneLine,
          children: [
            for (final (text, press) in [
              if (wait != null)
                (wait.label, () => act((launch) => _wait(launch, wait.method))),
              if (models) ('Change model', widget.onModel),
              if (target != null)
                (
                  'Switch to ${target['label']}',
                  () => act(
                    (launch) => widget.onSwitch(launch, target['id'] as String),
                  ),
                ),
              if (low) ('Use another agent', () => act(widget.onContinue)),
            ])
              TextButton(
                onPressed: press,
                // Three buttons beside the limit are narrow, and as high as it.
                child: Text(
                  text,
                  maxLines: oneLine ? 2 : null,
                  overflow: oneLine ? TextOverflow.ellipsis : null,
                  textAlign: TextAlign.center,
                ),
              ),
          ],
        ),
      ),
    );
  }
}
