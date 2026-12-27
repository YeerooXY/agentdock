import 'dart:async';
import 'dart:io';

/// Opens one TCP connection with several attempts.
///
/// Right after a phone wakes, its first packets can get lost. Android repeats
/// them after 1, 3 and 7 seconds, so a single attempt can wait long after the
/// route works again. A new attempt starts every [pace]; the first that gets
/// through is used and the others are closed.
ConnectionTask<Socket> patientDial(
  Future<ConnectionTask<Socket>> Function() dial, {
  Duration pace = const Duration(milliseconds: 700),
  int attempts = 16,
}) {
  final result = Completer<Socket>();
  final open = <ConnectionTask<Socket>>{};
  Timer? timer;
  var started = 0, waiting = 0;

  void finish() {
    timer?.cancel();
    for (final task in open.toList()) {
      task.cancel();
    }
    open.clear();
  }

  Future<void> attempt() async {
    started++;
    waiting++;
    ConnectionTask<Socket>? task;
    try {
      task = await dial();
      if (result.isCompleted) {
        task.cancel();
        task.socket.then((late) => late.destroy(), onError: (_) {}).ignore();
        return;
      }
      open.add(task);
      final socket = await task.socket;
      open.remove(task);
      if (result.isCompleted) {
        socket.destroy();
        return;
      }
      result.complete(socket);
      finish();
    } catch (error, stack) {
      open.remove(task);
      // A phone without a network yet fails at once. Give it a few tries.
      if (!result.isCompleted && waiting == 1 && started >= 3) {
        result.completeError(error, stack);
        finish();
      }
    } finally {
      waiting--;
    }
  }

  unawaited(attempt());
  timer = Timer.periodic(pace, (timer) {
    if (result.isCompleted || started >= attempts) {
      timer.cancel();
    } else {
      unawaited(attempt());
    }
  });
  return ConnectionTask.fromSocket(result.future, () {
    if (!result.isCompleted) {
      result.completeError(const SocketException('Connection attempt cancelled'));
    }
    finish();
  });
}
