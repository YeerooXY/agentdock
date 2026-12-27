import 'package:flutter/material.dart';

/// One line of text. When it is wider than its place it slides to its end and
/// back, with a rest on both sides. With reduced motion it ends in "…".
class SlidingText extends StatefulWidget {
  final String text;
  final TextStyle style;
  const SlidingText(this.text, {super.key, required this.style});

  @override
  State<SlidingText> createState() => _SlidingTextState();
}

class _SlidingTextState extends State<SlidingText>
    with SingleTickerProviderStateMixin {
  late final slide = AnimationController(vsync: this);
  double extra = 0;

  void _follow(double overflow) {
    if (overflow == extra) return;
    extra = overflow;
    if (overflow <= 0) {
      slide.reset();
      return;
    }
    // 30 px a second, resting for a third of the time.
    slide.duration = Duration(milliseconds: 1500 + (overflow / 30 * 1500).round());
    slide.repeat(reverse: true);
  }

  @override
  void dispose() {
    slide.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final style = DefaultTextStyle.of(context).style.merge(widget.style);
      final painter = TextPainter(
        text: TextSpan(text: widget.text, style: style),
        maxLines: 1,
        textScaler: MediaQuery.textScalerOf(context),
        textDirection: Directionality.of(context),
      )..layout();
      final width = painter.width.ceilToDouble();
      painter.dispose();
      final still = MediaQuery.disableAnimationsOf(context);
      final over = still || width <= box.maxWidth ? 0.0 : width - box.maxWidth;
      _follow(over);
      final line = Text(
        widget.text,
        maxLines: 1,
        softWrap: false,
        overflow: over > 0 ? TextOverflow.visible : TextOverflow.ellipsis,
        style: widget.style,
      );
      if (over <= 0) return line;
      return ClipRect(
        child: AnimatedBuilder(
          animation: slide,
          child: line,
          builder: (context, child) => Transform.translate(
            offset: Offset(
              -over *
                  const Interval(
                    .17,
                    .83,
                    curve: Curves.easeInOut,
                  ).transform(slide.value),
              0,
            ),
            child: child,
          ),
        ),
      );
    },
  );
}
