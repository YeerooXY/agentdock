import 'package:flutter/material.dart';

import 'console_theme.dart';

const ink = Color(0xff030407), muted = Color(0xffb3bad0);

/// Body text on console surfaces: terminal, chat and floating controls.
const consoleText = Color(0xffe4e7ef);

/// Corner radii. The app uses rounded rectangles only: no pill-shaped
/// buttons, fields or tags. Icon-only buttons stay circular.
abstract final class DockRadius {
  /// Console frames, sheets and dialogs.
  static const double panel = 18;

  /// Buttons, fields, cards, menus, messages and tool rows.
  static const double control = 14;

  /// A control inside a [control] box with 4 px padding, so corners nest.
  static const double inset = control - 4;

  /// Keys, chips, tags, code blocks and thumbnails.
  static const double small = 8;
}

/// The shared control shape, with an optional outline.
RoundedRectangleBorder dockShape({
  double radius = DockRadius.control,
  BorderSide side = BorderSide.none,
}) => RoundedRectangleBorder(
  borderRadius: BorderRadius.circular(radius),
  side: side,
);

/// The selected theme colors the whole app, as on the desktop. Void's frame
/// colors are too dark for text, so its interface accents are lighter.
class DockAccent {
  static ConsoleTheme theme = ConsoleTheme.all.first;
  static Color get primary =>
      theme.id == 'void' ? const Color(0xff8f80ff) : theme.primary;
  static Color get secondary =>
      theme.id == 'void' ? const Color(0xffb9a8ff) : theme.secondary;
}

Color get blue => DockAccent.primary;
Color get pink => DockAccent.secondary;

/// The second color for text. Redline's is too dark to read on black.
Color get accentText => pink.computeLuminance() < .18 ? blue : pink;
LinearGradient get dockGradient => LinearGradient(colors: [blue, pink]);

/// For widgets that stand somewhere as `const` and use these colors. Flutter
/// builds them again after a change of the theme only when they ask for it.
void followTheme(BuildContext context) => Theme.of(context);

/// How wide a line of text gets in this place.
double textWidth(BuildContext context, String text, [TextStyle? style]) {
  final painter = TextPainter(
    text: TextSpan(
      text: text,
      style: DefaultTextStyle.of(context).style.merge(style),
    ),
    maxLines: 1,
    textScaler: MediaQuery.textScalerOf(context),
    textDirection: TextDirection.ltr,
  )..layout();
  final width = painter.width.ceilToDouble();
  painter.dispose();
  return width;
}

Color? projectColor(Object? value) {
  if (value is! String || !RegExp(r'^#[a-fA-F0-9]{6}$').hasMatch(value)) {
    return null;
  }
  return Color(0xff000000 | int.parse(value.substring(1), radix: 16));
}

/// A quiet accent border shared by the console and usage cards.
class DockFrame extends StatelessWidget {
  final Widget child;
  final bool ready;
  final double radius;
  final Color background;
  const DockFrame({
    super.key,
    required this.child,
    this.ready = false,
    this.radius = DockRadius.panel,
    this.background = const Color(0xff0b0c14),
  });

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(1),
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(radius),
      gradient: LinearGradient(
        colors: ready
            ? const [Color(0xff74c69a), Color(0xff4c9b70)]
            : [blue.withValues(alpha: .55), pink.withValues(alpha: .55)],
      ),
    ),
    child: ClipRRect(
      borderRadius: BorderRadius.circular(radius - 1),
      child: Material(color: background, child: child),
    ),
  );
}

class DockSendButton extends StatelessWidget {
  final VoidCallback? onPressed;
  final bool sending;
  /// Smaller button that fits inside the composer field.
  final bool compact;
  const DockSendButton({super.key, this.onPressed, this.sending = false, this.compact = false});

  @override
  Widget build(BuildContext context) => DecoratedBox(
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(
        compact ? DockRadius.inset : DockRadius.control,
      ),
      gradient: onPressed != null || sending ? dockGradient : null,
      color: const Color(0xff292637),
    ),
    child: IconButton(
      tooltip: 'Send to console',
      onPressed: onPressed,
      style: IconButton.styleFrom(
        foregroundColor: ink,
        disabledForegroundColor: muted,
        minimumSize: compact ? const Size(48, 36) : const Size(48, 48),
        fixedSize: compact ? const Size(48, 36) : null,
        maximumSize: compact ? const Size(48, 36) : null,
        padding: compact ? EdgeInsets.zero : null,
        shape: dockShape(
          radius: compact ? DockRadius.inset : DockRadius.control,
        ),
      ),
      icon: sending
          ? const SizedBox(
              width: 20,
              height: 20,
              child: CircularProgressIndicator(strokeWidth: 2, color: ink),
            )
          : Icon(Icons.arrow_upward, size: compact ? 20 : 24),
    ),
  );
}

/// A button's icon, or the spinner while its action runs.
class BusyIcon extends StatelessWidget {
  const BusyIcon(this.icon, {super.key, required this.busy});
  final IconData icon;
  final bool busy;

  @override
  Widget build(BuildContext context) => busy
      ? SizedBox.square(
          dimension: 18,
          child: CircularProgressIndicator(
            strokeWidth: 2,
            color: IconTheme.of(context).color,
          ),
        )
      : Icon(icon);
}
