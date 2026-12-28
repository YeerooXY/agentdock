import 'package:flutter/material.dart';

import 'dock_style.dart';
import 'agent_identity.dart';

DateTime? usageDate(dynamic value) {
  if (value is! num || !value.isFinite || value <= 0) return null;
  try {
    return DateTime.fromMillisecondsSinceEpoch(value.toInt()).toLocal();
  } on ArgumentError {
    return null;
  }
}

double? usagePercent(dynamic value) =>
    value is num && value.isFinite && value >= 0 && value <= 100
    ? value.toDouble()
    : null;

String percentLabel(double value) =>
    value.toStringAsFixed(value == value.roundToDouble() ? 0 : 1);

Color accountColor(String provider) =>
    ['codex', 'openai'].contains(provider.toLowerCase())
    ? blue
    : AgentIdentity.of(provider).color;

class AccountProviderHeader extends StatelessWidget {
  final String provider, name;
  const AccountProviderHeader({
    super.key,
    required this.provider,
    required this.name,
  });

  @override
  Widget build(BuildContext context) => Row(
    children: [
      AgentMark(provider, size: 32),
      const SizedBox(width: 12),
      Expanded(
        child: Text(
          name,
          style: TextStyle(
            fontSize: 20,
            color: accountColor(provider),
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
    ],
  );
}

String windowLabel(dynamic minutes) => switch (minutes) {
  300 => '5 hours',
  10080 => 'Weekly',
  1440 => 'Daily',
  num n when n.isFinite && n > 0 => '$n minutes',
  _ => 'Account window',
};

String localUsageDate(BuildContext context, DateTime value) {
  final labels = MaterialLocalizations.of(context);
  final time = labels.formatTimeOfDay(
    TimeOfDay.fromDateTime(value),
    alwaysUse24HourFormat: MediaQuery.alwaysUse24HourFormatOf(context),
  );
  return '${labels.formatShortDate(value)} at $time';
}

// Same rules as the desktop Usage page (src/app.js): durations read "1d 13h",
// "5h 1m" or "12m" with no zero units; time until a reset rounds up and time
// since a reading rounds down.
String usageSpan(Duration value, {bool roundUp = true}) {
  final ms = value.inMilliseconds;
  final minutes = (roundUp ? (ms / 60000).ceil() : (ms / 60000).floor()).clamp(1, 1 << 30);
  final d = minutes ~/ 1440, h = (minutes % 1440) ~/ 60, m = minutes % 60;
  if (d > 0) return h > 0 ? '${d}d ${h}h' : '${d}d';
  if (h > 0) return m > 0 ? '${h}h ${m}m' : '${h}h';
  return '${m}m';
}

String usageAge(DateTime observed, DateTime now) {
  final age = now.difference(observed);
  return age.inSeconds < 60 ? 'just now' : '${usageSpan(age, roundUp: false)} ago';
}

String usageResetText(Map<dynamic, dynamic> window, DateTime now) {
  if (window['unlimited'] == true) return 'No limit';
  final reset = usageDate(window['resetsAt']);
  if (reset != null) return reset.isAfter(now) ? 'Resets in ${usageSpan(reset.difference(now))}' : 'Reset passed, refresh needed';
  if (window['resetLabel'] is String && (window['resetLabel'] as String).isNotEmpty) return window['resetLabel'] as String;
  final minutes = window['minutes'];
  if (minutes is num && minutes > 0) return 'Resets in ${usageSpan(Duration(minutes: minutes.toInt()))}';
  return 'Reset time unknown';
}

/// Tightest limit first; limits without a known value last.
List<Map<dynamic, dynamic>> sortedUsageWindows(List<Map<dynamic, dynamic>> windows) {
  double rank(Map<dynamic, dynamic> w) {
    final used = usagePercent(w['usedPercent']);
    return w['unlimited'] == true || used == null ? 101 : 100 - used;
  }
  return [...windows]..sort((a, b) => rank(a).compareTo(rank(b)));
}

const _usageStatus = {
  'sign-in': signInNeeded, 'missing-key': 'Add key', 'not-installed': 'Not installed',
  'unsupported': 'Unsupported', 'limited': 'Try later', 'timeout': 'Timed out', 'unavailable': 'Unavailable',
  'not-isolated': 'Not isolated', 'no-quota': 'No quota', 'inactive': 'Other account open', 'stale': 'Stale',
};
const _staleWhy = {
  'check-failed': 'The last check failed.', 'no-observation': 'No reading time.',
  'reset-passed': 'A reset time has passed.', 'age': 'No recent check.',
};

/// The status chip text, or '' when current. Status comes from the PC.
String usageStatusLabel(Map<dynamic, dynamic> check) {
  final status = '${check['status'] ?? ''}';
  if (check.isEmpty) return 'Not checked';
  if (status == 'current' || status == 'refreshing') return '';
  if (status == 'unsupported' && check['reason'] == 'no-source') return 'No quota source';
  return _usageStatus[status] ?? 'Not checked';
}

/// What an account has left. [left] is null while it is unknown, [limit] names
/// the limit, [back] is the time until it is full again, such as "4h 12m", or
/// empty. [text] says everything in one line.
typedef Allowance = ({
  double? left,
  String text,
  String limit,
  String back,
  bool old,
});

/// "Gemini weekly" is the weekly limit of the Gemini models. The limit of a
/// whole account has no owner.
({String owner, String span}) limitParts(String limit) {
  final parts = RegExp(
    r'^(.*?)\s*\b(weekly|daily|monthly|\d+[- ]hours?)$',
    caseSensitive: false,
  ).firstMatch(limit);
  if (parts == null) return (owner: '', span: limit);
  final span = parts[2]!.toLowerCase().replaceFirst(
    RegExp(r'[- ]hours?$'),
    '-hour',
  );
  return (
    owner: parts[1]!.replaceAll(' / ', ' and '),
    span: '${span[0].toUpperCase()}${span.substring(1)} limit',
  );
}

const limitsUnknown = 'Limits not checked yet', signInNeeded = 'Sign in needed';

/// Some agents have no limits that Paddock can read.
const limitsUnreadable = 'Limits unknown';

/// From here on an account counts as nearly used up.
const lowPercent = 10;

/// Whether this console can go on in another account of the same agent.
bool canSwitchAccount(Map<String, dynamic> session) =>
    session['taskId'] == null &&
    (session['switchMethod'] == 'resume' ||
        (session['switchMethod'] == null &&
            ['codex', 'claude'].contains(session['provider']))) &&
    session['draftSupported'] == true;

/// The signed-in accounts this console can switch to, the most left first and
/// unknown ones last.
List<Map> switchTargets(
  Map<String, dynamic> session,
  Object? usage,
  DateTime now,
) {
  if (!canSwitchAccount(session)) return const [];
  double left(Map target) =>
      accountAllowance(usage, target['id'], now).left ?? -1;
  return (session['switchTargets'] as List? ?? [])
      .whereType<Map>()
      .where((target) => target['ready'] == true)
      .toList()
    ..sort((a, b) => left(b).compareTo(left(a)));
}

/// The account of a console. One without a name of its own uses the default.
String consoleAccount(Map<String, dynamic> session) =>
    '${session['accountId'] ?? '${session['provider']}:default'}';

Allowance consoleAllowance(
  Map<String, dynamic> session,
  Object? usage,
  DateTime now,
) => accountAllowance(
  usage,
  consoleAccount(session),
  now,
  group: session['limitGroup'],
);

Map? _account(Object? usage, Object? id) => (usage is List ? usage : const [])
    .whereType<Map>()
    .where((item) => item['id'] == id)
    .firstOrNull;

/// Whether this console's account has models that count against another limit
/// than the one in use, and nothing says that those are used up as well.
bool hasOtherModels(Map<String, dynamic> session, Object? usage, DateTime now) {
  final own = session['limitGroup'], id = consoleAccount(session);
  if (own == null) return false;
  final others = {
    for (final window in _account(usage, id)?['windows'] as List? ?? const [])
      if (window case {'modelGroup': final String group} when group != own) group,
  };
  return others.isEmpty ||
      others.any((group) {
        final left = accountAllowance(usage, id, now, group: group).left;
        return left == null || left > lowPercent;
      });
}

/// What an account has left, in the words of the PC's switch menu
/// (src/account-allowance.js). With the model [group] that a console uses, only
/// the limits of that group count.
Allowance accountAllowance(
  Object? usage,
  Object? accountId,
  DateTime now, {
  Object? group,
}) {
  Allowance plain(String text, [double? left]) =>
      (left: left, text: text, limit: '', back: '', old: false);
  final unknown = plain(limitsUnknown);
  final account = _account(usage, accountId);
  if (account == null) return unknown;
  final provider = '${account['provider'] ?? ''}';
  final check = account['check'] is Map ? account['check'] as Map : const {};
  // A limit of one model does not stop the whole Claude or Codex account.
  final oneModel = RegExp(r'^model-|^seven_day_(?:opus|sonnet|oauth_apps)$');
  final windows = (account['windows'] is List ? account['windows'] as List : const [])
      .whereType<Map>()
      .where(
        // One that has reset since it was read says nothing about now.
        (w) => usageDate(w['resetsAt'])?.isAfter(now) != false,
      )
      .where(
        (w) => ['codex', 'claude'].contains(provider)
            ? w['modelGroup'] == null && !oneModel.hasMatch('${w['key'] ?? ''}')
            : group == null ||
                  w['modelGroup'] == null ||
                  w['modelGroup'] == group,
      )
      .toList();
  if (windows.isEmpty) {
    return switch (check['status']) {
      'sign-in' => plain(signInNeeded),
      'no-quota' => plain('No limit', 100),
      'unsupported' || 'not-isolated' => plain(limitsUnreadable),
      _ => unknown,
    };
  }
  final limits = provider == 'copilot'
      ? [
          windows.where((w) => w['key'] == 'chat').firstOrNull ??
              windows.first,
        ]
      : windows.where((w) => w['modelGroup'] == windows.first['modelGroup']).toList();
  final main = sortedUsageWindows(limits).first;
  if (main['unlimited'] == true) return plain('No limit', 100);
  final used = usagePercent(main['usedPercent']);
  // Limits of one account can differ in age. An older PC only has the check's.
  final stale = main.containsKey('staleReason')
      ? main['staleReason']
      : check['stale'] == true
      ? check['staleReason'] ?? 'age'
      : null;
  if (used == null) return unknown;
  final old = stale != null && stale != 'reset-passed';
  final reset = usageDate(main['resetsAt']);
  final back = reset != null && reset.isAfter(now)
      ? usageSpan(reset.difference(now))
      : '';
  final label = main['label'];
  final limit = label is String && label.isNotEmpty
      ? label
      : windowLabel(main['minutes']);
  final left = 100 - used;
  // A last bit of a limit is not shown as nothing.
  final amount = left < 1 ? '<1' : '${left.round()}';
  final parts = [
    '${left == 0 ? 'Used up' : '$amount% left'} ($limit)',
    if (back.isNotEmpty) 'resets in $back',
    if (old) 'old reading',
  ];
  return (
    left: left,
    text: parts.join(', '),
    limit: limit,
    back: back,
    old: old,
  );
}

/// Why a stale reading is shown; the PC's own message for an open other account.
String usageStaleReason(Map<dynamic, dynamic> check) {
  if (check['stale'] != true) return '';
  if (check['failure'] == 'inactive') return '${check['message'] ?? ''}';
  return [
    _staleWhy['${check['staleReason']}'] ?? '',
    if (check['failure'] != null) '${_usageStatus['${check['failure']}'] ?? check['failure']}.',
  ].where((part) => part.isNotEmpty).join(' ');
}

class AccountUsageCard extends StatelessWidget {
  final Map<dynamic, dynamic> account;
  const AccountUsageCard({super.key, required this.account});

  @override
  Widget build(BuildContext context) {
    final provider = '${account['provider'] ?? ''}';
    final accent = accountColor(provider);
    final now = DateTime.now(), observed = usageDate(account['observedAt']);
    final check = account['usageCheck'] is Map
        ? account['usageCheck'] as Map
        : const {};
    final windows = sortedUsageWindows(
      (account['windows'] is List ? account['windows'] as List : [])
          .whereType<Map>()
          .toList(),
    );
    final checking = check['checking'] == true || check['status'] == 'refreshing';
    final status = usageStatusLabel(check);
    final reason = usageStaleReason(check);
    final stale = check['stale'] == true;
    final checked = usageDate(check['checkedAt']);
    return DockFrame(
      background: Color.alphaBlend(
        accent.withValues(alpha: .04),
        const Color(0xff0b0c14),
      ),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // One fixed line above the name, so the card keeps its height
            // while a check runs.
            Text(
              checking
                  ? 'Checking now'
                  : observed != null
                  ? 'Last refreshed: ${usageAge(observed, now)}'
                  : checked != null
                  ? 'Last checked: ${usageAge(checked, now)}'
                  : 'Not checked yet',
              style: const TextStyle(fontSize: 12, color: muted),
            ),
            const SizedBox(height: 6),
            AccountProviderHeader(
              provider: provider,
              name:
                  '${account['accountLabel'] ?? account['name'] ?? account['provider'] ?? 'Account'}',
            ),
            if (status.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(
                  status,
                  style: TextStyle(fontSize: 12, color: stale ? pink : muted, fontWeight: FontWeight.w600),
                ),
              ),
            if (reason.isNotEmpty)
              Text(reason, style: const TextStyle(fontSize: 12, color: muted)),
            if (windows.isEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 16),
                child: Text(
                  '${check['message'] ?? 'Refresh to check account usage.'}',
                  style: const TextStyle(color: muted),
                ),
              ),
            if (windows.isNotEmpty && '${check['message'] ?? ''}'.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(
                  '${check['message']}',
                  style: const TextStyle(color: muted),
                ),
              ),
            for (final window in windows)
              Padding(
                padding: const EdgeInsets.only(top: 20),
                child: UsageWindow(window: window, accent: accent),
              ),
          ],
        ),
      ),
    );
  }
}

