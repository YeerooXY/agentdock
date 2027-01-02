import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/console_drafts.dart';
import 'package:agent_dock_mobile/console_theme.dart';
import 'package:agent_dock_mobile/main.dart';

import 'preview_pictures.dart';
import 'schedule_samples.dart';
import 'widget_test.dart' show FakeDock;

/// Every main screen with a full and an empty PC, on a small phone, with large
/// text and on its side. Nothing may overflow.
///
/// flutter test test/phone_screens_test.dart --dart-define=CAPTURE_PHONE=true
/// also writes screenshots to artifacts/phone/.
const capture = bool.fromEnvironment('CAPTURE_PHONE');

const _hour = 3600000, _day = 24 * _hour;

Map<String, dynamic> _window(String label, int minutes, num used, int resets) => {
  'label': label,
  'minutes': minutes,
  'usedPercent': used,
  'resetsAt': DateTime.now().millisecondsSinceEpoch + resets,
};

const _accounts = [
  ('claude:default', 'claude', 'Claude Code'),
  ('claude-work', 'claude', 'Work'),
  ('claude-side', 'claude', 'Side projects'),
  ('codex:default', 'codex', 'Codex'),
  ('kiro:default', 'kiro', 'Kiro'),
];

String _banner(String name) => 'data:image/jpeg;base64,${base64Encode(File('assets/cards/$name.webp').readAsBytesSync())}';

