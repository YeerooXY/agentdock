import 'package:flutter/foundation.dart';

import '../../console_theme.dart';
import '../../dock_client.dart';

/// The look while it is being changed. Every change shows at once and the
/// newest one is saved, so quick taps and slides all count.
class AppearanceDraft extends ChangeNotifier {
  AppearanceDraft(this.client) {
    client.appearanceSignal.addListener(notifyListeners);
  }
  final DockClient client;

  /// What was chosen, until the phone has saved it.
  ConsoleAppearance? _chosen;
  bool _saving = false, _disposed = false;
  String error = '';

  ConsoleAppearance get value => _chosen ?? client.appearance;

  Future<void> save(ConsoleAppearance value) async {
    _chosen = value;
    error = '';
    notifyListeners();
    if (_saving) return;
    _saving = true;
    var problem = '';
    try {
      for (ConsoleAppearance? saved; !identical(saved, _chosen);) {
        saved = _chosen;
        await client.setConsoleAppearance(saved!);
      }
    } catch (_) {
      problem = 'Could not save appearance. Try again.';
    }
    _saving = false;
    _chosen = null;
    if (_disposed) return;
    error = problem;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    client.appearanceSignal.removeListener(notifyListeners);
    super.dispose();
  }
}
