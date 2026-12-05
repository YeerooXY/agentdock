import 'package:flutter/material.dart';

import 'console_theme.dart';

const ink = Color(0xff030407), muted = Color(0xffb3bad0);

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
LinearGradient get dockGradient => LinearGradient(colors: [blue, pink]);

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
    this.radius = 18,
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
      borderRadius: BorderRadius.circular(compact ? 18 : 14),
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
        shape: compact ? const StadiumBorder() : RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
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
