import 'package:agent_dock_mobile/choice_bar.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/features/previews/preview_picture.dart';
import 'package:agent_dock_mobile/main.dart';

import 'widget_test.dart' show FakeDock;

const _pixel =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/// A choice of three, and an earlier result in the same chat.
List<Map<String, dynamic>> previews({String state = 'open', int? chosen}) => [
  {
    'id': 'set-2',
    'consoleKey': 'key',
    'question': 'Which start page?',
    'choice': true,
    'state': state,
    'chosen': chosen,
    'items': [
      {'title': 'Calm', 'image': 'image-a', 'ratio': 1.6},
      {'title': 'Wide hero', 'image': 'image-b', 'ratio': 1.6, 'text': 'One **large** picture.'},
      {'title': 'Plain text', 'text': 'No picture at all.'},
    ],
  },
  {
    'id': 'set-1',
    'consoleKey': 'key',
    'question': 'New icons',
    'choice': false,
    'state': 'closed',
    'chosen': null,
    'items': [
      {'title': 'Light', 'image': 'image-c'},
    ],
  },
  {
    'id': 'other',
    'consoleKey': 'another chat',
    'question': 'Not for this chat',
    'choice': false,
    'state': 'open',
    'items': [
      {'title': 'Other', 'text': 'x'},
    ],
  },
];

class PreviewDock extends FakeDock {
  PreviewDock({List<Map<String, dynamic>>? sets}) {
    state = {
      ...state,
      'capabilities': ['console.chat.v2'],
      'chatPreviews': sets ?? previews(),
      'sessions': [
        {...(state['sessions'] as List).first as Map<String, dynamic>, 'provider': 'claude', 'consoleKey': 'key', 'launchId': 'launch', 'alive': true, 'chat': true},
      ],
    };
  }
  bool pictures = true;
  String? refuse;

  @override
  Future<dynamic> request(String method, [Map<String, dynamic> payload = const {}]) async {
    if (method == 'images.preview') {
      calls.add('$method ${payload['id']} ${payload['thumbnail']}');
      if (!pictures) throw StateError('Gone.');
      return {'image': _pixel};
    }
    final value = await super.request(method, payload);
    if (method == 'previews.choose') {
      if (refuse != null) throw StateError(refuse!);
      return {'sent': 'I choose B, "Wide hero". ${payload['note']}'};
    }
    if (method == 'console.chat') {
      return {
        'available': true,
        'epoch': 'e',
        'cursor': 2,
        'reset': true,
        'items': [
          {'id': '1', 'n': 1, 'kind': 'tool', 'name': 'Preview', 'summary': 'New icons', 'status': 'done', 'preview': 'set-1'},
          {'id': '2', 'n': 2, 'kind': 'tool', 'name': 'Preview', 'summary': 'Removed earlier', 'status': 'done', 'preview': 'gone'},
        ],
      };
    }
    return value;
  }
}

