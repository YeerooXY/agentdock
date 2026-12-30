import 'dart:async';

import 'package:flutter/material.dart';

import '../../dock_style.dart';
import 'goal.dart';
import 'goal_choices.dart';

/// The places of the slider in minutes. The last one has no limit.
const goalTimes = [30, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600, 720, 960, 1440, 0];

/// "until 16:54", with the day when that is not today. Nothing ends while it is
/// paused.
String _until(BuildContext context, Goal goal, int minutes) {
  if (minutes == 0 || goal.state == 'paused') return '';
  final at = DateTime.now().add(Duration(minutes: minutes)), labels = MaterialLocalizations.of(context);
  return 'until ${minutes < 1440 ? '' : '${labels.formatShortMonthDay(at)}, '}${TimeOfDay.fromDateTime(at).format(context)}';
}

/// How long the agent works, before the start and while it works. A tap opens
/// the slider.
class GoalTimeRow extends StatefulWidget {
  const GoalTimeRow({super.key, required this.goal, required this.onChosen});
  final Goal goal;
  final Future<void> Function(int minutes) onChosen;

  @override
  State<GoalTimeRow> createState() => _GoalTimeRowState();
}

class _GoalTimeRowState extends State<GoalTimeRow> {
  /// Stays until the PC has saved it.
  int? chosen;

  /// Several steps of the keys are one choice.
  Timer? _rest;
  String get label => widget.goal.startedAt == null ? 'Stop after' : 'Time left';

  @override
  void dispose() {
    _rest?.cancel();
    super.dispose();
  }

  void choose(int minutes) {
    setState(() => chosen = minutes);
    _rest?.cancel();
    _rest = Timer(const Duration(milliseconds: 400), save);
  }

  Future<void> save() async {
    _rest?.cancel();
    _rest = null;
    final minutes = chosen!;
    await widget.onChosen(minutes);
    if (mounted && chosen == minutes && _rest == null) setState(() => chosen = null);
  }

  Future<void> open(int minutes) async {
    await showModalBottomSheet<void>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _TimeSheet(goal: widget.goal, label: label, minutes: minutes, onChosen: choose),
    );
    if (_rest != null) await save();
  }

  @override
  Widget build(BuildContext context) {
    final minutes = chosen ?? widget.goal.minutesLeft ?? 0;
    return GoalRow(
      icon: Icons.schedule,
      label: label,
      value: [goalTime(minutes), _until(context, widget.goal, minutes)].where((part) => part.isNotEmpty).join(', '),
      onTap: () => unawaited(open(minutes)),
    );
  }
}

class _TimeSheet extends StatefulWidget {
  const _TimeSheet({required this.goal, required this.label, required this.minutes, required this.onChosen});
  final Goal goal;
  final String label;
  final int minutes;
  final ValueChanged<int> onChosen;

  @override
  State<_TimeSheet> createState() => _TimeSheetState();
}

class _TimeSheetState extends State<_TimeSheet> {
  late int minutes = widget.minutes;

  String _words(int minutes) => [goalTime(minutes), _until(context, widget.goal, minutes)].where((part) => part.isNotEmpty).join(', ');

  @override
  Widget build(BuildContext context) {
    final last = goalTimes.length - 1, at = minutes == 0 ? last : goalTimes.indexWhere((time) => time == 0 || time >= minutes);
    final until = _until(context, widget.goal, minutes);
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(widget.label, textAlign: TextAlign.center, style: const TextStyle(color: muted)),
          Text(goalTime(minutes), textAlign: TextAlign.center, style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w700, height: 1.3)),
          // The line keeps its place, so that nothing jumps below the finger.
          Text(until, textAlign: TextAlign.center, style: const TextStyle(fontSize: 16)),
          const SizedBox(height: 6),
          SliderTheme(
            data: SliderTheme.of(context).copyWith(trackHeight: 14, trackShape: const _GradientTrack(), tickMarkShape: SliderTickMarkShape.noTickMark),
            child: Slider(
              key: const ValueKey('goal-time-slider'),
              value: at.toDouble(),
              max: last.toDouble(),
              divisions: last,
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 18),
              semanticFormatterCallback: (value) => '${widget.label}: ${_words(goalTimes[value.round()])}',
              onChanged: (value) => setState(() => minutes = goalTimes[value.round()]),
              onChangeEnd: (value) => widget.onChosen(goalTimes[value.round()]),
            ),
          ),
          ExcludeSemantics(
            child: Wrap(
              alignment: WrapAlignment.spaceBetween,
              children: [for (final time in [goalTimes.first, 0]) Text(goalTime(time), style: const TextStyle(color: muted, fontSize: 13))],
            ),
          ),
        ],
      ),
    );
  }
}

/// The line, filled with the two colours of the theme.
class _GradientTrack extends RoundedRectSliderTrackShape {
  const _GradientTrack();

  @override
  void paint(
    PaintingContext context,
    Offset offset, {
    required RenderBox parentBox,
    required SliderThemeData sliderTheme,
    required Animation<double> enableAnimation,
    required TextDirection textDirection,
    required Offset thumbCenter,
    Offset? secondaryOffset,
    bool isDiscrete = false,
    bool isEnabled = false,
    double additionalActiveTrackHeight = 0,
  }) {
    final box = getPreferredRect(parentBox: parentBox, offset: offset, sliderTheme: sliderTheme, isEnabled: isEnabled, isDiscrete: isDiscrete);
    final round = Radius.circular(box.height / 2), filled = Rect.fromLTRB(box.left, box.top, thumbCenter.dx, box.bottom);
    context.canvas.drawRRect(RRect.fromRectAndRadius(box, round), Paint()..color = const Color(0xff262b3e));
    context.canvas.drawRRect(
      RRect.fromRectAndRadius(filled, round),
      Paint()..shader = dockGradient.createShader(filled.isEmpty ? box : filled),
    );
  }
}