/// A PC with projects, tasks, several accounts and consoles in every state.
class BusyDock extends FakeDock {
  BusyDock() {
    final now = DateTime.now().millisecondsSinceEpoch;
    final windows = {
      'claude:default': [_window('5-hour', 300, 96, _hour), _window('Weekly', 10080, 71, 2 * _day)],
      'claude-work': [_window('5-hour', 300, 12, 4 * _hour), _window('Weekly', 10080, 38, 5 * _day)],
      'claude-side': [_window('5-hour', 300, 100, _hour ~/ 2), _window('Weekly', 10080, 64, 3 * _day)],
      'codex:default': [_window('5-hour', 300, 38, 2 * _hour), _window('Weekly', 10080, 22, 4 * _day)],
    };
    usage = {
      'accounts': [
        for (final (id, provider, label) in _accounts)
          {
            'id': id,
            'provider': provider,
            'label': label,
            'usageCheck': windows[id] == null
                ? {'status': 'sign-in', 'checkedAt': now - 60000, 'message': 'Sign in through this CLI, then refresh.'}
                : {'status': 'current', 'checkedAt': now - 90000},
          },
      ],
      'limits': [
        for (final (id, provider, _) in _accounts)
          if (windows[id] != null)
            {'id': id, 'accountId': id, 'provider': provider, 'observedAt': now - 90000, 'windows': windows[id]},
      ],
    };
    Map<String, dynamic> console(int slot, String provider, String? account, String status, String name, String project) => {
      'id': 'session-$slot',
      'consoleKey': 'key-$slot',
      'launchId': 'launch-$slot',
      'slot': slot,
      'name': name,
      'provider': provider,
      'state': status,
      'said': true,
      'alive': true,
      'projectId': project,
      'accountId': account,
      if (provider == 'claude') ...{'model': 'claude-opus-5-6', 'effort': 'high'},
      'accountLabel': _accounts.where((a) => a.$1 == account).firstOrNull?.$3,
      'modelName': provider == 'claude' ? 'Opus 5.6' : null,
      'draftSupported': true,
      'switchMethod': account == null ? 'none' : 'resume',
      'switchTargets': [
        for (final (id, kind, label) in _accounts)
          if (account != null && kind == provider && id != account) {'id': id, 'label': label, 'ready': true},
      ],
    };
    Map<String, dynamic> task(String id, String title, String status, Map<String, dynamic> extra) => {
      'id': id,
      'title': title,
      'state': status,
      'projectId': 'shop',
      'startedAt': now - 9 * 60000,
      'implementer': {'accountId': 'codex:default', 'provider': 'codex', 'label': 'Codex', 'model': 'gpt-6.2-sol'},
      'reviewer': {'accountId': 'claude-work', 'provider': 'claude', 'label': 'Work', 'model': 'sonnet'},
      'error': '',
      ...extra,
    };
    pairing = {'name': 'Desktop upstairs', 'pin': 'pc-cert'};
    selected = 'session-1';
    state = {
      'capabilities': [
        'devices.manage',
        'projects.read', 'projects.star', 'projects.look', 'projects.documents', 'console.agents', 'console.manage', 'console.files', 'console.chat.v2',
        'console.models', 'console.settings', 'console.continue', 'console.attachments', 'console.skills', 'console.question', 'code.read', 'tools.status',
        'tasks.actions', 'tasks.plan', 'tasks.stop', 'tasks.continue', 'prompts', 'image.jobs', 'schedules', 'console.waits',
      ],
      'schedules': scheduleSamples(),
      'sessions': [
        console(1, 'claude', 'claude:default', 'active', 'Checkout page', 'shop'),
        {...console(2, 'claude', 'claude-work', 'ready', 'Level editor', 'game'), 'background': ['Build the third level']},
        console(3, 'codex', 'codex:default', 'attention', 'Tests', 'shop'),
        console(4, 'claude', 'claude-side', 'open', 'Notes for the lecture on the third of January', 'notes'),
        console(5, 'shell', null, 'open', 'Shell', 'shop'),
        {...console(6, 'codex', 'codex:default', 'active', 'Rebuild the cart summary', 'shop'), 'purpose': 'worker', 'taskId': 'cart', 'modelName': 'gpt-6.2-sol'},
        {...console(7, 'claude', 'claude-work', 'open', 'Measure the start of the game on an old phone', 'C:\\Users\\me\\Projects\\harbour'), 'purpose': 'worker', 'taskId': 'gone', 'modelName': 'Sonnet 5.6'},
      ],
      'projects': projects,
      'usage': [
        for (final (id, provider, label) in _accounts)
          {
            'id': id,
            'provider': provider,
            'label': label,
            'plan': {'claude:default': 'max', 'claude-work': 'pro', 'claude-side': 'pro', 'codex:default': 'plus'}[id],
            'check': {'status': windows[id] == null ? 'sign-in' : 'current'},
            'windows': windows[id] ?? [],
          },
      ],
      'tasks': [
        task('cart', 'Rebuild the cart summary', 'implementing', {'startedBy': 'key-1'}),
        task('tax', 'Add tax rates for three countries', 'needs-you', {'error': 'Choose the rate to use for shipping.', 'finishedAt': now - 60000}),
        task('plan', 'Prepare the shop for the holidays', 'plan-ready', {
          'plan': {
            'items': [
              {'id': 'a', 'kind': 'build', 'title': 'Add a banner', 'size': 'small', 'criteria': 'The banner shows on every page.', 'worker': {'label': 'Codex', 'model': 'gpt-6.2-sol'}},
              {'id': 'b', 'kind': 'question', 'title': 'Which discount applies?', 'criteria': 'Name the amount.'},
            ],
          },
        }),
        task('currency', 'Let people choose the currency of the shop', 'needs-you', {
          'startedAt': now - 60000,
          'kind': 'plan',
          'reviewer': null,
          'error': 'Add the currency switch to the header: 2 files changed. Checks failed (exit 1). One more task waits.',
          'stopped': {'kind': 'failed', 'task': 'Add the currency switch to the header', 'other': 'Work'},
          'plan': {
            'checks': 'npm test',
            'contracts': 'The three codes are "EUR", "USD" and "HUF", in this order.',
            'items': [
              {'id': 'store', 'kind': 'build', 'title': 'Keep the chosen currency', 'size': 'small', 'state': 'done', 'criteria': 'loadCurrency() returns the saved currency.', 'worker': _local, 'steps': ['Create src/settings/currency.js.', 'Export loadCurrency() and saveCurrency(code).'], 'files': ['src/settings/currency.js']},
              {'id': 'switch', 'kind': 'build', 'title': 'Add the currency switch to the header', 'size': 'small', 'state': 'stopped', 'criteria': 'Choosing a currency saves it.', 'worker': _local, 'steps': ['In src/header/header.js, add a select with the three currencies.', 'On change, call saveCurrency(select.value).'], 'files': ['src/header/header.js', 'src/header/header.css'], 'reviewer': {'label': 'Work', 'model': 'sonnet'}},
              {'id': 'prices', 'kind': 'build', 'title': 'Show every price in the chosen currency', 'size': 'medium', 'state': 'waiting', 'criteria': 'Product pages, the cart and the receipt use it.', 'worker': {'label': 'Codex', 'model': 'gpt-6-luna'}},
            ],
          },
        }),
        task('footer', 'Fix the footer links', 'passed', {'finishedAt': now - 5 * 60000}),
      ],
    };
    for (final session in sessions) {
      final id = session['id'] as String;
      screens[id] = makeScreen(id)
        ..terminal.write(
          'The cart summary now updates when a quantity changes.\r\n\r\nChanged files:\r\n- src/cart.js\r\n- src/cart.css\r\n\r\nAll 42 tests pass. The page also works at 360 px.\r\n',
        );
    }
  }

