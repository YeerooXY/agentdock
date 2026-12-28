import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/scheduler.dart';

/// Seconds of background motion. They never start over, stand still while the
/// motion is off and go on from there, also in the next console.
class AmbientClock extends ChangeNotifier implements ValueListenable<double> {
  AmbientClock(TickerProvider vsync) {
    _ticker = vsync.createTicker((elapsed) {
      _value = _start + elapsed.inMicroseconds / Duration.microsecondsPerSecond;
      notifyListeners();
    });
  }

  /// Every start of the app shows another part of the sky.
  static double _last = math.Random().nextDouble() * 3600;

  late final Ticker _ticker;
  double _value = _last;
  double _start = 0;

  @override
  double get value => _value;
  bool get running => _ticker.isActive;

  void start() {
    if (running) return;
    _start = _value;
    _ticker.start();
  }

  void stop() {
    if (!running) return;
    _ticker.stop();
    _last = _value;
  }

  @override
  void dispose() {
    stop();
    _ticker.dispose();
    super.dispose();
  }
}
