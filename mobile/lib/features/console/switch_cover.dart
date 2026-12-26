import 'package:flutter/material.dart';

import '../../dock_style.dart';

/// Stands in for the console while the PC changes its account or model. The PC
/// types into the terminal to check the draft, so its output is not shown.
class SwitchCover extends StatelessWidget {
  const SwitchCover({super.key, required this.session});

  final Map<String, dynamic> session;

  static bool shownFor(Map<String, dynamic> session) =>
      session['switching'] == true;

  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    child: Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const CircularProgressIndicator(),
            const SizedBox(height: 16),
            Text(
              session['switchTitle'] as String? ?? 'Switching the account',
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            if (session['switchStep'] case final String step)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  step,
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: muted),
                ),
              ),
          ],
        ),
      ),
    ),
  );
}
