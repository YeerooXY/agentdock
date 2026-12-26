import 'dart:async';

/// Outstanding request/reply pairs on the current socket.
///
/// Replies are matched by ID only. A lost or paused connection fails every
/// outstanding request, so a caller never assumes delivery after a reconnect.
class RequestTracker {
  final Map<String, Completer<dynamic>> pending = {};
  int serial = 0;

  /// A new ID and its completer, already registered.
  ({String id, Completer<dynamic> completer}) open() {
    final id = '${DateTime.now().microsecondsSinceEpoch}-${serial++}';
    final completer = Completer<dynamic>();
    pending[id] = completer;
    return (id: id, completer: completer);
  }

  void close(String id) => pending.remove(id);

  /// Completes the request a `reply` frame answers. Unknown IDs are ignored.
  void reply(Map<String, dynamic> data) {
    final done = pending.remove(data['id']);
    if (done == null || done.isCompleted) return;
    if (data['error'] != null) {
      done.completeError(StateError(data['error'] as String));
    } else {
      done.complete(data['value']);
    }
  }

  void failAll(String message) {
    for (final entry in pending.values) {
      if (!entry.isCompleted) entry.completeError(StateError(message));
    }
    pending.clear();
  }

  /// The PC reopens the conversation for these. Large ones take minutes, and
  /// the console page shows the step the PC is at.
  static Duration timeout(String method) => switch (method) {
    'console.switch' || 'console.settings' => const Duration(minutes: 5),
    'console.setup' || 'console.continue' => const Duration(minutes: 2),
    // The first PDF of a text goes through LaTeX, or through a hidden page.
    'projects.document.pdf' => const Duration(minutes: 5),
    _ => const Duration(seconds: 20),
  };
}
