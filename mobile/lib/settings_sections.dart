import 'package:flutter/material.dart';

import 'console_appearance_controls.dart';
import 'core/format.dart';
import 'dock_client.dart';
import 'dock_style.dart';
import 'settings_hero.dart';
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
        const SizedBox(height: 8),
        ConsoleAppearanceControls(
          client: widget.client,
          between: SettingsGroup(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        const Expanded(
                          child: Text(
                            'Text size',
                            style: TextStyle(fontSize: 16),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Text(percent, style: const TextStyle(color: muted)),
                      ],
                    ),
                    Row(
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
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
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
      SettingsHero(
        picture: 'bell',
        title: client.stayConnected ? 'On' : 'Off',
        lines: const ['Alerts come straight from your PC.'],
        action: MergeSemantics(
          child: Semantics(
            label: 'Alerts from your PC',
            child: Switch(
              value: client.stayConnected,
              onChanged: (value) => run(() async {
                await client.setStayConnected(value);
                return value ? 'Keep the PC running to get alerts.' : null;
              }),
            ),
          ),
        ),
      ),
      const _Note(
        'Uses extra battery and data. Android may delay alerts in power-saving mode.',
      ),
      SettingsGroup(
        children: [
          SettingsRow(
            icon: Icons.battery_std,
            title: 'Android notification and battery settings',
            leaves: true,
            tint: .35,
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
      SettingsHero(
        picture: 'data',
        title: formatBytes(client.received + client.sent),
        lines: const ['Used since the app started'],
      ),
      SettingsGroup(
        children: [
          SettingsSwitch(
            icon: const SettingsIcon(Icons.swap_vert, tint: 1),
            title: 'Data saver',
            subtitle: 'Pictures load when you tap them. Terminal updates come in batches.',
            value: client.dataSaver,
            onChanged: (value) => run(() async {
              await client.setSaver(value);
              return null;
            }),
          ),
        ],
      ),
      const _Note(
        'Counts the traffic of the app itself, without updates and the extra data of the VPN.',
      ),
    ],
  );
}

class _Note extends StatelessWidget {
  const _Note(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(8, 14, 8, 0),
    child: Text(text, style: const TextStyle(color: muted, height: 1.4)),
  );
}
