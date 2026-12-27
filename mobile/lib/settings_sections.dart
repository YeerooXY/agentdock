import 'package:flutter/material.dart';

import 'console_appearance_controls.dart';
import 'core/format.dart';
import 'dock_client.dart';
import 'dock_style.dart';
import 'settings_rows.dart';

/// Theme, movement and text size of this phone.
class AppearanceSettings extends StatefulWidget {
  const AppearanceSettings({super.key, required this.client});
  final DockClient client;
  @override
  State<AppearanceSettings> createState() => _AppearanceSettingsState();
}

class _AppearanceSettingsState extends State<AppearanceSettings> {
  late double _size = widget.client.textScale;

  @override
  Widget build(BuildContext context) {
    final percent = '${(_size * 100).round()}%';
    return SettingsSubpage(
      client: widget.client,
      title: 'Appearance',
      children: (run) => [
        SettingsGroup(
          title: 'Text size',
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
              child: Row(
                children: [
                  const ExcludeSemantics(
                    child: Text('A', style: TextStyle(fontSize: 13)),
                  ),
                  Expanded(
                    child: Slider(
                      value: _size,
                      min: .85,
                      max: 1.15,
                      divisions: 6,
                      label: percent,
                      semanticFormatterCallback: (value) =>
                          'Text size ${(value * 100).round()}%',
                      onChanged: (value) => setState(() => _size = value),
                      onChangeEnd: (value) => run(() async {
                        await widget.client.setTextScale(value);
                        return null;
                      }),
                    ),
                  ),
                  const ExcludeSemantics(
                    child: Text('A', style: TextStyle(fontSize: 22)),
                  ),
                  const SizedBox(width: 12),
                  Text(percent, style: const TextStyle(color: muted)),
                ],
              ),
            ),
          ],
        ),
        SettingsGroup(
          children: [
            Padding(
              padding: const EdgeInsets.all(16),
              child: ConsoleAppearanceControls(client: widget.client),
            ),
          ],
        ),
      ],
    );
  }
}

/// Alerts from the PC.
class NotificationSettings extends StatelessWidget {
  const NotificationSettings({super.key, required this.client});
  final DockClient client;

  @override
  Widget build(BuildContext context) => SettingsSubpage(
    client: client,
    title: 'Notifications',
    children: (run) => [
      SettingsGroup(
        children: [
          SettingsSwitch(
            title: 'Stay connected',
            subtitle: 'Alerts come straight from the selected PC. Uses extra battery and data; Android may delay alerts in power-saving mode.',
            value: client.stayConnected,
            onChanged: (value) => run(() async {
              await client.setStayConnected(value);
              return value
                  ? 'Direct alerts enabled. Keep the PC running.'
                  : 'Direct alerts disabled.';
            }),
          ),
          SettingsRow(
            icon: Icons.battery_std,
            title: 'Android notification & battery settings',
            onTap: () => run(() async {
              await DockClient.background.invokeMethod('settings');
              return null;
            }),
          ),
        ],
      ),
    ],
  );
}

/// What the app sends and receives.
class DataSettings extends StatelessWidget {
  const DataSettings({super.key, required this.client});
  final DockClient client;

  @override
  Widget build(BuildContext context) => SettingsSubpage(
    client: client,
    title: 'Mobile data',
    children: (run) => [
      SettingsGroup(
        children: [
          SettingsSwitch(
            title: 'Data saver',
            subtitle: 'Batch terminal updates. Load images on demand.',
            value: client.dataSaver,
            onChanged: (value) => run(() async {
              await client.setSaver(value);
              return null;
            }),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  '${formatBytes(client.received + client.sent)} since the app started',
                  style: const TextStyle(fontSize: 16),
                ),
                const SizedBox(height: 4),
                const Text(
                  'App traffic only. Excludes updates, TLS, VPN and push overhead.',
                  style: TextStyle(color: muted, height: 1.4),
                ),
              ],
            ),
          ),
        ],
      ),
    ],
  );
}
