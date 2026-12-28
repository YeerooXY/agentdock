import 'dart:io';

import 'package:flutter/services.dart';

/// Loads the app's font, so that text is as wide as on a phone. The plain test
/// font draws every letter as a wide square.
Future<void> loadRealFont() async {
  // The test program is in bin/cache/artifacts/engine/<system>/ of Flutter.
  final artifacts = File(Platform.resolvedExecutable).parent.parent.parent;
  final files = Directory('${artifacts.path}/material_fonts').listSync();
  for (final (family, name) in [
    ('Roboto', 'roboto-regular.ttf'),
    ('MaterialIcons', 'materialicons-regular.otf'),
  ]) {
    final file = files.whereType<File>().firstWhere(
      (file) => file.uri.pathSegments.last.toLowerCase() == name,
    );
    await (FontLoader(family)
          ..addFont(Future.value(ByteData.sublistView(file.readAsBytesSync()))))
        .load();
  }
}