class UsageWindow extends StatelessWidget {
  final Map<dynamic, dynamic> window;
  final Color? _accent;
  Color get accent => _accent ?? blue;
  const UsageWindow({super.key, required this.window, Color? accent})
    // ignore: prefer_initializing_formals
    : _accent = accent;

  @override
  Widget build(BuildContext context) {
    final used = usagePercent(window['usedPercent']);
    final remaining = used == null ? null : 100 - used;
    final label = '${window['label'] ?? windowLabel(window['minutes'])}';
    final unlimited = window['unlimited'] == true;
    final notApplicable = window['notApplicable'] == true;
    final amount = notApplicable
        ? 'Not applicable'
        : unlimited
        ? 'Unlimited'
        : remaining == null
        ? 'Unknown'
        : '${percentLabel(remaining)}% left';
    final color = remaining != null && remaining <= 10
        ? const Color(0xffefbc7a)
        : accent;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: double.infinity,
          child: Wrap(
            alignment: WrapAlignment.spaceBetween,
            spacing: 16,
            runSpacing: 4,
            children: [
              Text(label, style: const TextStyle(fontWeight: FontWeight.w500)),
              Text(
                amount,
                style: TextStyle(color: color, fontWeight: FontWeight.w600),
              ),
            ],
          ),
        ),
        const SizedBox(height: 10),
        if (!unlimited && !notApplicable)
          Semantics(
            label: '$label allowance remaining',
            value: amount,
            child: ExcludeSemantics(
              child: ClipRRect(
                borderRadius: BorderRadius.circular(DockRadius.small),
                child: Container(
                  width: double.infinity,
                  height: 10,
                  color: const Color(0xff2b2d40),
                  alignment: AlignmentDirectional.centerStart,
                  child: FractionallySizedBox(
                    key: const ValueKey('usage-bar'),
                    widthFactor: (remaining ?? 0) / 100,
                    heightFactor: 1,
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        gradient: LinearGradient(
                          colors: [color.withValues(alpha: .8), color],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        const SizedBox(height: 8),
        Text(
            usageResetText(window, DateTime.now()),
            style: const TextStyle(fontSize: 12, color: muted, height: 1.4),
          ),
      ],
    );
  }
}
