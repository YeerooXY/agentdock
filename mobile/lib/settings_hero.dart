import 'package:flutter/material.dart';

import 'dock_style.dart';
import 'settings_rows.dart';

/// A grey picture of the app in the colors of the theme.
class SettingsPicture extends StatelessWidget {
  const SettingsPicture(this.asset, {super.key, this.width, this.height});
  final String asset;
  final double? width, height;

  @override
  Widget build(BuildContext context) {
    followTheme(context);
    return ExcludeSemantics(
      child: ShaderMask(
        blendMode: BlendMode.modulate,
        shaderCallback: (bounds) => LinearGradient(
          colors: [
            Color.lerp(blue, Colors.white, .25)!,
            Color.lerp(pink, Colors.white, .1)!,
          ],
        ).createShader(bounds),
        child: Image.asset(
          asset,
          width: width,
          height: height,
          fit: BoxFit.contain,
        ),
      ),
    );
  }
}

/// The top of a settings page: what matters most in large letters, with a
/// picture of what the page is about.
class SettingsHero extends StatelessWidget {
  const SettingsHero({
    super.key,
    required this.picture,
    this.title = '',
    this.lines = const [],
    this.action,
    this.busy = false,
  });

  /// The name of a picture in assets/settings, or the path of another one.
  final String picture;
  final String title;
  final List<String> lines;
  final Widget? action;

  /// Waits for its text.
  final bool busy;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      // Large letters need the whole width.
      final large = MediaQuery.textScalerOf(context).scale(10) > 14;
      final side = large ? 0.0 : (box.maxWidth * (box.maxWidth < 310 ? .36 : .44)).clamp(0.0, 200.0);
      return Container(
        margin: const EdgeInsets.only(top: 8),
        constraints: const BoxConstraints(minHeight: 212),
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(DockRadius.panel),
          gradient: RadialGradient(
            center: const Alignment(.65, 0),
            radius: 1.2,
            colors: [
              Color.alphaBlend(blue.withValues(alpha: .22), settingsSurface),
              settingsSurface,
            ],
          ),
        ),
        child: Stack(
          children: [
            if (side > 0)
              Positioned(
                top: 14,
                bottom: 14,
                right: 12,
                width: side,
                child: Center(
                  child: _Arrive(
                    child: SettingsPicture(
                      picture.contains('/')
                          ? picture
                          : 'assets/settings/$picture.webp',
                      height: 188,
                    ),
                  ),
                ),
              ),
            Padding(
              padding: EdgeInsets.fromLTRB(18, 18, side > 0 ? side + 20 : 18, 18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (busy)
                    Semantics(
                      label: 'Loading',
                      child: const SizedBox.square(
                        dimension: 26,
                        child: CircularProgressIndicator(strokeWidth: 3),
                      ),
                    ),
                  if (title.isNotEmpty)
                    Text(
                      title,
                      maxLines: 4,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 28,
                        height: 1.12,
                        letterSpacing: -.3,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  for (final (index, line) in lines.indexed)
                    Padding(
                      padding: EdgeInsets.only(top: index == 0 ? 8 : 3),
                      child: Text(
                        line,
                        style: const TextStyle(color: muted, height: 1.35),
                      ),
                    ),
                  if (action != null) ...[const SizedBox(height: 16), action!],
                ],
              ),
            ),
          ],
        ),
      );
    },
  );
}

/// The picture comes in softly when its page opens.
class _Arrive extends StatelessWidget {
  const _Arrive({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => MediaQuery.disableAnimationsOf(context)
      ? child
      : TweenAnimationBuilder<double>(
          tween: Tween(begin: 0, end: 1),
          duration: const Duration(milliseconds: 420),
          curve: Curves.easeOutCubic,
          builder: (context, value, child) => Opacity(
            opacity: value,
            child: Transform.translate(
              offset: Offset(22 * (1 - value), 0),
              child: child,
            ),
          ),
          child: child,
        );
}
