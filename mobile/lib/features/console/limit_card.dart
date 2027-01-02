import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../account_usage.dart';
import '../../console_surface.dart' show consoleMotionReduced;
import '../../dock_style.dart';

const _warm = Color(0xffffb694);
const _full = [Color(0xff4f9dff), Color(0xff7be0c3)];
const _spent = [Color(0xffff9a5c), Color(0xffff5d73)];

/// The parts that a card and a notice share: a large number and a row of cells
/// that empties like a tank. A limit that is used up says when it is back.
class _Limit {
  const _Limit(this.limit, {this.small = false});
  final Allowance limit;

  /// For one line on a phone on its side.
  final bool small;

  double get _left => limit.left ?? 0;
  bool get _low => _left <= lowPercent;
  bool get _used => _left == 0;

  Text _quiet(String text) => Text(
    text,
    style: const TextStyle(
      fontSize: 13,
      height: 1.3,
      letterSpacing: 0,
      color: muted,
    ),
  );

  Widget head() {
    final (:owner, :span) = limitParts(limit.limit);
    // A number that is worth its size, and the word that goes with it.
    final (before, value, after) = switch (_used) {
      true when limit.back.isNotEmpty => ('back in', limit.back, ''),
      true => ('', 'Used up', ''),
      false => ('', '${_left < 1 ? '<1' : _left.round()}%', 'left'),
    };
    final number = Text(
      value,
      maxLines: 1,
      softWrap: false,
      style: TextStyle(
        fontSize: small
            ? 19
            : _used
            ? 22
            : 25,
        height: 1.1,
        letterSpacing: 0,
        fontWeight: FontWeight.w700,
        color: _low ? _warm : Colors.white,
        fontFeatures: const [FontFeature.tabularFigures()],
      ),
    );
    return Semantics(
      label: [if (owner.isNotEmpty) owner, limit.text].join(', '),
      excludeSemantics: true,
      // With large text the number gets a line of its own.
      child: Wrap(
        alignment: WrapAlignment.spaceBetween,
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 10,
        runSpacing: 2,
        children: [
          Text(
            owner.isEmpty ? span : owner,
            style: TextStyle(
              fontSize: small ? 15 : 17,
              height: 1.25,
              letterSpacing: 0,
              fontWeight: FontWeight.w700,
              color: _used ? const Color(0xffc3c9da) : Colors.white,
            ),
          ),
          FittedBox(
            fit: BoxFit.scaleDown,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.baseline,
              textBaseline: TextBaseline.alphabetic,
              spacing: 6,
              children: [
                if (before.isNotEmpty) _quiet(before),
                _low
                    ? number
                    : ShaderMask(
                        blendMode: BlendMode.srcIn,
                        shaderCallback: (box) => const LinearGradient(
                          colors: [Color(0xff7fbaff), Color(0xff8bead0)],
                        ).createShader(box),
                        child: number,
                      ),
                if (after.isNotEmpty) _quiet(after),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget cells(BuildContext context, double height) =>
      TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: _left / 100),
        duration: Duration(
          milliseconds: consoleMotionReduced(context) ? 0 : 650,
        ),
        curve: Curves.easeOutCubic,
        builder: (context, value, _) => CustomPaint(
          size: Size.fromHeight(height),
          painter: _Cells(value, low: _low, used: _used),
        ),
      );

  /// What the head does not say yet, or null.
  Widget? foot() {
    final (:owner, :span) = limitParts(limit.limit);
    final back = limit.back.replaceAll(' ', '\u00a0');
    final text = [
      [
        if (owner.isNotEmpty) span,
        if (limit.back.isNotEmpty) _used ? 'used up' : 'full again in $back',
      ].join(_used ? ' ' : ', '),
      if (limit.old) 'old reading',
    ].where((part) => part.isNotEmpty).join(', ');
    return text.isEmpty
        ? null
        : ExcludeSemantics(
            child: _quiet('${text[0].toUpperCase()}${text.substring(1)}'),
          );
  }
}

BoxDecoration _ground(double radius, {required bool low}) => BoxDecoration(
  borderRadius: BorderRadius.circular(radius),
  border: Border.all(
    color: low ? const Color(0x24ff9a7a) : const Color(0x405fa8ff),
  ),
  gradient: LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: low
        ? const [Color(0xff1f1722), Color(0xff131320)]
        : const [Color(0xff16294a), Color(0xff10202f), Color(0xff0f2427)],
  ),
);

/// One limit with the models that count against it.
class LimitCard extends StatelessWidget {
  const LimitCard({super.key, required this.limit, required this.child});
  final Allowance limit;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final look = _Limit(limit), foot = look.foot();
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: _ground(DockRadius.panel, low: look._low),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          look.head(),
          const SizedBox(height: 11),
          look.cells(context, 14),
          if (foot != null) ...[const SizedBox(height: 8), foot],
          const SizedBox(height: 12),
          child,
        ],
      ),
    );
  }
}

