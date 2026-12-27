import 'package:flutter/material.dart';

import '../../account_usage.dart';
import '../../agent_identity.dart';
import '../../dock_style.dart';
import 'glow_tap.dart';
import 'plan_finish.dart';
import 'sliding_text.dart';

const _low = Color(0xffefbc7a);

/// The limits of an account in a steady order: each model group together, the
/// shorter window first.
List<Map> cardWindows(Map? usage) {
  final windows = (usage?['windows'] as List? ?? []).whereType<Map>().toList();
  final groups = [for (final w in windows) w['modelGroup']];
  num minutes(Map w) =>
      w['minutes'] is num ? w['minutes'] as num : double.maxFinite;
  final order = {for (final w in windows) w: windows.indexOf(w)};
  return windows..sort((a, b) {
    final group = groups.indexOf(a['modelGroup']) - groups.indexOf(b['modelGroup']);
    if (group != 0) return group;
    final time = minutes(a).compareTo(minutes(b));
    return time != 0 ? time : order[a]! - order[b]!;
  });
}

String _label(Map window) {
  final label = '${window['label'] ?? ''}';
  return label.isEmpty || label == 'Limit'
      ? windowLabel(window['minutes'])
      : label.replaceAll('5-hour', '5 hours');
}

/// One account to start a console with: its plan and everything it has left.
/// Every card is as wide as the list, whatever its name and limits.
class AccountCard extends StatelessWidget {
  final String provider, name;

  /// The account's entry in the phone's usage list, when the PC has one.
  final Map? usage;

  /// Shown below the name of a card that has no limits.
  final String note;
  final bool autofocus;
  final VoidCallback? onTap;
  const AccountCard({
    super.key,
    required this.provider,
    required this.name,
    required this.onTap,
    this.usage,
    this.note = '',
    this.autofocus = false,
  });

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final plan = planName(usage?['plan']);
    final tier = planTier(provider, plan);
    final windows = cardWindows(usage);
    final check = usage?['check'] is Map ? usage!['check'] as Map : const {};
    final observed = usageDate(check['observedAt']);
    final usedUp = windows.any(
      (w) => w['modelGroup'] == null && usagePercent(w['usedPercent']) == 100,
    );
    final accent = switch (tier) {
      PlanTier.plain => const Color(0xffc9d3e4),
      _ => accountColor(provider),
    };
    return GlowTap(
      onTap: onTap,
      autofocus: autofocus,
      glow: switch (tier) {
        PlanTier.top => const Color(0x40a66bff),
        PlanTier.paid => accent.withValues(alpha: .18),
        PlanTier.plain => null,
      },
      ground: PlanFinish(provider: provider, tier: tier, moving: !usedUp),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                AgentMark(provider, size: 42),
                const SizedBox(width: 12),
                Expanded(
                  child: SlidingText(
                    name,
                    style: const TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                if (plan.isNotEmpty)
                  ConstrainedBox(
                    constraints: BoxConstraints(
                      maxWidth: MediaQuery.sizeOf(context).width * .3,
                    ),
                    child: Padding(
                      padding: const EdgeInsets.only(left: 12),
                      child: Text(
                        plan,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: tier == PlanTier.top ? 20 : 17,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            if (windows.isEmpty && note.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Text(note, style: const TextStyle(color: muted)),
              ),
            if (windows.isNotEmpty)
              LayoutBuilder(
                builder: (context, box) {
                  final columns =
                      windows.length > 1 &&
                          MediaQuery.textScalerOf(context).scale(14) <= 18
                      ? 2
                      : 1;
                  return Column(
                    children: [
                      for (var i = 0; i < windows.length; i += columns)
                        Padding(
                          padding: const EdgeInsets.only(top: 14),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              for (var c = 0; c < columns; c++) ...[
                                if (c > 0) const SizedBox(width: 18),
                                Expanded(
                                  child: i + c < windows.length
                                      ? _Limit(windows[i + c], tier, accent, now)
                                      : const SizedBox(),
                                ),
                              ],
                            ],
                          ),
                        ),
                    ],
                  );
                },
              ),
            if (check['stale'] == true && windows.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(
                  observed == null
                      ? 'Old reading'
                      : 'Last read ${usageAge(observed, now)}',
                  style: const TextStyle(fontSize: 13, color: _low),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _Limit extends StatelessWidget {
  final Map window;
  final PlanTier tier;
  final Color accent;
  final DateTime now;
  const _Limit(this.window, this.tier, this.accent, this.now);

  @override
  Widget build(BuildContext context) {
    final reset = usageDate(window['resetsAt']);
    final passed = reset != null && !reset.isAfter(now);
    final used = passed ? null : usagePercent(window['usedPercent']);
    final left = used == null ? null : 100 - used;
    final total = window['total'], spent = window['used'];
    final counted = left != null && total is num && total > 0 && spent is num;
    final open = window['unlimited'] == true;
    final low = left != null && left <= lowPercent;
    final (value, unit) = switch (null) {
      _ when open => ('No limit', ''),
      _ when window['notApplicable'] == true => ('Not available', ''),
      _ when left == null => ('Unknown', ''),
      _ when counted => (
        percentLabel((total - spent).clamp(0, total).toDouble()),
        'of ${percentLabel(total.toDouble())} left',
      ),
      // 0.4% left must not read as used up.
      _ => ('${left > 0 && left < 1 ? '<1' : left.round()}%', 'left'),
    };
    final color = low ? _low : accent;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(_label(window), style: const TextStyle(fontSize: 14, color: muted)),
        const SizedBox(height: 2),
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Text.rich(
            TextSpan(
              text: value,
              style: TextStyle(
                fontSize: unit.isEmpty ? 20 : 27,
                height: 1.2,
                fontWeight: FontWeight.w700,
                color: low ? _low : null,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
              children: [
                if (unit.isNotEmpty)
                  TextSpan(
                    text: ' $unit',
                    style: const TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w400,
                      color: muted,
                    ),
                  ),
              ],
            ),
          ),
        ),
        if (!open) ...[
          const SizedBox(height: 7),
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: Container(
              height: 7,
              color: const Color(0x2effffff),
              alignment: AlignmentDirectional.centerStart,
              child: FractionallySizedBox(
                widthFactor: (left ?? 0) / 100,
                heightFactor: 1,
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(4),
                    color: color,
                    gradient: tier == PlanTier.top && !low
                        ? const LinearGradient(
                            colors: [
                              Color(0xff7fe9ff),
                              Color(0xffa99bff),
                              Color(0xffff9bdc),
                            ],
                          )
                        : null,
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(height: 6),
          Text(
            usageResetText(window, now),
            style: const TextStyle(fontSize: 13, color: muted),
          ),
        ],
      ],
    );
  }
}