void main() {
  setUp(PreviewPicture.clearCache);

  Future<PreviewDock> open(WidgetTester tester, {List<Map<String, dynamic>>? sets}) async {
    final client = PreviewDock(sets: sets);
    addTearDown(client.dispose);
    await tester.pumpWidget(DockApp(client: client));
    await tester.pumpAndSettle();
    return client;
  }

  Future<void> reveal(WidgetTester tester, Finder finder) async {
    await tester.scrollUntilVisible(finder, 200, scrollable: find.byType(Scrollable).first);
    await tester.pumpAndSettle();
  }

  testWidgets('an open choice shows above the message box and is sent with a note', (tester) async {
    final client = await open(tester);
    expect(find.text('Which start page?'), findsOneWidget);
    expect(find.text('Choose A, B or C'), findsOneWidget);
    expect(find.text('Not for this chat'), findsNothing);
    expect(client.calls, contains('images.preview image-a true'));

    await tester.tap(find.byKey(const ValueKey('chat-preview')));
    await tester.pumpAndSettle();
    expect(find.text('Calm'), findsOneWidget);
    expect(client.calls, contains('images.preview image-a false'));
    await reveal(tester, find.text('Choose B'));
    await tester.tap(find.text('Choose B'));
    await tester.pumpAndSettle();
    expect(find.text('Choose B, Wide hero'), findsOneWidget);
    await tester.enterText(find.byType(TextField).last, 'with the colors of A');

    // A refusal keeps the sheet and the note.
    client.refuse = 'Answer the open question in this chat first, then choose.';
    await tester.tap(find.text('Send'));
    await tester.pumpAndSettle();
    expect(find.text('Answer the open question in this chat first, then choose.'), findsOneWidget);
    expect(find.text('with the colors of A'), findsOneWidget);

    client.refuse = null;
    await tester.tap(find.text('Send'));
    await tester.pumpAndSettle();
    expect(client.payloads.last, {'id': 'set-2', 'item': 1, 'note': 'with the colors of A'});
    // Like a typed message, in the line above the box and not on top of it.
    expect(find.text('I choose B, "Wide hero". with the colors of A'), findsOneWidget);
    expect(find.byType(SnackBar), findsNothing);
    expect(find.byKey(const ValueKey('chat-preview')), findsOneWidget);
  });

  testWidgets('none of these sends no position', (tester) async {
    final client = await open(tester);
    await tester.tap(find.byKey(const ValueKey('chat-preview')));
    await tester.pumpAndSettle();
    await reveal(tester, find.text('None of these'));
    await tester.tap(find.text('None of these'));
    await tester.pumpAndSettle();
    expect(find.text('What should be different?'), findsOneWidget);
    await tester.tap(find.text('Send'));
    await tester.pumpAndSettle();
    expect(client.calls.last, 'previews.choose');
    expect(client.payloads.last, {'id': 'set-2', 'item': null, 'note': ''});
  });

  testWidgets('a closed preview leaves the card and stays in the menu and the chat', (tester) async {
    final client = await open(tester);
    await tester.tap(find.byTooltip('Close preview'));
    await tester.pumpAndSettle();
    expect(client.calls.last, 'previews.close');
    expect(client.payloads.last, {'id': 'set-2'});
    client.state['chatPreviews'] = previews(state: 'chosen', chosen: 1);
    client.notifyListeners();
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('chat-preview')), findsNothing);

    await tester.tap(find.byTooltip('More options'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Previews'));
    await tester.pumpAndSettle();
    await reveal(tester, find.text('Chosen'));
    await tester.tap(find.byTooltip('Earlier preview'));
    await tester.pumpAndSettle();
    expect(find.text('New icons'), findsOneWidget);
    expect(find.textContaining('Choose'), findsNothing);
    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();

    // The row of the tool call leads to its own pictures; a removed one does nothing.
    await tester.tap(find.text('Preview  New icons'));
    await tester.pumpAndSettle();
    expect(find.text('Light'), findsOneWidget);
    client.state['chatPreviews'] = [];
    client.notifyListeners();
    await tester.pumpAndSettle();
    expect(find.textContaining('no longer available'), findsOneWidget);
    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Preview  Removed earlier'));
    await tester.pumpAndSettle();
    expect(find.text('Preview  Removed earlier'), findsOneWidget);
  });

  testWidgets('pictures open on the whole screen, swap in place and can be loaded again', (tester) async {
    final client = await open(tester);
    client.pictures = false;
    await tester.tap(find.byKey(const ValueKey('chat-preview')));
    await tester.pumpAndSettle();
    expect(find.text('Picture unavailable'), findsWidgets);
    client.pictures = true;
    await tester.tap(find.text('Load again').first);
    await tester.pumpAndSettle();
    await tester.tap(find.bySemanticsLabel('Enlarge A, Calm'));
    await tester.pumpAndSettle();
    expect(find.text('A, Calm'), findsOneWidget);
    // The idea without a picture has no letter here.
    expect(tester.widget<ChoiceBar>(find.byType(ChoiceBar)).options, {'0': 'A', '1': 'B'});
    await tester.tap(find.byKey(const ValueKey('Picture 1')));
    await tester.pumpAndSettle();
    expect(find.text('B, Wide hero'), findsOneWidget);
  });

  testWidgets('nothing appears while the PC keeps previews off the phone', (tester) async {
    await open(tester, sets: []);
    expect(find.byKey(const ValueKey('chat-preview')), findsNothing);
    await tester.tap(find.byTooltip('More options'));
    await tester.pumpAndSettle();
    expect(find.text('Previews'), findsNothing);
  });
}