  static const _local = {'accountId': 'opencode:strata', 'label': 'qwen3-coder:30b (local)', 'model': 'strata/local'};
  static const projects = [
    {'id': 'shop', 'name': 'Corner shop', 'color': '#8bd6b0', 'status': 'active'},
    {'id': 'game', 'name': 'Harbour game', 'color': '#f1c27a', 'status': 'active'},
    {'id': 'notes', 'name': 'Lecture notes with a deliberately long project name', 'color': '#b79bf0', 'status': 'planning'},
  ];
  late final Map<String, dynamic> usage;
  static const previews = [
    {
      'id': 'start',
      'consoleKey': 'key-1',
      'question': 'Which start page fits the corner shop?',
      'choice': true,
      'state': 'open',
      'items': [
        {'title': 'Calm and light', 'image': 'calm', 'ratio': 1.6, 'text': 'Warm paper tones and one clear button.'},
        {'title': 'Large picture', 'image': 'hero', 'ratio': 1.6, 'text': 'The season sets the picture.\n\n- strongest first impression\n- needs a new photo every month'},
        {'title': 'Phone first', 'image': 'phone', 'ratio': 0.462},
      ],
    },
    {
      'id': 'names',
      'consoleKey': 'key-1',
      'question': 'Which name for the spring sale?',
      'choice': true,
      'state': 'chosen',
      'chosen': 1,
      'items': [
        {'title': 'Fresh start', 'text': 'Plain and short.'},
        {'title': 'Garden week', 'text': 'Names what is on sale.'},
      ],
    },
  ];

  bool documentWritten = true;
  Map<String, dynamic>? documentRun;
  List<Map<String, dynamic>> chat = [
    {'id': 'a', 'n': 1, 'rev': 1, 'kind': 'user', 'text': 'Please finish the bakery pages.'},
    {'id': 'b', 'n': 2, 'rev': 2, 'kind': 'assistant', 'text': '# Bakery pages\n\nThe start page gets three parts.\n\n1. Opening times at the top.\n2. Bread of the week with a picture.\n3. A map.'},
  ];
  static const documentParts = [
    {'id': 'overview', 'kind': 'overview', 'title': 'What the shop does', 'line': 'People order bread online and collect it at the bakery.', 'changed': false},
    {'id': 'buy', 'kind': 'flow', 'title': 'From the cart to a paid order', 'line': 'A customer puts bread in the cart and pays at the counter.', 'changed': true},
    {'id': 'server', 'kind': 'part', 'title': 'The server and its database', 'line': 'It keeps products, orders and opening hours.', 'changed': false},
    {'id': 'tax', 'kind': 'part', 'title': 'Tax rates', 'line': 'Each country has its own rate.', 'changed': true},
    {'id': 'note:cart', 'kind': 'note', 'title': 'How the cart keeps its totals', 'line': 'Totals are kept in cents.', 'changed': false},
  ];

