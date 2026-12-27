import 'dart:async';

import 'package:flutter/material.dart';

import 'devices_page.dart';
import 'dock_client.dart';
import 'dock_style.dart';
import 'help_link.dart';
import 'pc_settings_page.dart';
import 'settings_rows.dart';
import 'settings_sections.dart';
import 'update_panel.dart';

/// All settings in one list. Each row shows what is chosen and opens its page.
class SettingsPage extends StatefulWidget {
  final DockClient client;
  const SettingsPage({super.key, required this.client});
  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> {
  /// What the PC says about its own settings, for the values in the list.
  Map? _summary;
  late var _source = _now;
  int _request = 0;
  DockClient get c => widget.client;
  (String?, int, bool) get _now => (c.activePC, c.generation, c.connected);

  @override
  void initState() {
    super.initState();
    c.addListener(_changed);
    if (AppUpdates.instance.version.isEmpty) {
      unawaited(AppUpdates.instance.loadVersion());
    }
    unawaited(_load());
  }

  @override
  void dispose() {
    c.removeListener(_changed);
    super.dispose();
  }

  void _changed() {
    if (_now == _source) return;
    if (c.activePC != _source.$1) _summary = null;
    _source = _now;
    unawaited(_load());
  }

  Future<void> _load() async {
    if (!c.connected) return;
    final request = ++_request;
    try {
      final value = await c.request('settings.summary');
      if (mounted && request == _request && value is Map) {
        setState(() => _summary = value);
      }
    } catch (_) {
      // The rows work without a value, and their pages say what went wrong.
    }
  }

  void _open(Widget page) => unawaited(
    Navigator.of(context)
        .push(MaterialPageRoute<void>(builder: (_) => page))
        .then((_) => mounted ? _load() : null),
  );

  void _openPC(String title, String category) => _open(
    Scaffold(
      appBar: AppBar(title: Text(title)),
      body: SafeArea(
        child: PCSettingsPage(client: c, category: category),
      ),
    ),
  );

  String _count(String key) {
    final list = _summary?[key];
    return list is List && list.isNotEmpty ? '${list.length}' : '';
  }

  /// The PC sends the number of keys as "Saved keys: 3", never their names.
  String get _keys {
    final list = _summary?['keys'];
    final text = list is List && list.isNotEmpty && list.first is Map
        ? '${(list.first as Map)['name']}'
        : '';
    return RegExp(r'(\d+)$').firstMatch(text)?[1] ?? '';
  }

  int get _requests {
    final list = _summary?['setupRequests'];
    return list is List ? list.length : 0;
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: Listenable.merge([c, c.appearanceSignal, AppUpdates.instance]),
    builder: (context, _) {
      final updates = AppUpdates.instance;
      return RefreshIndicator(
        onRefresh: _load,
        color: pink,
        child: ListView(
          key: const PageStorageKey('mobile-settings'),
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            _PCCard(
              client: c,
              onTap: () => _open(DevicesPage(client: c)),
            ),
            SettingsGroup(
              indent: 66,
              title: 'This phone',
              children: [
                SettingsRow(
                  icon: Icons.palette,
                  title: 'Appearance',
                  value: c.appearance.theme.label,
                  onTap: () => _open(AppearanceSettings(client: c)),
                ),
                SettingsRow(
                  icon: Icons.notifications,
                  title: 'Notifications',
                  value: c.stayConnected ? 'On' : 'Off',
                  tint: 1,
                  onTap: () => _open(NotificationSettings(client: c)),
                ),
                SettingsRow(
                  icon: Icons.data_usage,
                  title: 'Mobile data',
                  value: c.dataSaver ? 'Saver on' : 'Saver off',
                  tint: .35,
                  onTap: () => _open(DataSettings(client: c)),
                ),
                SettingsRow(
                  icon: Icons.system_update,
                  title: 'App update',
                  value: updates.available
                      ? 'New version'
                      : shortVersion(updates.version),
                  attention: updates.available,
                  tint: .7,
                  onTap: () => _open(const UpdatesPage()),
                ),
              ],
            ),
            SettingsGroup(
              indent: 66,
              title: 'On your PC',
              children: [
                SettingsRow(
                  icon: Icons.handyman,
                  title: 'Tools',
                  value: switch (_requests) {
                    0 => _count('tools'),
                    1 => '1 needs you',
                    final n => '$n need you',
                  },
                  attention: _requests > 0,
                  onTap: () => _openPC('Tools', 'Tools'),
                ),
                SettingsRow(
                  icon: Icons.memory,
                  title: 'Models',
                  value: _count('apis'),
                  tint: 1,
                  onTap: () => _openPC('Models', 'API'),
                ),
                SettingsRow(
                  icon: Icons.key,
                  title: 'Saved keys',
                  value: _keys,
                  tint: .35,
                  onTap: () => _openPC('Saved keys', 'Keys'),
                ),
                SettingsRow(
                  icon: Icons.description,
                  title: 'Instructions',
                  tint: .7,
                  onTap: () => _openPC('Instructions', 'Instructions'),
                ),
              ],
            ),
            SettingsGroup(
              indent: 66,
              title: 'About',
              children: [
                SettingsRow(
                  icon: Icons.help_outline,
                  title: 'Privacy & setup guide',
                  onTap: () => unawaited(openHelp(context)),
                ),
                SettingsRow(
                  icon: Icons.article_outlined,
                  title: 'Open-source licenses',
                  tint: 1,
                  onTap: () => showLicensePage(
                    context: context,
                    applicationName: 'Paddock',
                    applicationVersion: updates.version,
                  ),
                ),
              ],
            ),
          ],
        ),
      );
    },
  );
}

/// The PC this phone controls, and whether it answers.
class _PCCard extends StatelessWidget {
  const _PCCard({required this.client, required this.onTap});
  final DockClient client;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final connected = client.connected;
    final color = connected ? const Color(0xff83d3a4) : muted;
    return MergeSemantics(
      child: Semantics(
        button: true,
        child: Material(
          color: settingsSurface,
          borderRadius: BorderRadius.circular(DockRadius.panel),
          clipBehavior: Clip.antiAlias,
          child: Ink(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                colors: [blue.withValues(alpha: .2), blue.withValues(alpha: 0)],
              ),
            ),
            child: InkWell(
              onTap: onTap,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 10, 12),
                child: Row(
                  children: [
                    ExcludeSemantics(
                      child: Opacity(
                        opacity: connected ? 1 : .45,
                        // The picture is grey and takes the theme's colors.
                        child: ShaderMask(
                          blendMode: BlendMode.modulate,
                          shaderCallback: (bounds) => LinearGradient(
                            colors: [
                              Color.lerp(blue, Colors.white, .25)!,
                              Color.lerp(pink, Colors.white, .1)!,
                            ],
                          ).createShader(bounds),
                          child: Image.asset(
                            'assets/settings-pc.webp',
                            width: 100,
                            height: 84,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 16),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            client.pcName,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 19,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            connected ? 'Connected' : 'Not connected',
                            style: TextStyle(color: color),
                          ),
                        ],
                      ),
                    ),
                    const Icon(Icons.chevron_right, color: muted, size: 22),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
