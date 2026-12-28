import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/update_panel.dart';
import 'package:agent_dock_mobile/main.dart';
import 'package:agent_dock_mobile/dock_client.dart';
import 'package:flutter/services.dart';

class UnreachablePC extends DockClient {
  @override
  Future<dynamic> request(
    String method, [
    Map<String, dynamic> payload = const {},
  ]) async {
    fail('Updates must not request anything from the PC: $method');
  }
}

void main() {
  setUp(() => AppUpdates.instance.reset());
  tearDown(() => AppUpdates.instance.reset());

  testWidgets('the Settings tab shows a badge while a newer release is available', (
    tester,
  ) async {
    final client = UnreachablePC()..pairing = {'name': 'PC'};
    addTearDown(client.dispose);
    await tester.pumpWidget(DockApp(client: client));
    await tester.pumpAndSettle();
    final badge = find.byKey(const ValueKey('update-badge'));
    expect(badge, findsNothing);
    AppUpdates.instance
      ..release = {'version': '0.6.0-preview.99', 'url': 'https://example.invalid', 'size': 1}
      ..notifyListeners();
    await tester.pump();
    expect(badge, findsOneWidget);
    expect(find.bySemanticsLabel(RegExp('Update available')), findsOneWidget);
  });

  for (final paired in [false, true]) {
    testWidgets('updates are reachable with no PC connection, paired=$paired', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(320, 740);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      const native = MethodChannel('agentdock/updates');
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        native,
        (_) async => {
          'version': '0.6.0-preview.9',
          'abis': ['arm64-v8a'],
        },
      );
      addTearDown(
        () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          native,
          null,
        ),
      );
      final client = UnreachablePC();
      if (paired) client.pairing = {'name': 'Offline PC'};
      addTearDown(client.dispose);
      await tester.pumpWidget(DockApp(client: client));
      if (paired) {
        await tester.tap(find.byTooltip('More options'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('App & connection'));
        await tester.pumpAndSettle();
      }
      await tester.tap(
        paired ? find.text('App updates') : find.text('Updates'),
      );
      await tester.pumpAndSettle();
      expect(find.byType(UpdatesPage), findsOneWidget);
      expect(find.text('Check for updates'), findsOneWidget);
      expect(find.text('All versions'), findsOneWidget);
      expect(find.text('Preview 9'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }
  test('the news of a release become its headings with their points', () {
    Map<String, dynamic> release(String v, String body, {bool draft = false}) => {'tag_name': 'v$v', 'prerelease': true, 'draft': draft, 'body': body};
    final releases = [
      release('0.6.0-preview.12', '## Later\n- Not yet', draft: true),
      release('0.6.0-preview.10', '# Paddock\r\n\r\nInstall it.\r\n\r\n## Phone\r\n\r\n- Type `/` and press **Start**.\r\n- See the [guide](https://example.com/a).\r\n\r\n## Empty\r\n\r\nText only.\r\n'),
      release('0.6.0-preview.11', '## Fixed\n\n- One thing.'),
      release('0.6.0-preview.9', '## Old\n\n- What you have.'),
      release('0.6.0-preview.8', '## Older\n\n- Before.'),
    ];
    final news = releaseNotes(releases, '0.6.0-preview.9');
    expect(news.map((note) => note.version), ['0.6.0-preview.11', '0.6.0-preview.10']);
    expect(news.last.parts.single.title, 'Phone');
    expect(news.last.parts.single.points, ['Type / and press Start.', 'See the guide.']);
    // Up to date: what the installed version brought.
    expect(releaseNotes(releases, '0.6.0-preview.11').single.parts.single.title, 'Fixed');
    expect(releaseNotes(releases, '0.6.0-preview.12'), hasLength(1));
    expect(releaseNotes([{'tag_name': 'v0.6.0-preview.10', 'prerelease': true}], '0.6.0-preview.9'), isEmpty);
  });

  test('Android update selection chooses the installed architecture and newer channel', () {
    Map<String, dynamic> release(String v, String arch) => {
      'tag_name': 'v$v',
      'prerelease': v.contains('-'),
      'assets': [
        {
          'name': 'Paddock-$v-Android-$arch.apk',
          'browser_download_url':
              'https://github.com/YeerooXY/agentdock/releases/download/v$v/Paddock-$v-Android-$arch.apk',
          'size': 20000,
        },
      ],
    };
    final values = [
      release('0.6.0-preview.10', 'arm64'),
      release('0.6.0-preview.10', 'armv7'),
    ];
    expect(
      androidRelease(values, '0.6.0-preview.9', ['arm64-v8a'])?['url'],
      endsWith('arm64.apk'),
    );
    expect(
      androidRelease(values, '0.6.0-preview.9', ['armeabi-v7a'])?['url'],
      endsWith('armv7.apk'),
    );
    expect(
      androidRelease(values, '0.6.0-preview.9', ['arm64-v8a'])?['sums'],
      isNull,
      reason: 'no checksum asset in this release',
    );
    (values[0]['assets'] as List).add({
      'name': 'SHA256SUMS.txt',
      'browser_download_url':
          'https://github.com/YeerooXY/agentdock/releases/download/v0.6.0-preview.10/SHA256SUMS.txt',
      'size': 300,
    });
    expect(
      androidRelease(values, '0.6.0-preview.9', ['arm64-v8a'])?['sums'],
      endsWith('/v0.6.0-preview.10/SHA256SUMS.txt'),
    );
    expect(androidRelease(values, '0.6.0', ['arm64-v8a']), isNull);
    expect(androidRelease(values, '0.6.0-preview.9', ['x86_64']), isNull);
    expect(isNewer('0.6.0', '0.6.0-preview.10'), isTrue);
    final bad = release('0.7.0', 'arm64');
    bad['assets'][0]['browser_download_url'] = 'https://example.com/app.apk';
    expect(androidRelease([bad], '0.6.0', ['arm64-v8a']), isNull);
  });
}
