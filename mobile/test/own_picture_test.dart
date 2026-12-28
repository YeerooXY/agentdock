import 'dart:io';
import 'dart:ui' as ui;

import 'package:agent_dock_mobile/console_appearance_controls.dart';
import 'package:agent_dock_mobile/console_theme.dart';
import 'package:agent_dock_mobile/dock_client.dart';
import 'package:agent_dock_mobile/features/appearance/own_picture_page.dart';
import 'package:agent_dock_mobile/features/appearance/picture_studio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

import 'widget_test.dart' show FakeDock;

/// A picture with a dark left half and a light right half.
Future<Uint8List> twoHalves({int width = 400, int height = 200}) async {
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  canvas.drawColor(const Color(0xff203040), BlendMode.src);
  canvas.drawRect(
    Rect.fromLTRB(width / 2, 0, width / 1, height / 1),
    Paint()..color = const Color(0xffe8d8c0),
  );
  final image = await recorder.endRecording().toImage(width, height);
  final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
  image.dispose();
  return bytes!.buffer.asUint8List();
}

Uint8List _same(int r, int g, int b) => Uint8List.fromList([
  for (var i = 0; i < 100; i++) ...[r, g, b, 255],
]);

void main() {
  late Directory folder;
  late Uint8List photo;
  List<String> picked = [];
  Object? readError;
  var picks = 0;

  setUpAll(() async => photo = await twoHalves());
  setUp(() {
    folder = Directory.systemTemp.createTempSync('own-picture');
    picked = ['content://photos/1'];
    readError = null;
    picks = 0;
    PictureStudio.folder = () async => folder;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(PictureStudio.media, (call) async {
          if (call.method == 'pickMany') {
            picks++;
            return picked;
          }
          if (call.method == 'cropImage') {
            if (readError != null) throw readError!;
            expect(call.arguments['longest'], 2400);
            return photo;
          }
          return null;
        });
  });
  tearDown(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(PictureStudio.media, null);
    folder.deleteSync(recursive: true);
  });

  /// Reading and drawing pictures takes real time.
  Future<void> work(WidgetTester tester) async {
    for (var i = 0; i < 50; i++) {
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 3)),
      );
      await tester.pump(const Duration(milliseconds: 20));
    }
  }

  List<String> files() => [
    for (final file in folder.listSync()) file.uri.pathSegments.last,
  ];

  Future<FakeDock> open(WidgetTester tester) async {
    tester.view.physicalSize = const Size(384, 832);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final client = FakeDock();
    addTearDown(client.dispose);
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: ConsoleAppearanceControls(client: client),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    return client;
  }

  Future<void> press(WidgetTester tester, String name) async {
    await tester.ensureVisible(find.text(name));
    await tester.pumpAndSettle();
    await tester.tap(find.text(name));
    await work(tester);
  }

  OwnPicture shown(DockClient client) => client.appearance.ownPicture!;

  group('what suits a picture', () {
    const look = OwnPicture('a.jpg', width: 4, height: 3);

    test('a light one gets darker, a dark one stays as it is', () {
      final light = look.suited(_same(250, 250, 250));
      expect(light.light, .25);
      expect(light.color, 1, reason: 'a grey picture stays grey');
      final dark = look.suited(_same(20, 24, 30));
      expect(dark.light, 1);
    });

    test('a dull one gets more color, a flat one more contrast', () {
      final dull = look.suited(_same(140, 120, 118));
      expect(dull.color, 1.3);
      expect(dull.contrast, 1.25);
      final strong = look.suited(
        Uint8List.fromList([
          for (var i = 0; i < 50; i++) ...[255, 20, 0, 255, 0, 10, 90, 255],
        ]),
      );
      expect((strong.color, strong.contrast), (1, 1.25));
    });

    test('the settings of the picture come back as they were saved', () {
      const saved = OwnPicture(
        'background-9.jpg',
        width: 1920,
        height: 1080,
        light: 1.2,
        contrast: .8,
        color: 0,
        blur: .4,
        x: .1,
        y: .9,
      );
      expect(OwnPicture.fromJson(saved.toJson()), saved);
      final wrong = OwnPicture.fromJson({
        ...saved.toJson(),
        'light': 90,
        'contrast': 'much',
        'x': -4,
      })!;
      expect((wrong.light, wrong.contrast, wrong.x), (1.5, 1, 0));
    });

    test('light, contrast and color change the picture as named', () {
      List<double> apply(OwnPicture look, List<double> rgb) {
        final m = look.matrix;
        return [
          for (var row = 0; row < 3; row++)
            m[row * 5] * rgb[0] +
                m[row * 5 + 1] * rgb[1] +
                m[row * 5 + 2] * rgb[2] +
                m[row * 5 + 4],
        ];
      }

      const plain = OwnPicture('a.jpg', width: 1, height: 1, light: 1);
      final same = apply(plain, [200, 100, 50]);
      expect(same.map((v) => v.round()), [200, 100, 50]);
      final half = apply(plain.copyWith(light: .5), [200, 100, 50]);
      expect(half.map((v) => v.round()), [100, 50, 25]);
      final grey = apply(plain.copyWith(color: 0), [200, 100, 50]);
      expect(grey.map((v) => v.round()).toSet(), hasLength(1));
      final flat = apply(plain.copyWith(contrast: .5), [255, 0, 127.5]);
      expect(flat.map((v) => v.round()), [191, 64, 128]);
    });
  });

  testWidgets('My picture opens the photo picker and shows the picture', (
    tester,
  ) async {
    final client = await open(tester);
    await press(tester, 'My picture');
    expect(picks, 1);
    expect(find.byType(OwnPicturePage), findsOneWidget);
    expect(client.appearance.background, 'own');
    final look = shown(client);
    expect((look.width, look.height), (400, 200));
    expect(look.light, lessThan(1), reason: 'half of the picture is light');
    expect(files(), [look.file]);
    expect(find.byKey(const ValueKey('console-own-picture')), findsWidgets);
    expect(client.calls, isEmpty, reason: 'the picture stays on the phone');

    // The part in view follows the finger. The hint goes with the first move.
    double hint() => tester
        .widget<AnimatedOpacity>(
          find.ancestor(
            of: find.text('Drag to move'),
            matching: find.byType(AnimatedOpacity),
          ),
        )
        .opacity;
    expect(hint(), 1);
    final example = find.bySemanticsLabel('Your picture behind a console');
    await tester.drag(example, const Offset(-60, 0));
    await work(tester);
    expect(shown(client).x, greaterThan(.5));
    expect(hint(), 0);
    expect(shown(client).y, .5, reason: 'its height fits exactly');

    // The sliders go in steps, and Auto brings back what suits the picture.
    final sliders = find.byType(Slider);
    expect(sliders, findsNWidgets(4));
    await tester.drag(sliders.first, const Offset(-400, 0));
    await tester.drag(sliders.last, const Offset(60, 0));
    await work(tester);
    expect(shown(client).light, .1);
    expect(shown(client).blur, greaterThan(0));
    final moved = shown(client);
    await tester.tap(find.text('Auto'));
    await work(tester);
    expect(shown(client).light, look.light);
    expect(shown(client).blur, moved.blur, reason: 'blur is a matter of taste');
    expect(shown(client).x, moved.x);

    // Another one takes its place, also in the folder.
    await tester.pump(const Duration(milliseconds: 5));
    await tester.tap(find.text('Change'));
    await work(tester);
    expect(shown(client).file, isNot(look.file));
    expect(files(), [shown(client).file]);

    await tester.pageBack();
    await tester.pumpAndSettle();
    // It is kept while another background is shown.
    await press(tester, 'None');
    expect(client.appearance.background, 'none');
    expect(find.text('Adjust picture'), findsNothing);
    await press(tester, 'My picture');
    expect(picks, 2, reason: 'no question for a picture that is there');
    expect(client.appearance.background, 'own');
    await press(tester, 'Adjust picture');
    await tester.tap(find.text('Remove'));
    await work(tester);
    await tester.pumpAndSettle();
    expect(find.byType(OwnPicturePage), findsNothing);
    expect((client.appearance.background, client.appearance.picture), (
      'theme',
      null,
    ));
    expect(files(), isEmpty);
    expect(tester.takeException(), isNull);
  });

  testWidgets('going back from the photo picker changes nothing', (
    tester,
  ) async {
    picked = [];
    final client = await open(tester);
    await press(tester, 'My picture');
    expect(find.byType(OwnPicturePage), findsNothing);
    expect(client.appearance.background, 'theme');
  });

  testWidgets('a file that is no picture says so and offers another try', (
    tester,
  ) async {
    readError = PlatformException(
      code: 'image',
      message: 'This image could not be opened. Choose another one.',
    );
    final client = await open(tester);
    await press(tester, 'My picture');
    expect(
      find.text('This image could not be opened. Choose another one.'),
      findsOneWidget,
    );
    expect(client.appearance.background, 'theme');
    readError = null;
    await tester.tap(find.text('Choose a picture'));
    await work(tester);
    expect(client.appearance.background, 'own');
    expect(find.byType(Slider), findsNWidgets(4));
  });

  testWidgets('arrow keys move the picture', (tester) async {
    final client = await open(tester);
    await press(tester, 'My picture');
    final before = shown(client).x;
    // Back, Change and Remove come first, then the example.
    for (var i = 0; i < 4; i++) {
      await tester.sendKeyEvent(LogicalKeyboardKey.tab);
    }
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowRight);
    await tester.pump();
    expect(shown(client).x, lessThan(before));
    await work(tester);
  });

  testWidgets('the picture fits small screens, large letters and a phone on its side', (
    tester,
  ) async {
    for (final (size, scale) in [
      (const Size(320, 568), 1.0),
      (const Size(360, 740), 2.0),
      (const Size(780, 360), 1.0),
      (const Size(1000, 1300), 1.0),
    ]) {
      final client = await open(tester);
      await press(tester, 'My picture');
      tester.view.physicalSize = size;
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      await work(tester);
      expect(tester.takeException(), isNull, reason: '$size x $scale');
      for (final (name, kind) in [
        ('Change', TextButton),
        ('Remove', TextButton),
        ('Auto', InkWell),
      ]) {
        await tester.ensureVisible(find.text(name));
        await tester.pumpAndSettle();
        final button = tester.getRect(find.widgetWithText(kind, name));
        expect(button.height, greaterThanOrEqualTo(44));
        expect((Offset.zero & size).contains(button.center), isTrue);
      }
      tester.platformDispatcher.clearTextScaleFactorTestValue();
      await tester.pumpWidget(const SizedBox());
      expect(client.appearance.background, 'own');
    }
  });
}
