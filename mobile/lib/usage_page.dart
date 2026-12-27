import 'dart:async';

import 'package:flutter/material.dart';

import 'account_usage.dart';
import 'dock_client.dart';
import 'dock_style.dart';

class UsagePage extends StatefulWidget {
  final DockClient client;
  const UsagePage({super.key, required this.client});
  @override
  State<UsagePage> createState() => _UsagePageState();
}

class _UsagePageState extends State<UsagePage> {
  Map<String, dynamic>? usage;
  String usageError = '';
  bool loading = false;
  bool wasConnected = false, refreshPending = false;
  Timer? usageTimer;

  @override
  void initState() {
    super.initState();
    wasConnected = widget.client.connected;
    widget.client.addListener(connectionChanged);
    loadUsage();
    usageTimer = Timer.periodic(const Duration(minutes: 2), (_) {
      if (mounted && widget.client.connected) loadUsage();
    });
  }

  void connectionChanged() {
    final connected = widget.client.connected;
    if (connected && !wasConnected) {
      if (loading) {
        refreshPending = true;
      } else {
        loadUsage();
      }
    }
    wasConnected = connected;
  }

  @override
  void dispose() {
    usageTimer?.cancel();
    widget.client.removeListener(connectionChanged);
    super.dispose();
  }

  Future<void> loadUsage() async {
    if (loading) return;
    setState(() {
      loading = true;
      usageError = '';
    });
    try {
      var next = await widget.client.request('usage', {
        'refresh': true,
      }) as Map<String, dynamic>;
      if (mounted) setState(() => usage = next);
      final deadline = DateTime.now().add(const Duration(seconds: 70));
      while (mounted &&
          next['refreshing'] == true &&
          DateTime.now().isBefore(deadline)) {
        await Future<void>.delayed(const Duration(seconds: 1));
        if (!mounted) return;
        next = await widget.client.request('usage') as Map<String, dynamic>;
        if (mounted) setState(() => usage = next);
      }
      if (mounted && next['refreshing'] == true) {
        setState(
          () => usageError =
              'Some accounts are still being checked. Refresh again shortly.',
        );
      }
    } catch (_) {
      if (mounted) {
        setState(
          () => usageError = widget.client.connected
              ? 'Could not refresh usage. Try again.'
              : 'Connect to your PC to refresh usage.',
        );
      }
    } finally {
      if (mounted) setState(() => loading = false);
      if (mounted && refreshPending && widget.client.connected) {
        refreshPending = false;
        loadUsage();
      }
    }
  }

  Widget panel(Widget child) => Padding(
    padding: const EdgeInsets.only(top: 14),
    child: DockFrame(
      child: Padding(padding: const EdgeInsets.all(18), child: child),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final c = widget.client;
    // The PC marks subscriptions that are not set up (or hidden) visible: false.
    final limits = (usage?['limits'] is List ? usage!['limits'] as List : [])
        .whereType<Map>()
        .where((x) => x['visible'] != false);
    final accounts =
        (usage?['accounts'] is List ? usage!['accounts'] as List : [])
            .whereType<Map>()
            .where((x) => x['visible'] != false);
    final panels = <Widget>[
      Row(
        children: [
          const Expanded(
            child: Text(
              'Each account shares its limits across all your consoles.',
              style: TextStyle(color: muted, fontSize: 12),
            ),
          ),
          IconButton(
            tooltip: 'Refresh usage',
            onPressed: loading || !c.connected ? null : loadUsage,
            icon: loading
                ? const SizedBox(
                    width: 20,
                    height: 20,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      semanticsLabel: 'Loading account usage',
                    ),
                  )
                : Icon(Icons.refresh, color: blue),
          ),
        ],
      ),
      if (usageError.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 16),
          child: Semantics(
            liveRegion: true,
            child: Text(
              '$usageError${usage == null ? '' : ' Showing previous data.'}',
              style: TextStyle(color: pink),
            ),
          ),
        ),
      if (!loading && usage != null && accounts.isEmpty && limits.isEmpty)
        panel(
          const Text(
            'No account limits reported yet. Open your agent on the PC, then refresh.',
            style: TextStyle(color: muted, height: 1.5),
          ),
        ),
      if (accounts.isNotEmpty)
        for (final account in accounts)
          for (final limit in limits.where(
            (value) =>
                '${value['accountId'] ?? (value['provider'] == 'codex'
                        ? 'codex:default'
                        : value['id'] == 'claude:account'
                        ? 'claude:default'
                        : '')}' ==
                '${account['id']}',
          ))
            Padding(
              padding: const EdgeInsets.only(top: 14),
              child: AccountUsageCard(
                account: {
                  ...limit,
                  'accountLabel': account['label'],
                  'usageCheck': account['usageCheck'],
                },
              ),
            ),
      if (accounts.isNotEmpty)
        for (final account in accounts)
          if (!limits.any(
            (value) =>
                '${value['accountId'] ?? (value['provider'] == 'codex'
                        ? 'codex:default'
                        : value['id'] == 'claude:account'
                        ? 'claude:default'
                        : '')}' ==
                '${account['id']}',
          ))
            Padding(
              padding: const EdgeInsets.only(top: 14),
              child: AccountUsageCard(
                account: {
                  'provider': account['provider'],
                  'accountLabel': account['label'],
                  'name': account['label'],
                  'observedAt': null,
                  'windows': const [],
                  'usageCheck': account['usageCheck'],
                },
              ),
            ),
      for (final limit in limits.where(
        (value) => !accounts.any(
          (account) =>
              '${value['accountId'] ?? (value['provider'] == 'codex'
                      ? 'codex:default'
                      : value['id'] == 'claude:account'
                      ? 'claude:default'
                      : '')}' ==
              '${account['id']}',
        ),
      ))
        Padding(
          padding: const EdgeInsets.only(top: 14),
          child: AccountUsageCard(
            account: {
              ...limit,
              'accountLabel': limit['name'] ?? limit['provider'] ?? 'Account',
            },
          ),
        ),
      if (usage != null)
        Padding(
          padding: const EdgeInsets.only(top: 4),
          child: panel(
            const Text(
              "Use subscriptions within provider terms. Switching accounts must respect each provider's rate limits and restrictions.",
              style: TextStyle(color: muted, height: 1.45),
            ),
          ),
        ),
    ];
    return RefreshIndicator(
      onRefresh: loadUsage,
      color: pink,
      child: ListView(
        key: const PageStorageKey('mobile-usage'),
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
        children: panels,
      ),
    );
  }
}
