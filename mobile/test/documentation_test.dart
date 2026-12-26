import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:agent_dock_mobile/features/projects/document_files.dart';
import 'package:agent_dock_mobile/features/projects/documentation_page.dart';
import 'package:agent_dock_mobile/projects_page.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

import 'widget_test.dart' show FakeDock;

Map<String, dynamic> part(String id, String kind, String title, {bool changed = false}) => {
  'id': id, 'kind': kind, 'title': title, 'line': 'About $id.', 'changed': changed,
};

/// A PC with one project whose documentation the test can change.
class DocumentDock extends FakeDock {
  DocumentDock({this.written = true}) {
    state = {
      ...state,
      'capabilities': ['projects.read', 'projects.documents'],
      'projects': [live()],
      'usage': [
        {'id': 'claude:default', 'provider': 'claude', 'check': {'status': 'current'}, 'windows': [{'label': 'Weekly', 'minutes': 10080, 'usedPercent': 38, 'resetsAt': DateTime.now().millisecondsSinceEpoch + 90000000}]},
      ],
    };
  }
  bool written;
  Map<String, dynamic>? run;
  String? refuse;
  int version = 0;
  Completer<void>? making;
  final parts = [
    part('overview', 'overview', 'What it does'),
    part('buy', 'flow', 'Buying bread', changed: true),
    part('server', 'part', 'The server'),
    part('note:x', 'note', 'Cart rounding'),
  ];

  Map<String, dynamic> live({String mode = 'read'}) => {
    'id': 'p1', 'name': 'Bakery', 'knowledgeMode': mode, 'knowledgeVersion': 0, 'documentVersion': version, 'documentWriting': run?['state'] == 'writing',
  };

  List<Map<String, dynamic>> writers = [
    {'accountId': 'claude:default', 'label': 'Claude', 'model': 'claude-sonnet-5-5', 'local': false},
    {'accountId': 'opencode:strata', 'label': 'qwen3 (local)', 'model': 'strata/local', 'local': true},
  ];

  /// The PC tells the phone that something about the documentation changed.
  void news({String mode = 'read'}) {
    version++;
    state = {...state, 'projects': [live(mode: mode)]};
    notifyListeners();
  }

  /// The PC read an account's usage, for example after a sign-in.
  void usageChecked(String id) {
    state = {
      ...state,
      'usage': [
        {'id': id, 'label': 'Codex', 'check': {'status': 'current', 'observedAt': 1}, 'windows': <Map>[]},
      ],
    };
    notifyListeners();
  }

  @override
  Future<dynamic> request(String method, [Map<String, dynamic> payload = const {}]) async {
    if (!method.startsWith('projects.')) return super.request(method, payload);
    calls.add(method);
    payloads.add(Map.of(payload));
    if (refuse != null) throw StateError(refuse!);
    switch (method) {
      case 'projects.list':
        return [{'id': 'p1', 'name': 'Bakery', 'status': 'active'}];
      case 'projects.detail':
        return {'id': 'p1', 'name': 'Bakery', 'status': 'active', 'consoles': []};
      case 'projects.document':
        return {
          'written': written ? {'updatedAt': DateTime(2026, 12, 24, 10).millisecondsSinceEpoch, 'by': 'Claude', 'wish': 'Short'} : null,
          'run': run,
          'upkeep': null,
          'suggested': 'claude:default',
          'writers': writers,
          'folders': [{'index': 0, 'label': 'Shop'}, {'index': 1, 'label': 'Tools'}],
          'parts': written ? parts : [parts.last],
        };
      case 'projects.document.read':
        final shown = parts.firstWhere((x) => x['id'] == payload['part']);
        return {
          'id': shown['id'], 'title': shown['title'], 'text': 'The **text** of ${shown['id']}.', 'files': ['src/server.js'], 'changed': shown['changed'],
          'links': [if (shown['id'] == 'buy') {'id': 'server', 'title': 'The server'}],
        };
      case 'projects.document.write':
        run = {'state': 'writing', 'update': payload['update'], 'startedAt': DateTime(2026, 12, 26, 9, 5).millisecondsSinceEpoch, 'by': 'Claude', 'model': 'claude-sonnet-5-5', 'error': ''};
        news();
        return run;
      case 'projects.document.stop':
        run = {'state': 'stopped', 'by': 'Claude', 'error': 'You stopped the writing. The documentation was not changed.'};
        news();
        return true;
      case 'projects.document.pdf':
        if (making != null) await making!.future;
        return {'name': 'Bakery: documentation.pdf', 'data': base64Encode(utf8.encode('%PDF-1.7 bakery'))};
    }
    throw StateError('Unexpected $method');
  }
}

