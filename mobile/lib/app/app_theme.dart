import 'package:flutter/material.dart';

import '../dock_style.dart';

/// Material theme for the active console theme's accents. Every button,
/// chip, menu and surface takes its shape from [DockRadius] here, so screens
/// do not set their own corners.
ThemeData buildDockTheme() {
  final control = dockShape();
  OutlineInputBorder field([BorderSide side = const BorderSide()]) =>
      OutlineInputBorder(
        borderRadius: BorderRadius.circular(DockRadius.control),
        borderSide: side,
      );
  return ThemeData(
    brightness: Brightness.dark,
    useMaterial3: true,
    scaffoldBackgroundColor: ink,
    colorScheme: ColorScheme.dark(
      primary: blue,
      secondary: pink,
      surface: const Color(0xff0b0c14),
      error: const Color(0xffffa7bc),
      // Frames, chips and dividers follow the accent, not plain white.
      outline: blue.withValues(alpha: .55),
      outlineVariant: blue.withValues(alpha: .35),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: ink,
      centerTitle: false,
      titleTextStyle: TextStyle(
        fontSize: 20,
        color: accentText,
        fontWeight: FontWeight.w600,
      ),
    ),
    floatingActionButtonTheme: FloatingActionButtonThemeData(
      shape: control,
      backgroundColor: blue,
      foregroundColor: ink,
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: const Color(0xff11131e),
      border: field(),
      enabledBorder: field(BorderSide(color: blue.withValues(alpha: .55))),
      focusedBorder: field(BorderSide(color: pink, width: 1.5)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(48, 48),
        shape: control,
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size(48, 48),
        shape: control,
        side: BorderSide(color: blue.withValues(alpha: .55)),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        minimumSize: const Size(48, 48),
        shape: control,
      ),
    ),
    segmentedButtonTheme: SegmentedButtonThemeData(
      style: SegmentedButton.styleFrom(minimumSize: const Size(48, 48))
          .copyWith(shape: WidgetStatePropertyAll(control)),
    ),
    iconButtonTheme: IconButtonThemeData(
      style: IconButton.styleFrom(minimumSize: const Size(48, 48)),
    ),
    chipTheme: ChipThemeData(shape: dockShape(radius: DockRadius.small)),
    cardTheme: CardThemeData(shape: control),
    popupMenuTheme: PopupMenuThemeData(shape: control),
    menuTheme: MenuThemeData(
      style: MenuStyle(shape: WidgetStatePropertyAll(control)),
    ),
    dialogTheme: DialogThemeData(shape: dockShape(radius: DockRadius.panel)),
    bottomSheetTheme: const BottomSheetThemeData(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(DockRadius.panel),
        ),
      ),
    ),
    // A short message is a dark card above the bars, like every other surface.
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: const Color(0xff1b1e2d),
      contentTextStyle: const TextStyle(color: Color(0xffe8eaf6), fontSize: 14),
      actionTextColor: blue,
      shape: control,
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: const Color(0xff090a11),
      indicatorColor: blue.withValues(alpha: .24),
      indicatorShape: control,
    ),
    sliderTheme: SliderThemeData(
      trackHeight: 6,
      inactiveTrackColor: Colors.white.withValues(alpha: .1),
      thumbShape: const _GlowThumb(),
      overlayColor: blue.withValues(alpha: .16),
    ),
    badgeTheme: const BadgeThemeData(
      backgroundColor: Color(0xffdc3249),
      textColor: Colors.white,
    ),
  );
}

/// The knob of every slider, in the same soft light as the buttons.
class _GlowThumb extends RoundSliderThumbShape {
  const _GlowThumb() : super(elevation: 0, pressedElevation: 0);

  @override
  void paint(
    PaintingContext context,
    Offset center, {
    required Animation<double> activationAnimation,
    required Animation<double> enableAnimation,
    required bool isDiscrete,
    required TextPainter labelPainter,
    required RenderBox parentBox,
    required SliderThemeData sliderTheme,
    required TextDirection textDirection,
    required double value,
    required double textScaleFactor,
    required Size sizeWithOverflow,
  }) {
    final light = (sliderTheme.thumbColor ?? blue).withValues(
      alpha: .5 * enableAnimation.value,
    );
    context.canvas.drawCircle(
      center,
      12,
      Paint()
        ..color = light
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 7),
    );
    super.paint(
      context,
      center,
      activationAnimation: activationAnimation,
      enableAnimation: enableAnimation,
      isDiscrete: isDiscrete,
      labelPainter: labelPainter,
      parentBox: parentBox,
      sliderTheme: sliderTheme,
      textDirection: textDirection,
      value: value,
      textScaleFactor: textScaleFactor,
      sizeWithOverflow: sizeWithOverflow,
    );
  }
}