  @override
  Future<dynamic> request(String method, [Map<String, dynamic> payload = const {}]) async => switch (method) {
    'console.models' => {
      'settingsSupported': true,
      'models': [
        for (final (id, name) in [('claude-opus-5-6', 'Opus 5.6'), ('claude-sonnet-5-6', 'Sonnet 5.6'), ('claude-haiku-5-5', 'Haiku 5.5')])
          {
            'id': id,
            'name': name,
            'resolvedModel': id,
            'efforts': id.contains('haiku') ? <String>[] : ['low', 'medium', 'high', 'xhigh', 'max'],
            'defaultEffort': id.contains('haiku') ? null : 'medium',
          },
      ],
    },
    'usage' => usage,
    'console.chat' => {
      'available': true,
      'reset': true,
      'epoch': 'one',
      'cursor': 3,
      'items': chat,
    },
    'images.preview' when previewPictures.containsKey(payload['id']) => {'image': previewPictures[payload['id']]},
    'devices.list' => [
      {'id': 'own', 'name': 'My phone', 'connected': true, 'own': true},
      {'id': 'old', 'name': 'Old Galaxy with a very long name that needs two lines', 'connected': false, 'own': false},
      {'id': 'tablet', 'name': 'Tablet', 'connected': true, 'own': false},
    ],
    'projects.list' => projects,
    'projects.detail' => {
      ...projects.firstWhere((p) => p['id'] == payload['id']),
      'consoles': [
        {'id': 'session-1', 'name': 'Checkout page'},
        {'id': 'session-3', 'name': 'Tests'},
      ],
    },
    'projects.document' => {
      'written': documentWritten ? {'updatedAt': DateTime(2026, 12, 24, 10).millisecondsSinceEpoch, 'by': 'Work', 'wish': ''} : null,
      'run': documentRun,
      'upkeep': null,
      'suggested': 'claude-work',
      'writers': [
        {'accountId': 'claude-work', 'label': 'Work', 'model': 'claude-sonnet-5-5', 'local': false},
        {'accountId': 'opencode:strata', 'label': 'qwen3-coder:30b (local)', 'model': 'strata/local', 'local': true},
      ],
      'folders': [{'index': 0, 'label': 'corner-shop'}],
      'parts': documentWritten ? documentParts : [documentParts.last],
    },
    'projects.document.read' => {
      ...documentParts.firstWhere((x) => x['id'] == payload['part']),
      'text': 'A customer puts bread in the **cart** and pays at the counter.\n\n1. The page sends the cart to the server.\n2. The server checks the stock and adds the tax.\n3. The order gets the state `paid`.\n\n| State | Meaning |\n| --- | --- |\n| open | The customer still chooses. |\n| paid | The bakery can pack it. |',
      'files': ['src/cart/totals.js', 'server/orders/create-order.js'],
      'links': [{'id': 'server', 'title': 'The server and its database'}, {'id': 'tax', 'title': 'Tax rates'}],
    },
    'console.agents' => {
      'defaultProvider': 'claude',
      'defaultFolder': r'C:\Projects\corner-shop',
      'projects': [
        for (final p in projects) {...p, 'folders': [{'label': '', 'path': r'C:\Projects\corner-shop'}], 'starred': p['id'] == 'game', 'openedAt': DateTime.now().millisecondsSinceEpoch - 86400000, if (p['id'] != 'shop') 'banner': _banner(p['id'] == 'game' ? 'sapphire' : 'ember')},
      ],
      'agents': [
        {
          'id': 'claude',
          'name': 'Claude Code',
          'installed': true,
          'accounts': [
            for (final (id, kind, label) in _accounts)
              if (kind == 'claude') {'id': id, 'label': label},
          ],
        },
        {'id': 'codex', 'name': 'Codex', 'installed': true},
        {'id': 'antigravity', 'name': 'Antigravity', 'installed': true},
        {'id': 'kiro', 'name': 'Kiro', 'installed': true, 'accounts': [{'id': 'kiro:default', 'label': 'Kiro'}]},
        {'id': 'cursor', 'name': 'Cursor', 'installed': false},
      ],
      'local': _model,
      'terminal': 'PowerShell',
    },
    'console.local' => _model,
    'console.continue' => Completer<Object>().future,
    'settings.summary' => {
      'apis': [{'id': 'zai', 'name': 'Z.AI / GLM', 'protocol': 'chat'}],
      'keys': [{'name': 'Saved keys: 3'}],
      'tools': [
        {'name': 'Blender', 'status': 'Connected', 'action': 'On your PC: Open Settings \u2192 Tools & skills and review Blender.'},
        {'name': 'Unity', 'status': 'Needs setup', 'action': 'On your PC: Open Settings \u2192 Tools & skills and set up Unity.'},
      ],
      'setupRequests': [
        {'agent': 'Checkout page', 'name': 'Stripe test key', 'kind': 'Key', 'action': 'Add it in Paddock on your PC.'},
      ],
      'instructions': 'Keep replies short. Run the tests before you finish.',
    },
    _ => super.request(method, payload),
  };
}

const _model = {'id': 'opencode:strata', 'name': 'Qwen3 Coder', 'readiness': 'ready', 'busy': false, 'problem': null};

/// A PC that was just paired: nothing is open yet.
class EmptyDock extends FakeDock {
  EmptyDock() {
    pairing = {'name': 'Desktop'};
    selected = '';
    screens.clear();
    state = {
      'capabilities': ['projects.read', 'projects.documents', 'console.agents', 'tasks.actions', 'tools.status', 'schedules'],
      'sessions': [],
      'projects': [],
      'tasks': [],
      'usage': [],
    };
  }
  @override
  Future<dynamic> request(String method, [Map<String, dynamic> payload = const {}]) async => switch (method) {
    'usage' => {'accounts': [], 'limits': []},
    'projects.list' => [],
    _ => super.request(method, payload),
  };
}

