import 'package:flutter/material.dart';

import 'choice_bar.dart';
import 'console_surface.dart';
import 'console_theme.dart';
import 'dock_client.dart';
import 'dock_style.dart';
import 'settings_rows.dart';
import 'theme_strip.dart';

/// The look of the app and its consoles, with an example at the top that
/// follows every change.
class ConsoleAppearanceControls extends StatefulWidget {
  final DockClient client;

  /// Stands between the themes and their effects.
  final Widget? between;
  const ConsoleAppearanceControls({
    super.key,
    required this.client,
    this.between,
  });
  @override
  State<ConsoleAppearanceControls> createState() =>
      _ConsoleAppearanceControlsState();
}

class _ConsoleAppearanceControlsState extends State<ConsoleAppearanceControls> {
  /// What was chosen, until the phone has saved it.
  ConsoleAppearance? _chosen;
  bool _saving = false;
  int _replay = 0;
  String _error = '';

  /// Shows a change at once and saves the newest one, so quick taps all count.
  Future<void> _save(ConsoleAppearance value) async {
    setState(() {
      _chosen = value;
      _error = '';
    });
    if (_saving) return;
    _saving = true;
    var error = '';
    try {
      for (ConsoleAppearance? saved; !identical(saved, _chosen);) {
        saved = _chosen;
        await widget.client.setConsoleAppearance(saved!);
      }
    } catch (_) {
      error = 'Could not save appearance. Try again.';
    }
    _saving = false;
    _chosen = null;
    if (mounted) setState(() => _error = error);
  }

  Widget _switch(
    IconData icon,
    double tint,
    String title,
    String subtitle,
    bool value,
    ConsoleAppearance Function(bool) change,
  ) => SettingsSwitch(
    icon: SettingsIcon(icon, tint: tint),
    title: title,
    subtitle: subtitle,
    value: value,
    onChanged: (value) => _save(change(value)),
  );

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.client.appearanceSignal,
    builder: (context, _) {
      final a = _chosen ?? widget.client.appearance;
      final reduced = consoleMotionReduced(context);
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _example(a, replay: a.openingAnimations && !reduced),
          const SizedBox(height: 16),
          ThemeStrip(
            selected: a.themeId,
            onChanged: (id) => _save(a.copyWith(themeId: id)),
          ),
          ?widget.between,
          SettingsGroup(
            children: [
              SettingsChoice(
                title: 'Lighting',
                // One line on a phone. The PC calls it Spectrum cycle.
                options: {...lightingStyles, 'spectrum': 'Cycle'},
                value: a.lighting,
                onChanged: (id) => _save(a.copyWith(lighting: id)),
              ),
              // Light that stands still has no speed.
              if (a.lighting != 'static')
                SettingsChoice(
                  title: 'Speed',
                  options: const {
                    'slow': 'Slow',
                    'normal': 'Normal',
                    'fast': 'Fast',
                  },
                  value: a.lightingSpeed,
                  onChanged: (id) => _save(a.copyWith(lightingSpeed: id)),
                ),
            ],
          ),
          SettingsGroup(
            indent: 66,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 12, 16, 4),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        const SettingsIcon(Icons.star),
                        const SizedBox(width: 16),
                        const Expanded(
                          child: Text('Stars', style: TextStyle(fontSize: 16)),
                        ),
                        const SizedBox(width: 8),
                        Text(
                          starLevels[a.starLevel],
                          style: const TextStyle(color: muted),
                        ),
                      ],
                    ),
                    Slider(
                      value: a.starLevel.toDouble(),
                      max: 4,
                      divisions: 4,
                      padding: const EdgeInsets.symmetric(vertical: 16),
                      semanticFormatterCallback: (v) =>
                          'Stars: ${starLevels[v.round()]}',
                      onChanged: (value) =>
                          _save(a.copyWith(starLevel: value.round())),
                    ),
                  ],
                ),
              ),
              _switch(
                Icons.texture,
                1,
                'Theme textures',
                'Painted backgrounds, such as frost for Arctic',
                a.textures,
                (value) => a.copyWith(textures: value),
              ),
              _switch(
                Icons.waves,
                .35,
                'Ambient motion',
                'Drifting stars and lighting effects',
                a.ambientMotion,
                (value) => a.copyWith(ambientMotion: value),
              ),
              _switch(
                Icons.animation,
                .7,
                'Console animations',
                'Theme openings and session effects',
                a.openingAnimations,
                (value) => a.copyWith(openingAnimations: value),
              ),
            ],
          ),
          if (reduced)
            const Padding(
              padding: EdgeInsets.fromLTRB(8, 14, 8, 0),
              child: Text(
                'Motion is paused by your device’s accessibility settings.',
                style: TextStyle(color: muted),
              ),
            ),
          if (_error.isNotEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 14, 8, 0),
              child: Semantics(
                liveRegion: true,
                child: Text(
                  _error,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
            ),
        ],
      );
    },
  );

  /// The theme as a console shows it.
  Widget _example(ConsoleAppearance a, {required bool replay}) => SizedBox(
    height: 150,
    child: ConsoleSurface(
      appearance: a,
      openingKey: _replay,
      playOpening: true,
      openingRequest: _replay,
      child: Stack(
        children: [
          Positioned(
            left: 16,
            top: 18,
            right: 52,
            // An example, so it stays small with large text.
            child: ExcludeSemantics(
              child: Text.rich(
                textScaler: TextScaler.noScaling,
                TextSpan(
                  children: [
                    TextSpan(
                      text: 'PS C:\\Projects> claude\n',
                      style: TextStyle(color: a.theme.primary),
                    ),
                    const TextSpan(text: 'All 24 checks passed.'),
                  ],
                ),
                maxLines: 3,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: a.theme.foreground,
                  fontFamily: 'monospace',
                  height: 1.6,
                ),
              ),
            ),
          ),
          if (replay)
            Positioned(
              right: 4,
              top: 4,
              child: IconButton(
                tooltip: 'Replay opening',
                onPressed: () => setState(() => _replay++),
                color: a.theme.foreground,
                icon: const Icon(Icons.replay),
              ),
            ),
        ],
      ),
    ),
  );
}
