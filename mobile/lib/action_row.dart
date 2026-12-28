import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';

import 'dock_style.dart';

/// The buttons that belong together. They share one line with the same width.
/// When it is too narrow, the first and most important one gets its own line,
/// and with very long texts every button does.
class ActionRow extends StatelessWidget {
  const ActionRow({super.key, required this.children, this.oneLine = false});
  final List<Widget> children;

  /// Where the height is short. Long texts then end with dots.
  final bool oneLine;

  @override
  Widget build(BuildContext context) {
    final style = TextButtonTheme.of(context).style;
    // Text buttons get a soft ground, so that each one shows its size.
    final soft = ButtonStyle(
      backgroundColor: WidgetStateProperty.resolveWith(
        (states) => blue.withValues(
          alpha: states.contains(WidgetState.disabled) ? .06 : .12,
        ),
      ),
      padding: const WidgetStatePropertyAll(
        EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      ),
    );
    return TextButtonTheme(
      data: TextButtonThemeData(style: soft.merge(style)),
      child: _Lines(oneLine: oneLine, children: children),
    );
  }
}

class _Lines extends MultiChildRenderObjectWidget {
  const _Lines({required this.oneLine, required super.children});
  final bool oneLine;

  @override
  RenderObject createRenderObject(BuildContext context) =>
      _RenderLines(oneLine);

  @override
  void updateRenderObject(BuildContext context, _RenderLines renderObject) =>
      renderObject.oneLine = oneLine;
}

class _Place extends ContainerBoxParentData<RenderBox> {}

class _RenderLines extends RenderBox
    with
        ContainerRenderObjectMixin<RenderBox, _Place>,
        RenderBoxContainerDefaultsMixin<RenderBox, _Place> {
  _RenderLines(this._oneLine);
  static const _gap = 8.0;

  bool _oneLine;
  set oneLine(bool value) {
    if (value == _oneLine) return;
    _oneLine = value;
    markNeedsLayout();
  }

  @override
  void setupParentData(RenderBox child) {
    if (child.parentData is! _Place) child.parentData = _Place();
  }

  double _widest(List<RenderBox> buttons) => buttons.fold(
    0,
    (most, child) =>
        math.max(most, child.getMaxIntrinsicWidth(double.infinity)),
  );

  /// The buttons of each line.
  List<List<RenderBox>> _lines(double width) {
    final all = getChildrenAsList();
    bool fits(List<RenderBox> line) =>
        _widest(line) * line.length + _gap * (line.length - 1) <= width;
    if (all.length < 2 || _oneLine || fits(all)) {
      return [if (all.isNotEmpty) all];
    }
    final rest = all.sublist(1);
    if (rest.length > 1 && fits(rest)) {
      return [
        [all.first],
        rest,
      ];
    }
    return [
      for (final child in all) [child],
    ];
  }

  Size _arrange(
    BoxConstraints box,
    Size Function(RenderBox, BoxConstraints) size, {
    bool place = false,
  }) {
    final width = box.hasBoundedWidth
        ? box.maxWidth
        : computeMaxIntrinsicWidth(double.infinity);
    var top = 0.0;
    for (final line in _lines(width)) {
      if (top > 0) top += _gap;
      final each = (width - _gap * (line.length - 1)) / line.length;
      final height = line.fold(
        0.0,
        (most, child) => math.max(
          most,
          size(child, BoxConstraints.tightFor(width: each)).height,
        ),
      );
      if (place) {
        for (final (index, child) in line.indexed) {
          child.layout(BoxConstraints.tight(Size(each, height)));
          (child.parentData! as _Place).offset = Offset(
            index * (each + _gap),
            top,
          );
        }
      }
      top += height;
    }
    return box.constrain(Size(width, top));
  }

  @override
  void performLayout() => size = _arrange(
    constraints,
    (child, box) => child.getDryLayout(box),
    place: true,
  );

  @override
  Size computeDryLayout(BoxConstraints constraints) =>
      _arrange(constraints, (child, box) => child.getDryLayout(box));

  @override
  double computeMaxIntrinsicWidth(double height) =>
      _widest(getChildrenAsList()) * childCount +
      _gap * math.max(0, childCount - 1);

  @override
  double computeMinIntrinsicWidth(double height) =>
      _widest(getChildrenAsList());

  @override
  double computeMaxIntrinsicHeight(double width) =>
      getDryLayout(BoxConstraints(maxWidth: width)).height;

  @override
  double computeMinIntrinsicHeight(double width) =>
      computeMaxIntrinsicHeight(width);

  @override
  double? computeDistanceToActualBaseline(TextBaseline baseline) =>
      defaultComputeDistanceToFirstActualBaseline(baseline);

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) =>
      defaultHitTestChildren(result, position: position);

  @override
  void paint(PaintingContext context, Offset offset) =>
      defaultPaint(context, offset);
}