void main() {
  setUpAll(() async {
    if (!capture) return;
    for (final font in [('Roboto', 'roboto-regular.ttf'), ('monospace', 'roboto-regular.ttf'), ('MaterialIcons', 'materialicons-regular.otf')]) {
      final bytes = File('../.build/mobile-tools/flutter/bin/cache/artifacts/material_fonts/${font.$2}');
      final data = (bytes.existsSync() ? bytes : File('../../../.build/mobile-tools/flutter/bin/cache/artifacts/material_fonts/${font.$2}')).readAsBytesSync();
      await (FontLoader(font.$1)..addFont(Future.value(ByteData.sublistView(data)))).load();
    }
  });

  for (final (profile, size, scale) in [
    ('phone', const Size(360, 740), 1.0),
    ('large-text', const Size(360, 740), 1.4),
    ('side', const Size(780, 360), 1.0),
  ]) {
    testWidgets('every screen fits: $profile', (tester) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      final boundary = GlobalKey();
      final overflows = <String>[];
      var screen = '';
      final report = FlutterError.onError;
      FlutterError.onError = (details) => overflows.add('$screen: ${details.exceptionAsString().split('\n').first}');
      addTearDown(() => FlutterError.onError = report);
      Future<void> shot(String name, {bool settle = true}) async {
        screen = name;
        if (settle) await tester.pumpAndSettle();
        if (!capture) return;
        await tester.runAsync(() async {
          final image = await (boundary.currentContext!.findRenderObject()! as RenderRepaintBoundary).toImage(pixelRatio: 2);
          final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
          File('../artifacts/phone/$profile-$name.png')
            ..parent.createSync(recursive: true)
            ..writeAsBytesSync(bytes!.buffer.asUint8List());
          image.dispose();
        });
      }

      Future<void> open(FakeDock client) async {
        await tester.pumpWidget(const SizedBox());
        await tester.pumpWidget(RepaintBoundary(key: boundary, child: DockApp(client: client)));
        await tester.pumpAndSettle();
      }

      Future<void> page(IconData icon) async {
        await tester.tap(find.descendant(of: find.byType(NavigationBar), matching: find.byIcon(icon)));
        await tester.pumpAndSettle();
      }

      Future<void> dismiss() async {
        await tester.tapAt(const Offset(4, 4));
        await tester.pumpAndSettle();
      }

      final busy = BusyDock();
      addTearDown(busy.dispose);
      await open(busy);
      await shot('console');
      await tester.tap(find.byTooltip('Switch console'));
      await shot('switcher');
      await tester.tap(find.text('All consoles').last);
      await shot('all-consoles');
      await tester.tap(find.byKey(const ValueKey('Show all')));
      await shot('all-consoles-every');
      await tester.tap(find.byKey(const ValueKey('Show needsYou')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('console-card-session-3')));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Switch console'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Checkout page').last);
      await tester.pumpAndSettle();
      final model = find.byKey(const ValueKey('composer-model'));
      if (model.evaluate().isNotEmpty) {
        await tester.tap(model);
      } else {
        await tester.tap(find.byTooltip('More actions').last);
        await tester.pumpAndSettle();
        await tester.ensureVisible(find.text('Model and effort'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Model and effort'));
      }
      await shot('model');
      final sonnet = find.byWidgetPredicate((widget) => widget is Text && widget.semanticsLabel == 'Sonnet 5.6');
      await tester.ensureVisible(sonnet);
      await tester.tap(sonnet);
      await shot('model-chosen');
      await tester.tap(find.byTooltip('Close chooser'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('More options'));
      await shot('more');
      final goOn = find.widgetWithText(PopupMenuItem<String>, 'Continue in another agent');
      await tester.ensureVisible(goOn);
      await tester.pumpAndSettle();
      await tester.tap(goOn);
      await shot('continue');
      await tester.ensureVisible(find.text('Codex'));
      await tester.tap(find.text('Codex'));
      // The spinner never settles.
      await tester.pump(const Duration(milliseconds: 300));
      await shot('continue-opening', settle: false);
      await tester.tapAt(const Offset(4, 4));
      await tester.pump(const Duration(seconds: 1));
      final before = busy.state['sessions'];
      busy.state['sessions'] = [
        {...busy.sessions.first, 'switching': true, 'switchTitle': 'Switching to Side projects', 'switchStep': 'Opening the conversation'},
        ...busy.sessions.skip(1),
      ];
      busy.notifyListeners();
      // The spinner never settles.
      await tester.pump(const Duration(milliseconds: 300));
      await shot('switching', settle: false);
      // A chat whose limit is used up: it can wait, it waits, and something is in its way.
      final usage = busy.state['usage'] as List;
      Future<void> limit(String name, num used, [Map<String, dynamic>? goesOn]) async {
        busy.state['usage'] = [
          for (final Map account in usage)
            if (account['id'] == 'claude:default') {...account, 'windows': [_window('5-hour', 300, used, 2 * _hour)]} else account,
        ];
        busy.state['sessions'] = [
          {...(before as List).first as Map<String, dynamic>, 'state': 'error', 'keepGoing': true, 'goesOn': goesOn},
          ...before.skip(1),
        ];
        busy.notifyListeners();
        await shot(name);
      }

      await limit('limit-used-up', 100);
      await limit('limit-waits', 100, {'at': DateTime.now().millisecondsSinceEpoch + 2 * _hour, 'reason': ''});
      await tester.tap(find.byTooltip('More options'));
      await shot('limit-waits-menu');
      await dismiss();
      await limit('limit-waits-text', 3, {'at': null, 'reason': 'Your unsent text stands in the chat. The message goes out once that is gone.'});
      busy.state['usage'] = usage;
      busy.state['sessions'] = before;
      busy.notifyListeners();
      await tester.pumpAndSettle();
      busy.state['chatPreviews'] = BusyDock.previews;
      busy.notifyListeners();
      // Pictures are decoded outside the test's own clock.
      Future<void> pictures() async {
        await tester.pumpAndSettle();
        await tester.runAsync(() async {
          for (final element in find.byType(Image).evaluate().toList()) {
            await precacheImage((element.widget as Image).image, element);
          }
        });
        await tester.pumpAndSettle();
      }

      await pictures();
      await shot('preview-card');
      await tester.tap(find.byKey(const ValueKey('chat-preview')));
      await pictures();
      await shot('preview');
      await tester.scrollUntilVisible(find.text('Choose C'), 300, scrollable: find.byType(Scrollable).first);
      await pictures();
      await shot('preview-end');
      await tester.tap(find.bySemanticsLabel('Enlarge C, Phone first'));
      await pictures();
      await shot('preview-picture');
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('Choose C'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Choose C'));
      await shot('preview-choose');
      await dismiss();
      await tester.tap(find.byTooltip('Earlier preview'));
      await shot('preview-ideas');
      await tester.tap(find.byTooltip('Back'));
      busy.state['chatPreviews'] = [];
      // Real questions of the CLIs in consoles of 47 by 9 to 11 characters, which hide what they are about.
      final settled = busy.sessions.toList();
      Future<void> question(String name, String console, String file, {String? about}) async {
        busy.selected = console;
        busy.asked = about == null ? null : {'id': name, 'text': about};
        busy.state['sessions'] = [
          for (final x in settled) x['id'] == console ? {...x, 'state': 'attention', 'chat': true, if (about != null) 'request': name} : x,
        ];
        busy.screens[console]!.terminal
          ..resize(47, int.parse(RegExp(r'47x(\d+)').firstMatch(file)![1]!))
          ..write('\x1b[2J\x1b[3J\x1b[H${File('test/fixtures/$file.ansi').readAsStringSync().replaceAll('\r', '').replaceAll('\n', '\r\n')}');
        busy.notifyListeners();
        await shot(name);
      }

      await question(
        'question-command',
        'session-1',
        'claude-2.1.358/command-47x9--shown',
        about: [
          for (final shop in ['main-street', 'station', 'market-square', 'harbour'])
            'npm run publish -- --shop $shop --tag next --access public --report ./reports/$shop.json',
          'rm -rf build/finished',
        ].join(' && '),
      );
      await tester.ensureVisible(find.text('Show all'));
      await tester.tap(find.text('Show all'));
      await shot('question-command-all');
      await question(
        'question-steps',
        'session-1',
        'claude-2.1.358/steps-47x11--shown',
        about: 'mkdir -p out/pages\nnode -p "1 + 1"\ncp app.js out/pages/app.js\nnode --check out/pages/app.js\nls out/pages',
      );
      await question(
        'question-plan',
        'session-1',
        'claude-2.1.358/plan-47x9--shown',
        about: '# Bakery pages\n\nThe start page gets three parts.\n\n1. Opening times at the top.\n2. Bread of the week with a picture.\n3. A map.\n\n## Checks\n\n- Open the page on a phone.\n- Print the price list.',
      );
      // The keyboard is open while an answer is typed.
      tester.view.viewInsets = FakeViewPadding(bottom: size.height * .42);
      await shot('question-typing');
      tester.view.viewInsets = FakeViewPadding.zero;
      await question('question-codex', 'session-3', 'codex-0.179/request-47x9--shown');
      await question('question-codex-all', 'session-3', 'codex-0.179/request-47x9--view');
      // The chat of a console at work, with a message that it has not read, and one after a command of the program.
      Future<void> chat(String name, String state, List<Map<String, dynamic>> more, String sent, {List<String> background = const []}) async {
        busy.selected = 'session-1';
        busy.screens['session-1']!.terminal.write('\x1b[2J\x1b[3J\x1b[H');
        busy.chat = [busy.chat.first, for (final (index, item) in more.indexed) {'id': '$name-$index', 'n': index + 2, ...item}];
        busy.state['sessions'] = [
          for (final x in settled) x['id'] == 'session-1' ? {...x, 'state': state, 'chat': true, 'background': background} : x,
        ];
        busy.notifyListeners();
        await tester.pump(const Duration(seconds: 1));
        busy.drafts.recordSent(ConsoleDrafts.key(busy.activePC, 'key-1'), sent);
        await tester.pump(const Duration(seconds: 4));
        await tester.pump(const Duration(seconds: 1));
        await shot(name, settle: false);
      }

      Map<String, dynamic> step(String tool, String summary, [String status = 'done']) => {'kind': 'tool', 'name': tool, 'summary': summary, 'detail': summary, 'output': '', 'status': status};
      await chat('chat-working', 'active', [
        for (final file in ['src/start.js', 'src/prices.js', 'src/map.js']) step('Read', file),
        step('Edit', 'src/start.js'),
        step('Bash', 'Run the tests', 'error'),
        {'kind': 'assistant', 'text': 'One test still expects the old opening times. I change it.'},
        step('Edit', 'tests/start.test.js'),
        step('Bash', 'Run the tests again', 'running'),
      ], 'Please show the prices of the week, too.');
      await chat('chat-command', 'open', [
        {'kind': 'user', 'text': '!npm test'},
        step('Output', '42 tests'),
        {'kind': 'assistant', 'text': 'All 42 tests pass.'},
      ], '/status');
      await chat('chat-still-running', 'ready', [
        step('Bash', 'Read the food pages'),
        {'kind': 'assistant', 'text': 'I am reading the pages of all shops. I tell you when the prices are in.'},
      ], 'Please finish the bakery pages.', background: ['Read the food pages', 'Publish the new prices on the website of the shop and wait until every page answers']);
      await tester.tap(find.text('Switch to Work'));
      await shot('switch-still-running');
      await tester.tap(find.text('Keep running'));
      await tester.pumpAndSettle();
      busy.selected = 'session-1';
      busy.state['sessions'] = settled;
      busy.notifyListeners();
      for (final id in ['session-1', 'session-3']) {
        busy.screens[id]!.terminal.write('\x1b[2J\x1b[3J\x1b[HAll 42 tests pass.\r\n');
      }
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Switch console'));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('New console').last);
      await tester.tap(find.text('New console').last);
      await tester.pumpAndSettle();
      await tester.runAsync(() async {
        for (final element in find.byType(Image).evaluate().toList()) {
          await precacheImage((element.widget as Image).image, element);
        }
      });
      await shot('new-console');
      await tester.scrollUntilVisible(find.text('Antigravity'), 300, scrollable: find.byType(Scrollable).last);
      await shot('new-console-end');
      await tester.scrollUntilVisible(find.text('Work'), -300, scrollable: find.byType(Scrollable).last);
      await tester.ensureVisible(find.text('Work'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Work'));
      await tester.pumpAndSettle();
      await tester.runAsync(() async {
        for (final element in find.byType(Image).evaluate().toList()) {
          await precacheImage((element.widget as Image).image, element);
        }
      });
      await shot('new-console-project');
      await tester.longPress(find.text('Harbour game'));
      await shot('project-look');
      await dismiss();
      await tester.tap(find.byTooltip('Options'));
      await shot('new-console-options');
      await dismiss();
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      await page(Icons.folder_outlined);
      await shot('projects');
      await tester.tap(find.text('Schedules'));
      await shot('schedules');
      await tester.scrollUntilVisible(find.text('3 earlier runs'), 200, scrollable: find.byType(Scrollable).first);
      await tester.pumpAndSettle();
      await tester.tap(find.text('3 earlier runs'));
      await shot('schedules-runs');
      for (final (name, id) in [('tests', 's-tests'), ('notes', 's-notes'), ('local', 's-local')]) {
        await tester.scrollUntilVisible(find.byKey(ValueKey('turn-$id')), 200, scrollable: find.byType(Scrollable).first);
        await tester.ensureVisible(find.byKey(ValueKey('turn-$id')));
        await shot('schedules-$name');
      }
      await tester.drag(find.byType(ListView), const Offset(0, -5000));
      await shot('schedules-end');
      await tester.tap(find.byTooltip('New schedule'));
      await shot('schedule-new');
      await tester.ensureVisible(find.text('Again'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Again'));
      await shot('schedule-again');
      await tester.tap(find.text('Every 2 hours'));
      await shot('schedule-hours');
      await tester.scrollUntilVisible(find.text('Agent'), 200, scrollable: find.byType(Scrollable).first);
      await tester.ensureVisible(find.text('Agent'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Agent'));
      await shot('schedule-agent');
      await dismiss();
      await tester.drag(find.byType(ListView), const Offset(0, -5000));
      await shot('schedule-new-end');
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Corner shop'));
      await shot('project');
      await tester.tap(find.text('Documentation'));
      await shot('documentation');
      await tester.scrollUntilVisible(find.text('Write it again'), 200, scrollable: find.byType(Scrollable).first);
      await tester.ensureVisible(find.text('Write it again'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Write it again'));
      await tester.pumpAndSettle();
      await tester.drag(find.byType(ListView), const Offset(0, -900));
      await shot('documentation-again');
      await tester.drag(find.byType(ListView), const Offset(0, 5000));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Share a copy'));
      await shot('documentation-share');
      await dismiss();
      await tester.scrollUntilVisible(find.text('From the cart to a paid order'), 200, scrollable: find.byType(Scrollable).first);
      await tester.ensureVisible(find.text('From the cart to a paid order'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('From the cart to a paid order'));
      await shot('documentation-part');
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      busy.documentWritten = false;
      await tester.tap(find.text('Documentation'));
      await shot('documentation-new');
      busy.documentRun = {'state': 'writing', 'update': false, 'startedAt': DateTime(2026, 12, 26, 9, 5).millisecondsSinceEpoch, 'by': 'Work', 'model': 'claude-sonnet-5-5', 'error': ''};
      await tester.drag(find.byType(ListView), const Offset(0, 400));
      for (var i = 0; i < 10; i++) {
        await tester.pump(const Duration(milliseconds: 200));
      }
      await shot('documentation-writing', settle: false);
      busy.documentRun = null;
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Tasks: 3 need you'));
      await shot('tasks');
      await tester.scrollUntilVisible(find.text('Plan: 1 of 3 tasks done'), 200, scrollable: find.byType(Scrollable).first);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Plan: 1 of 3 tasks done'));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('Add the currency switch to the header'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Add the currency switch to the header'));
      await shot('plan');
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      await page(Icons.bar_chart_rounded);
      await shot('usage');
      await page(Icons.settings_outlined);
      await pictures();
      await shot('settings');
      for (final theme in ['fiery', 'icy', 'redline', 'void']) {
        await busy.setConsoleAppearance(busy.appearance.copyWith(themeId: theme));
        expect(busy.appearance.theme.id, theme);
        await tester.pumpAndSettle();
        await shot('settings-$theme');
      }
      await busy.setConsoleAppearance(const ConsoleAppearance());
      await tester.pumpAndSettle();
      await tester.tap(find.text('Connected'));
      await shot('settings-devices');
      await tester.scrollUntilVisible(find.text('Tablet'), 120, scrollable: find.byType(Scrollable).first);
      await tester.pumpAndSettle();
      await shot('settings-devices-phones');
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      for (final row in ['Appearance', 'Notifications', 'Mobile data', 'App update', 'Tools', 'Models', 'Saved keys', 'Instructions']) {
        await tester.scrollUntilVisible(find.text(row), 120, scrollable: find.byType(Scrollable).first);
        await tester.ensureVisible(find.text(row));
        await tester.pumpAndSettle();
        await tester.tap(find.text(row));
        await shot('settings-${row.toLowerCase().replaceAll(' ', '-')}');
        await tester.tap(find.byTooltip('Back'));
        await tester.pumpAndSettle();
      }
      await tester.drag(find.byType(ListView), const Offset(0, -2000));
      await shot('settings-end');
      busy.connected = false;
      busy.status = 'PC is offline. Trying again.';
      busy.notifyListeners();
      await page(Icons.terminal);
      await shot('offline');

      final empty = EmptyDock();
      addTearDown(empty.dispose);
      await open(empty);
      await shot('empty-console');
      await tester.tap(find.byTooltip('Tasks'));
      await shot('empty-tasks');
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      await page(Icons.folder_outlined);
      await shot('empty-projects');
      await tester.tap(find.text('Schedules'));
      await shot('empty-schedules');
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      await page(Icons.bar_chart_rounded);
      await shot('empty-usage');

      final unpaired = FakeDock(paired: false);
      addTearDown(unpaired.dispose);
      await open(unpaired);
      await shot('pair');
      FlutterError.onError = report;
      expect(overflows, isEmpty);
    });
  }
}
