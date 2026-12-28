import 'dart:io';
import 'dart:ui' as ui;

import 'package:agent_dock_mobile/app/app_theme.dart';
import 'package:agent_dock_mobile/console_surface.dart';
import 'package:agent_dock_mobile/console_theme.dart';
import 'package:agent_dock_mobile/dock_style.dart';
import 'package:agent_dock_mobile/features/appearance/own_picture_page.dart';
import 'package:agent_dock_mobile/features/appearance/picture_studio.dart';
import 'package:agent_dock_mobile/features/console/console_chat_items.dart';
import 'package:agent_dock_mobile/settings_sections.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

import 'widget_test.dart' show FakeDock;

/// Pictures of the consoles' backgrounds and of the pages that change them.
///
/// flutter test test/console_background_visual_test.dart
///   --dart-define=CAPTURE_PHONE=true --dart-define=PHOTO=photo.jpg
/// writes them to artifacts/phone-backgrounds/.
const capture = bool.fromEnvironment('CAPTURE_PHONE');
const _photo = String.fromEnvironment('PHOTO');

Future<void> _loadFonts() async {
  for (final font in [
    ('Roboto', 'roboto-regular.ttf'),
    ('monospace', 'roboto-regular.ttf'),
    ('MaterialIcons', 'materialicons-regular.otf'),
  ]) {
    final data = File(
      '../.build/mobile-tools/flutter/bin/cache/artifacts/material_fonts/${font.$2}',
    ).readAsBytesSync();
    await (FontLoader(
      font.$1,
    )..addFont(Future.value(ByteData.sublistView(data)))).load();
  }
}

void main() {
  final boundary = GlobalKey();

  Future<void> shot(WidgetTester tester, String name) async {
    for (var i = 0; i < 40; i++) {
      await tester.runAsync(() async {
        if (i == 0) {
          for (final element in find.byType(Image).evaluate().toList()) {
            await precacheImage((element.widget as Image).image, element);
          }
          for (final element in find.byType(Container).evaluate().toList()) {
            final look = (element.widget as Container).decoration;
            if (look is BoxDecoration && look.image != null) {
              await precacheImage(look.image!.image, element);
            }
          }
        }
        await Future<void>.delayed(const Duration(milliseconds: 3));
      });
      await tester.pump(const Duration(milliseconds: 20));
    }
    expect(tester.takeException(), isNull, reason: name);
    // Tests leave out soft shadows, and the glow is one.
    debugDisableShadows = false;
    for (final object in tester.allRenderObjects) {
      object.markNeedsPaint();
    }
    await tester.pump();
    await tester.runAsync(() async {
      final image =
          await (boundary.currentContext!.findRenderObject()!
                  as RenderRepaintBoundary)
              .toImage(pixelRatio: 2);
      final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
      File('../artifacts/phone-backgrounds/$name.png')
        ..parent.createSync(recursive: true)
        ..writeAsBytesSync(bytes!.buffer.asUint8List());
      image.dispose();
    });
    debugDisableShadows = true;
  }

  Widget app(Widget home) => RepaintBoundary(
    key: boundary,
    child: MaterialApp(
      debugShowCheckedModeBanner: false,
      theme: buildDockTheme(),
      home: home,
    ),
  );

  testWidgets('pictures of the backgrounds', (tester) async {
    await tester.runAsync(_loadFonts);
    tester.platformDispatcher.accessibilityFeaturesTestValue =
        const FakeAccessibilityFeatures();
    tester.view.physicalSize = const Size(384, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    for (final (theme, festive) in [
      for (final theme in ConsoleTheme.all) (theme.id, false),
      ('classic', true),
      ('icy', true),
      ('redline', true),
      ('christmas', true),
    ]) {
      DockAccent.theme = ConsoleTheme.named(theme);
      await tester.pumpWidget(const SizedBox());
      await tester.pumpWidget(
        app(
          Scaffold(
            backgroundColor: ConsoleTheme.named(theme).background,
            body: ConsoleSurface(
              appearance: ConsoleAppearance(
                themeId: theme,
                festive: festive,
                starLevel: 3,
              ),
              openingKey: theme,
              child: const Padding(
                padding: EdgeInsets.all(18),
                child: Wrap(
                  runSpacing: 18,
                  children: [
                    ChatUserMessage(item: {'text': 'Do all the checks pass?'}),
                    ChatAgentMessage(
                      item: {
                        'text': 'Yes, all 24 of them. I also cleaned up the old files.',
                      },
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
      await shot(tester, 'console-$theme${festive ? '-christmas' : ''}');
    }
    await tester.pumpWidget(const SizedBox());
  }, skip: !capture);

  testWidgets('pictures of the opening', (tester) async {
    await tester.runAsync(_loadFonts);
    tester.platformDispatcher.accessibilityFeaturesTestValue =
        const FakeAccessibilityFeatures();
    tester.view.physicalSize = const Size(384, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    DockAccent.theme = ConsoleTheme.named('christmas');
    for (final ms in [80, 250, 500, 800, 1100]) {
      await tester.pumpWidget(const SizedBox());
      Widget page(bool play) => app(
        Scaffold(
          backgroundColor: DockAccent.theme.background,
          body: ConsoleSurface(
            appearance: const ConsoleAppearance(themeId: 'christmas'),
            openingKey: ms,
            playOpening: play,
            child: const SizedBox(),
          ),
        ),
      );
      await tester.pumpWidget(page(false));
      await tester.runAsync(() async {
        for (final element in find.byType(Image).evaluate().toList()) {
          await precacheImage((element.widget as Image).image, element);
        }
      });
      await tester.pumpWidget(page(true));
      await tester.pump(Duration(milliseconds: ms));
      await tester.runAsync(() async {
        final image =
            await (boundary.currentContext!.findRenderObject()!
                    as RenderRepaintBoundary)
                .toImage();
        final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
        File('../artifacts/phone-backgrounds/opening-$ms.png')
          ..parent.createSync(recursive: true)
          ..writeAsBytesSync(bytes!.buffer.asUint8List());
      });
    }
    await tester.pumpWidget(const SizedBox());
  }, skip: !capture);

  for (final (profile, size, scale) in [
    ('phone', const Size(384, 832), 1.0),
    ('small', const Size(320, 568), 1.0),
    ('large-text', const Size(360, 740), 2.0),
    ('side', const Size(780, 360), 1.0),
  ]) {
    testWidgets('pictures of the pages: $profile', (tester) async {
      await tester.runAsync(_loadFonts);
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      final folder = Directory.systemTemp.createTempSync('backgrounds');
      addTearDown(() => folder.deleteSync(recursive: true));
      PictureStudio.folder = () async => folder;
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(
            PictureStudio.media,
            (call) async => call.method == 'cropImage'
                ? File(_photo).readAsBytesSync()
                : null,
          );
      final client = FakeDock();
      addTearDown(client.dispose);
      client.appearance = client.appearance.copyWith(themeId: 'christmas');
      DockAccent.theme = client.appearance.theme;
      await tester.pumpWidget(app(AppearanceSettings(client: client)));
      await shot(tester, 'settings-$profile');
      await tester.scrollUntilVisible(
        find.text('Christmas effects'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await shot(tester, 'settings-$profile-background');
      await tester.pumpWidget(
        app(OwnPicturePage(client: client, adding: 'content://1')),
      );
      await shot(tester, 'picture-$profile');
      await tester.pumpWidget(app(AppearanceSettings(client: client)));
      await tester.scrollUntilVisible(
        find.text('Console animations'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await shot(tester, 'settings-$profile-own');
    }, skip: !capture || _photo == '');
  }
}
