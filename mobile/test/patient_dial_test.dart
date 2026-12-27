import 'dart:async';
import 'dart:io';

import 'package:agent_dock_mobile/core/connection/patient_dial.dart';
import 'package:flutter_test/flutter_test.dart';

const pace = Duration(milliseconds: 40);

void main() {
  late ServerSocket server;
  setUp(() async => server = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0)..listen((_) {}));
  tearDown(() => server.close());
  Future<ConnectionTask<Socket>> real() => Socket.startConnect(server.address, server.port);

  test('a lost first attempt does not hold up the next one', () async {
    var dials = 0, cancelled = 0;
    final task = patientDial(() async {
      if (++dials <= 2) return ConnectionTask.fromSocket(Completer<Socket>().future, () => cancelled++);
      return real();
    }, pace: pace);
    final watch = Stopwatch()..start();
    final socket = await task.socket;
    expect(watch.elapsed, lessThan(const Duration(seconds: 1)));
    expect((dials, cancelled), (3, 2));
    await Future<void>.delayed(pace * 3);
    expect(dials, 3, reason: 'no attempt starts after the first success');
    socket.destroy();
  });

  test('a phone without a network for a moment connects at the next attempt', () async {
    var dials = 0;
    final socket = await patientDial(() async {
      if (++dials == 1) throw const SocketException('Network is unreachable');
      return real();
    }, pace: pace).socket;
    expect(dials, 2);
    socket.destroy();
  });

  test('a PC that refuses is reported after three attempts', () async {
    var dials = 0;
    await expectLater(patientDial(() async {
      dials++;
      throw const SocketException('Connection refused');
    }, pace: pace).socket, throwsA(isA<SocketException>()));
    expect(dials, 3);
  });

  test('cancelling stops every attempt', () async {
    var dials = 0, cancelled = 0;
    final task = patientDial(() async {
      dials++;
      return ConnectionTask.fromSocket(Completer<Socket>().future, () => cancelled++);
    }, pace: pace);
    final failed = expectLater(task.socket, throwsA(isA<SocketException>()));
    await Future<void>.delayed(pace * 1.5);
    task.cancel();
    await failed;
    final before = dials;
    await Future<void>.delayed(pace * 3);
    expect((dials, cancelled), (before, before));
  });
}