/// A limit that needs attention above the message box, with the ways to go on.
class LimitNotice extends StatelessWidget {
  const LimitNotice({
    super.key,
    required this.limit,
    required this.close,
    required this.actions,
    this.note = '',
  });

  /// Null once the limit is back and only the note is left to say.
  final Allowance? limit;
  final Widget close;

  /// When the chat goes on by itself, or what it still waits for. It takes the
  /// place of the line under the cells, which says less.
  final String note;

  /// A phone on its side has the width for one line and little height.
  final Widget Function(bool oneLine) actions;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final wide =
          box.maxWidth >= 600 &&
          MediaQuery.textScalerOf(context).scale(10) <= 13;
      final shown = limit, look = shown == null ? null : _Limit(shown, small: wide);
      final foot = note.isEmpty
          ? look?.foot()
          : Semantics(
              liveRegion: true,
              child: Text(
                note,
                style: const TextStyle(
                  fontSize: 14,
                  height: 1.35,
                  letterSpacing: 0,
                  color: Colors.white,
                ),
              ),
            );
      return DecoratedBox(
        decoration: _ground(DockRadius.control, low: look?._low ?? false),
        child: wide
            ? Padding(
                padding: const EdgeInsets.fromLTRB(14, 8, 0, 8),
                child: Row(
                  children: [
                    Expanded(
                      flex: 4,
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        spacing: 3,
                        children: [
                          ?look?.head(),
                          ?look?.cells(context, 8),
                          ?foot,
                        ],
                      ),
                    ),
                    const SizedBox(width: 14),
                    Expanded(flex: 5, child: actions(true)),
                    close,
                  ],
                ),
              )
            : Stack(
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Padding(
                          padding: const EdgeInsets.only(right: 34),
                          child: look?.head() ?? foot,
                        ),
                        if (look != null) ...[
                          const SizedBox(height: 8),
                          look.cells(context, 12),
                          if (foot != null) ...[
                            const SizedBox(height: 6),
                            foot,
                          ],
                        ],
                        const SizedBox(height: 10),
                        actions(false),
                      ],
                    ),
                  ),
                  Positioned(top: 0, right: 0, child: close),
                ],
              ),
      );
    },
  );
}

class _Cells extends CustomPainter {
  const _Cells(this.left, {required this.low, required this.used});
  final double left;
  final bool low, used;
  static const count = 20, gap = 3.0;

  @override
  void paint(Canvas canvas, Size size) {
    final wide = (size.width - gap * (count - 1)) / count;
    RRect cell(int at) => RRect.fromRectAndRadius(
      Rect.fromLTWH(at * (wide + gap), 0, wide, size.height),
      const Radius.circular(3.5),
    );
    // Something that is left is never shown as empty.
    final lit = used ? 1 : math.max(1, (left * count).round());
    final all = Offset.zero & size;
    final color = Paint()
      ..shader = LinearGradient(
        colors: low ? _spent : _full,
        begin: low ? Alignment.topCenter : Alignment.centerLeft,
        end: low ? Alignment.bottomCenter : Alignment.centerRight,
      ).createShader(all);
    canvas.drawRRect(
      RRect.fromRectAndRadius(
        Rect.fromLTRB(0, 0, cell(lit - 1).right, size.height),
        const Radius.circular(3.5),
      ),
      Paint()
        ..color = (low ? _spent.last : const Color(0xff5fb8ff)).withValues(
          alpha: low ? .5 : .3,
        )
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 6),
    );
    final empty = Paint()..color = const Color(0xff20222f);
    final edge = Paint()
      ..style = PaintingStyle.stroke
      ..color = const Color(0x1affffff);
    for (var i = 0; i < count; i++) {
      canvas.drawRRect(cell(i), i < lit ? color : empty);
      if (i >= lit) canvas.drawRRect(cell(i).deflate(.5), edge);
    }
  }

  @override
  bool shouldRepaint(_Cells old) =>
      old.left != left || old.low != low || old.used != used;
}
