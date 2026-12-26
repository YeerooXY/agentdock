import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';

import '../../dock_client.dart';

/// Hands a documentation's PDF to Android: to a PDF app, or to the app the
/// person picks in the phone's own share sheet. The file stays in this app's
/// cache folder, and an earlier one goes when the next is made.
abstract final class DocumentFiles {
  static const native = MethodChannel('agentdock/documents');

  /// [wanted] says whether the person still waits. Making a PDF can take a
  /// while, and nothing opens over a page they went to meanwhile.
  static Future<void> open(
    DockClient client,
    String project, {
    List<String>? ids,
    bool files = true,
    bool share = false,
    required bool Function() wanted,
  }) async {
    final value = await client.request('projects.document.pdf', {
      'id': project,
      'ids': ?ids,
      'files': files,
    }) as Map;
    if (!wanted()) return;
    final folder = Directory((await native.invokeMethod<String>('folder'))!);
    final old = DateTime.now().subtract(const Duration(hours: 1));
    for (final file in folder.listSync().whereType<File>()) {
      if (file.lastModifiedSync().isBefore(old)) file.deleteSync();
    }
    final file = File('${folder.path}/${fileName('${value['name']}')}');
    file.writeAsBytesSync(base64Decode(value['data'] as String));
    if (!wanted()) return;
    await native.invokeMethod(share ? 'share' : 'open', {'path': file.path});
  }

  /// A name every phone can store: Android counts bytes, and letters of some
  /// languages take three or four.
  static String fileName(String name) {
    final plain = name
        .replaceAll(RegExp(r'\.pdf$', caseSensitive: false), '')
        .replaceAll(RegExp(r'[\s\\/:*?"<>|\x00-\x1f]+'), ' ')
        .trim();
    final short = String.fromCharCodes(plain.runes.take(60)).trim();
    return '${short.isEmpty || short.startsWith('.') ? 'Documentation' : short}.pdf';
  }
}

/// What went wrong, in the words of the PC or of Android.
String documentError(Object error) => switch (error) {
  PlatformException(:final message?) => message,
  TimeoutException() => 'The PC did not answer. Try again.',
  _ => '$error'.replaceFirst(RegExp(r'^Bad state: '), ''),
};
