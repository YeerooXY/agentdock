import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:agent_dock_mobile/main.dart';

import 'console_chat_test.dart' show fonts;
import 'widget_test.dart' show FakeDock, enterChat;

/// flutter test test/skills_sheet_test.dart --dart-define=CAPTURE_SKILLS=true
const capture = bool.fromEnvironment('CAPTURE_SKILLS');

class _SkillsDock extends FakeDock {
  @override
  Future<dynamic> request(
    String method, [
    Map<String, dynamic> payload = const {},
  ]) async {
    if (method != 'console.skills') return super.request(method, payload);
    calls.add(method);
    payloads.add(Map.of(payload));
    return {
      'skills': [
        {
          'name': 'web-ux-ui',
          'description': 'Design, build and review user-facing interfaces.',
          'insert': 'Use the web-ux-ui skill. ',
        },
        {
          'name': 'ponytail',
          'description': 'Reuse existing code.',
          'insert': 'Use the ponytail skill. ',
        },
      ],
      'tools': [
        {
          'id': 'meshy',
          'name': 'Meshy AI',
          'description': 'Generate 3D assets.',
          'insert': 'Use the meshy tool to ',
        },
      ],
    };
  }
}

void main() {
  testWidgets('Skills and tools inserts the chosen skill before the draft', (
    tester,
  ) async {
    final c = _SkillsDock();
    addTearDown(c.dispose);
    final session = (c.state['sessions'] as List).first as Map;
    session['purpose'] = 'agent';
    session['launchId'] = 'launch-1';
    c.state['capabilities'] = ['console.skills'];
    tester.view.physicalSize = const Size(393, 852);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    if (capture) await fonts(tester);
    final boundary = GlobalKey();
    Future<void> shot(String step) async {
      if (!capture) return;
      await tester.runAsync(() async {
        final image = await (boundary.currentContext!.findRenderObject()! as RenderRepaintBoundary).toImage();
        final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
        File('../verification/skills/phone-$step.png')
          ..parent.createSync(recursive: true)
          ..writeAsBytesSync(bytes!.buffer.asUint8List());
        image.dispose();
      });
    }

    await tester.pumpWidget(RepaintBoundary(key: boundary, child: DockApp(client: c)));
    await enterChat(tester);
    await tester.enterText(find.byType(TextField).last, 'tidy the header');
    await tester.tap(find.byTooltip('More actions').last);
    await tester.pumpAndSettle();
    await shot('menu');
    await tester.tap(find.byKey(const ValueKey('composer-skills')));
    await tester.pumpAndSettle();
    await shot('sheet');
    expect(c.payloads[c.calls.indexOf('console.skills')], {
      'id': 'one',
      'launchId': 'launch-1',
    });
    expect(find.text('Meshy AI'), findsOneWidget);
    await tester.enterText(find.widgetWithText(TextField, 'Search skills and tools'), 'review');
    await tester.pumpAndSettle();
    expect(find.text('ponytail'), findsNothing);
    expect(find.text('Meshy AI'), findsNothing);
    await tester.tap(find.text('web-ux-ui'));
    await tester.pumpAndSettle();
    final field = tester.widget<TextField>(find.byType(TextField).last);
    expect(field.controller!.text, 'Use the web-ux-ui skill. tidy the header');
    await shot('inserted');
  });

  testWidgets('Skills and tools is hidden when the PC cannot list them', (
    tester,
  ) async {
    final c = _SkillsDock();
    addTearDown(c.dispose);
    ((c.state['sessions'] as List).first as Map)['purpose'] = 'agent';
    await tester.pumpWidget(DockApp(client: c));
    await enterChat(tester);
    await tester.tap(find.byTooltip('More actions').last);
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('composer-skills')), findsNothing);
  });
}
