import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'choice_bar.dart';
import 'console_surface.dart';
import 'console_theme.dart';
import 'dock_client.dart';
import 'dock_style.dart';
import 'features/appearance/appearance_draft.dart';
import 'features/appearance/own_picture_page.dart';
import 'features/appearance/picture_studio.dart';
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
  late final _draft = AppearanceDraft(widget.client);
  final _background = FocusNode();
  bool _picking = false;
  int _replay = 0;
  String _error = '';

  @override
  void dispose() {
    _draft.dispose();
    _background.dispose();
    super.dispose();
  }

  void _save(ConsoleAppearance value) {
    _error = '';
    _draft.save(value);
  }

  /// Opens the page of the own picture, first with Android's photo picker when
  /// there is none.
  Future<void> _ownPicture() async {
    if (_picking) return;
    String? address;
    if (_draft.value.picture == null) {
      _picking = true;
      try {
        address = await PictureStudio.pick();
      } on PlatformException catch (problem) {
        if (mounted) {
          setState(
            () => _error = problem.message ?? 'No image picker is available.',
          );
        }
      }
      _picking = false;
      if (address == null || !mounted) return;
    }
    final removed = await Navigator.push<bool>(
      context,
      MaterialPageRoute(
        builder: (_) => OwnPicturePage(client: widget.client, adding: address),
      ),
    );
    // The row that opened the page is gone then.
    if (removed == true && mounted) _background.requestFocus();
  }

  void _chooseBackground(String id) {
    final a = _draft.value;
    if (id == 'own' && a.picture == null) {
      _ownPicture();
    } else {
      _save(a.copyWith(background: id));
    }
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
    listenable: _draft,
    builder: (context, _) {
      final a = _draft.value;
      final error = _error.isEmpty ? _draft.error : _error;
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
            title: 'Background',
            titleFocus: _background,
            indent: 66,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
                child: ChoiceBar(
                  name: 'Background',
                  options: backgrounds,
                  value: a.background,
                  onChanged: _chooseBackground,
                ),
              ),
              if (a.ownPicture != null)
                SettingsRow(
                  icon: Icons.tune,
                  title: 'Adjust picture',
                  tint: 1,
                  onTap: _ownPicture,
                ),
              _stars(a),
              _switch(
                Icons.ac_unit,
                .35,
                'Christmas effects',
                'Snow and fairy lights on every theme',
                a.festive,
                (value) => a.copyWith(
                  festive: value,
                  // They need stars that are on.
                  starLevel: value && !a.stars ? 2 : null,
                ),
              ),
            ],
          ),
          SettingsGroup(
            title: 'Light and motion',
            indent: 66,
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
          if (error.isNotEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 14, 8, 0),
              child: Semantics(
                liveRegion: true,
                child: Text(
                  error,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
            ),
        ],
      );
    },
  );

  Widget _stars(ConsoleAppearance a) => Padding(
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
            Text(starLevels[a.starLevel], style: const TextStyle(color: muted)),
          ],
        ),
        Slider(
          value: a.starLevel.toDouble(),
          max: 4,
          divisions: 4,
          padding: const EdgeInsets.symmetric(vertical: 16),
          semanticFormatterCallback: (v) => 'Stars: ${starLevels[v.round()]}',
          onChanged: (value) => _save(a.copyWith(starLevel: value.round())),
        ),
      ],
    ),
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
