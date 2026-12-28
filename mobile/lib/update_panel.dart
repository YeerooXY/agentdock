import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import 'app_updates.dart';
import 'dock_style.dart';
import 'release_notes.dart';
import 'settings_hero.dart';
import 'settings_rows.dart';
export 'app_updates.dart';

class UpdatesPage extends StatelessWidget {
  const UpdatesPage({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('App update')),
    body: SafeArea(
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
        children: const [UpdatePanel()],
      ),
    ),
  );
}

void openUpdates(BuildContext context) =>
    Navigator.of(context)
        .push(MaterialPageRoute<void>(builder: (_) => const UpdatesPage()));

/// The newest version with what it brings. It comes from GitHub, so it also
/// works without the PC.
class UpdatePanel extends StatefulWidget {
  const UpdatePanel({super.key});
  @override
  State<UpdatePanel> createState() => _UpdatePanelState();
}

class _UpdatePanelState extends State<UpdatePanel> {
  final updates = AppUpdates.instance;
  String error = '';
  final checkFocus = FocusNode(), downloadFocus = FocusNode();

  Future<void> _openVersions() async {
    setState(() => error = '');
    try {
      if (!await launchUrl(
        Uri.parse('https://github.com/YeerooXY/agentdock/releases'),
        mode: LaunchMode.externalApplication,
      )) {
        throw StateError('No browser');
      }
    } catch (_) {
      if (mounted) {
        setState(() => error = 'Could not open your browser. Try again.');
      }
    }
  }

  @override
  void initState() {
    super.initState();
    // After this frame, because it redraws the page.
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      if (updates.version.isEmpty) await updates.loadVersion();
      if (mounted) await updates.checkQuietly();
    });
  }

  @override
  void dispose() {
    checkFocus.dispose();
    downloadFocus.dispose();
    super.dispose();
  }

  Future<void> check() async {
    // The new action replaces the button, so it also gets its focus.
    final focused = checkFocus.hasFocus;
    setState(() => error = '');
    await updates.check();
    if (mounted && focused && updates.available) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) downloadFocus.requestFocus();
      });
    }
  }

  /// The button keeps its focus while it works, and ignores presses.
  VoidCallback _idle(VoidCallback action) => () {
    if (!updates.busy) action();
  };

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: updates,
    builder: (context, _) {
      final release = updates.release;
      final message = error.isNotEmpty ? error : updates.message;
      const wide = ButtonStyle(
        minimumSize: WidgetStatePropertyAll(Size.fromHeight(54)),
        textStyle: WidgetStatePropertyAll(
          TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        ),
      );
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            container: true,
            liveRegion: true,
            child: SettingsHero(
              picture: 'update',
              title: release == null
                  ? shortVersion(updates.version)
                  : shortVersion('${release['version']}'),
              lines: release == null
                  ? [
                      if (updates.checkedAt != null)
                        'You have the newest version.'
                      else if (updates.version.isNotEmpty)
                        'On this phone',
                    ]
                  : [
                      if (release['size'] case final int size)
                        '${(size / 1024 / 1024).ceil()} MB',
                      if (updates.version.isNotEmpty)
                        'You have ${shortVersion(updates.version)}',
                    ],
            ),
          ),
          const SizedBox(height: 14),
          // One place for both actions: Install update replaces the check.
          AnimatedSwitcher(
            duration: MediaQuery.disableAnimationsOf(context)
                ? Duration.zero
                : const Duration(milliseconds: 220),
            child: release == null
                ? OutlinedButton.icon(
                    key: const ValueKey('check-update'),
                    focusNode: checkFocus,
                    style: wide,
                    onPressed: _idle(check),
                    icon: BusyIcon(Icons.refresh, busy: updates.busy),
                    label: Text(
                      updates.busy ? 'Checking' : 'Check for updates',
                    ),
                  )
                : FilledButton.icon(
                    key: const ValueKey('download-update'),
                    focusNode: downloadFocus,
                    style: wide,
                    onPressed: _idle(updates.install),
                    icon: BusyIcon(
                      Icons.system_update_alt,
                      busy: updates.busy,
                    ),
                    label: Text(switch (updates.progress) {
                      final value? =>
                        'Downloading ${(value * 100).round()}%',
                      _ => updates.busy ? 'Checking' : 'Install update',
                    }),
                  ),
          ),
          if (updates.progress case final p?) ...[
            const SizedBox(height: 12),
            ClipRRect(
              borderRadius: BorderRadius.circular(3),
              child: LinearProgressIndicator(
                value: p,
                minHeight: 6,
                semanticsLabel: 'Update download',
                semanticsValue: '${(p * 100).round()}%',
              ),
            ),
          ],
          if (message.isNotEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 14, 8, 0),
              child: Semantics(
                liveRegion: true,
                child: Text(message, style: TextStyle(color: accentText)),
              ),
            )
          else if (release != null)
            const Padding(
              padding: EdgeInsets.fromLTRB(8, 12, 8, 0),
              child: Text(
                'Android asks you to confirm. Your pairing stays saved.',
                style: TextStyle(color: muted, height: 1.4),
              ),
            ),
          WhatsNew(
            notes: updates.notes,
            title: (note) => release == null
                ? 'New in this version'
                : updates.notes.length == 1
                ? 'What’s new'
                : 'New in ${shortVersion(note.version)}',
          ),
          SettingsGroup(
            children: [
              SettingsRow(
                icon: Icons.history,
                title: 'All versions',
                tint: .35,
                leaves: true,
                onTap: _openVersions,
              ),
            ],
          ),
        ],
      );
    },
  );
}