void main() {
  late Directory folder;
  late List<MethodCall> native;
  PlatformException? noApp;

  setUp(() {
    folder = Directory.systemTemp.createTempSync('documents-');
    native = [];
    noApp = null;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(DocumentFiles.native, (call) async {
      if (call.method == 'folder') return folder.path;
      native.add(call);
      if (noApp != null) throw noApp!;
      return true;
    });
  });
  tearDown(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(DocumentFiles.native, null);
    folder.deleteSync(recursive: true);
  });

  Future<void> show(WidgetTester tester, DocumentDock client, {double scale = 1, Size size = const Size(360, 780)}) async {
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    addTearDown(client.dispose);
    await tester.pumpWidget(MaterialApp(
      builder: (context, child) => MediaQuery(data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(scale)), child: child!),
      home: DocumentationPage(client: client, id: 'p1'),
    ));
    // The spinner of a running job never settles.
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
  }

  Future<void> reveal(WidgetTester tester, Finder finder) async {
    await tester.scrollUntilVisible(finder, 200, scrollable: find.byType(Scrollable).first);
    await tester.pump(const Duration(milliseconds: 400));
  }

  Future<void> tapAndPump(WidgetTester tester, Finder finder) async {
    await tester.tap(finder);
    for (var i = 0; i < 4; i++) {
      await tester.pump(const Duration(milliseconds: 200));
    }
  }

  testWidgets('a project leads to its contents, a part, and the parts it names', (tester) async {
    final client = DocumentDock();
    addTearDown(client.dispose);
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: ProjectsPage(client: client, onConsoleSelected: () {}))));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Bakery'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Documentation'));
    await tester.pumpAndSettle();

    expect(find.textContaining('written by Claude'), findsOneWidget);
    double top(String text) => tester.getTopLeft(find.text(text)).dy;
    expect([top('Overview'), top('What it does'), top('How it works'), top('Buying bread')], orderedEquals([top('Overview'), top('What it does'), top('How it works'), top('Buying bread')]..sort()));
    expect(find.text('One part describes code that changed since.'), findsOneWidget);
    await reveal(tester, find.text('Buying bread'));
    await tester.tap(find.text('Buying bread'));
    await tester.pumpAndSettle();
    expect(find.text('The code behind this part changed after it was written.'), findsOneWidget);
    expect(find.textContaining('The text of buy.', findRichText: true), findsWidgets);
    await tester.tap(find.text('Code files (1)'));
    await tester.pumpAndSettle();
    expect(find.text('src/server.js'), findsOneWidget);
    await tester.tap(find.widgetWithText(TextButton, 'The server'));
    await tester.pumpAndSettle();
    expect(find.textContaining('The text of server.', findRichText: true), findsWidgets);
    expect(client.payloads.last, {'id': 'p1', 'part': 'server'});
  });

  testWidgets('the PDF opens in the PDF app, and says when there is none', (tester) async {
    final client = DocumentDock();
    await show(tester, client);
    File('${folder.path}/old.pdf')
      ..writeAsStringSync('old')
      ..setLastModifiedSync(DateTime.now().subtract(const Duration(days: 1)));
    await tapAndPump(tester, find.text('Open PDF'));
    expect(client.payloads.last, {'id': 'p1', 'files': true});
    expect(native.single.method, 'open');
    final file = File((native.single.arguments as Map)['path'] as String);
    expect(file.uri.pathSegments.last, 'Bakery documentation.pdf');
    expect(file.readAsStringSync(), '%PDF-1.7 bakery');
    expect(File('${folder.path}/old.pdf').existsSync(), isFalse);

    noApp = PlatformException(code: 'viewer', message: 'No app on this phone opens PDF files.');
    await tapAndPump(tester, find.text('Open PDF'));
    expect(find.text('No app on this phone opens PDF files.'), findsOneWidget);
  });

  testWidgets('nothing opens after the person left the page', (tester) async {
    final client = DocumentDock()..making = Completer();
    await show(tester, client);
    await tester.tap(find.text('Open PDF'));
    await tester.pump();
    expect(find.text('Making the PDF'), findsOneWidget);
    await tester.tap(find.text('Making the PDF'));
    await tester.pump();
    expect(client.calls.where((call) => call == 'projects.document.pdf').length, 1);
    await tester.pumpWidget(const SizedBox());
    client.making!.complete();
    await tester.pump();
    expect(native, isEmpty);
  });

  testWidgets('a copy contains what the person chose and goes to an app they pick', (tester) async {
    final client = DocumentDock();
    await show(tester, client);
    await tapAndPump(tester, find.text('Share a copy'));
    await tapAndPump(tester, find.widgetWithText(CheckboxListTile, 'Everything'));
    await tapAndPump(tester, find.text('Choose an app'));
    expect(find.text('Choose at least one part.'), findsOneWidget);
    expect(client.calls, isNot(contains('projects.document.pdf')));
    await tapAndPump(tester, find.widgetWithText(CheckboxListTile, 'Buying bread'));
    await tapAndPump(tester, find.widgetWithText(CheckboxListTile, 'Notes from agents (1)'));
    await tapAndPump(tester, find.widgetWithText(CheckboxListTile, 'Names of the code files'));
    await tapAndPump(tester, find.text('Choose an app'));
    expect(client.payloads.last, {'id': 'p1', 'ids': ['buy', 'note:x'], 'files': false});
    expect(native.single.method, 'share');
    expect(find.text('Choose an app'), findsNothing);
  });

  testWidgets('while nothing is written the notes make a PDF and a copy of their own', (tester) async {
    final client = DocumentDock(written: false);
    await show(tester, client);
    await reveal(tester, find.text('Notes from agents (1)'));
    await tapAndPump(tester, find.text('Notes from agents (1)'));
    await reveal(tester, find.text('Share the notes'));
    await tapAndPump(tester, find.text('Open notes as PDF'));
    expect(native.single.method, 'open');
    await tapAndPump(tester, find.text('Share the notes'));
    expect(find.text('Everything'), findsNothing);
    await tapAndPump(tester, find.text('Choose an app'));
    expect(client.payloads.last, {'id': 'p1', 'ids': ['note:x'], 'files': true});
    expect(native.last.method, 'share');
  });

  testWidgets('writing starts with the chosen account, folder and wishes, and can be stopped', (tester) async {
    final client = DocumentDock(written: false);
    await show(tester, client);
    expect(find.text('Nothing is written yet'), findsOneWidget);
    expect(find.text('Claude, 62% left'), findsOneWidget);
    expect(find.textContaining('20 minutes and counts toward the usage'), findsOneWidget);
    await tester.enterText(find.byType(TextField), 'In Hungarian');
    client.news();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('In Hungarian'), findsOneWidget);
    await tapAndPump(tester, find.text('Claude, 62% left'));
    await tapAndPump(tester, find.text('qwen3 (local)').last);
    expect(find.textContaining('45 minutes.'), findsOneWidget);
    await tapAndPump(tester, find.text('Shop'));
    await tapAndPump(tester, find.text('Tools').last);
    await reveal(tester, find.text('Write the documentation'));
    await tapAndPump(tester, find.text('Write the documentation'));
    final sent = client.payloads[client.calls.indexOf('projects.document.write')];
    expect(sent, {'id': 'p1', 'update': false, 'folderIndex': 1, 'accountId': 'opencode:strata', 'wish': 'In Hungarian'});
    expect(find.text('Claude is writing the documentation'), findsOneWidget);
    expect(find.text('Write the documentation'), findsNothing);
    await tapAndPump(tester, find.text('Stop'));
    expect(find.text('You stopped the writing. The documentation was not changed.'), findsOneWidget);
    expect(find.text('Write the documentation'), findsOneWidget);
  });

  testWidgets('an account that signs in on the PC can write without a reload', (tester) async {
    final client = DocumentDock()..writers = [];
    await show(tester, client);
    expect(find.textContaining('To update it, sign in to an agent on your PC'), findsOneWidget);
    client
      ..writers = [
        {'accountId': 'codex:paid', 'label': 'Codex', 'model': '', 'local': false, 'funding': 'metered'},
      ]
      ..usageChecked('codex:paid');
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.textContaining('code that changed since. The update is paid per use.'), findsOneWidget);
    expect(find.text('Update with Codex'), findsOneWidget);
    await reveal(tester, find.text('Write it again'));
    await tapAndPump(tester, find.text('Write it again'));
    expect(find.text('Its default model'), findsOneWidget);
    expect(find.textContaining('20 minutes and is paid per use on this account.'), findsOneWidget);
  });

  testWidgets('news from the PC show without a tap, and off hides everything', (tester) async {
    final client = DocumentDock();
    await show(tester, client);
    await tapAndPump(tester, find.text('Update with Claude'));
    expect(client.payloads[client.calls.indexOf('projects.document.write')], containsPair('update', true));
    expect(find.text('Claude is updating the documentation'), findsOneWidget);
    expect(find.text('What it does'), findsOneWidget);
    client
      ..run = null
      ..parts[1]['changed'] = false
      ..news();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.textContaining('changed since'), findsNothing);
    final before = client.calls.length;
    client.news(mode: 'off');
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.textContaining('Documentation is off for this project.'), findsOneWidget);
    expect(find.text('What it does'), findsNothing);
    expect(client.calls.length, before);
  });

  testWidgets('a new version starts from the wishes of the last one', (tester) async {
    final client = DocumentDock();
    await show(tester, client);
    await reveal(tester, find.text('Write it again'));
    await tapAndPump(tester, find.text('Write it again'));
    expect(find.text('Short'), findsOneWidget);
    client.news();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('Short'), findsOneWidget, reason: 'the section stays open');
    await reveal(tester, find.text('Write a new version'));
    await tapAndPump(tester, find.text('Write a new version'));
    expect(client.payloads[client.calls.indexOf('projects.document.write')], {'id': 'p1', 'update': false, 'folderIndex': 0, 'accountId': 'claude:default', 'wish': 'Short'});
    expect(tester.takeException(), isNull);
  });

  testWidgets('a failed answer offers another try, and an offline phone keeps the text', (tester) async {
    final client = DocumentDock()..refuse = 'The project folder is missing.';
    await show(tester, client);
    expect(find.text('The project folder is missing.'), findsOneWidget);
    client.refuse = null;
    await tapAndPump(tester, find.text('Try again'));
    expect(find.text('What it does'), findsOneWidget);
    client.connected = false;
    client.notifyListeners();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('What it does'), findsOneWidget);
  });

  for (final written in [true, false]) {
    testWidgets('a narrow phone with large text shows everything: written=$written', (tester) async {
      final client = DocumentDock(written: written);
      client.parts[2]['title'] = 'The server and everything that has a deliberately long name';
      await show(tester, client, scale: 2, size: const Size(320, 640));
      expect(tester.takeException(), isNull);
      await reveal(tester, find.text('Notes from agents (1)'));
      expect(tester.takeException(), isNull);
      await tapAndPump(tester, find.text('Notes from agents (1)'));
      expect(tester.takeException(), isNull);
      if (!written) return;
      await reveal(tester, find.text('Write it again'));
      await tapAndPump(tester, find.text('Write it again'));
      await reveal(tester, find.text('Write a new version'));
      expect(tester.takeException(), isNull);
      await tester.scrollUntilVisible(find.text('Share a copy'), -300, scrollable: find.byType(Scrollable).first);
      await tester.pumpAndSettle();
      await tapAndPump(tester, find.text('Share a copy'));
      expect(tester.takeException(), isNull);
      expect(find.text('Choose an app').hitTestable(), findsOneWidget);
    });
  }

  test('file names fit every phone', () {
    expect(DocumentFiles.fileName('Bakery: documentation.pdf'), 'Bakery documentation.pdf');
    expect(DocumentFiles.fileName('../../x.PDF'), 'Documentation.pdf');
    expect(DocumentFiles.fileName(''), 'Documentation.pdf');
    expect(utf8.encode(DocumentFiles.fileName('漢' * 200)).length, lessThan(255));
    expect(DocumentFiles.fileName('${'😀' * 200}.pdf'), '${'😀' * 60}.pdf');
  });
}
