import 'package:agent_dock_mobile/app/app_theme.dart';
import 'package:agent_dock_mobile/console_theme.dart';
import 'package:agent_dock_mobile/core/widgets/dock_mark.dart';
import 'package:agent_dock_mobile/dock_style.dart';
import 'package:agent_dock_mobile/features/console/chat_answering.dart';
import 'package:agent_dock_mobile/settings_hero.dart';
import 'package:agent_dock_mobile/settings_rows.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// Nothing above these changes, so only they can notice the new theme.
class _Fixed extends StatelessWidget {
  const _Fixed();

  @override
  Widget build(BuildContext context) => const Column(
    children: [
      SettingsIcon(Icons.star),
      DockMark(),
      SettingsPicture('assets/settings-pc.webp', width: 100, height: 84),
      AnsweringDots(size: 8),
    ],
  );
}

void main() {
  tearDown(() => DockAccent.theme = ConsoleTheme.all.first);

  testWidgets('fixed icons and pictures take the colors of a new theme', (
    tester,
  ) async {
    tester.platformDispatcher.accessibilityFeaturesTestValue =
        const FakeAccessibilityFeatures(disableAnimations: true);
    addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
    Future<void> show(String theme) async {
      DockAccent.theme = ConsoleTheme.all.firstWhere((t) => t.id == theme);
      await tester.pumpWidget(
        MaterialApp(theme: buildDockTheme(), home: const _Fixed()),
      );
      await tester.pumpAndSettle();
    }

    Color icon() =>
        (tester
                    .widget<Container>(
                      find.descendant(
                        of: find.byType(SettingsIcon),
                        matching: find.byType(Container),
                      ),
                    )
                    .decoration!
                as BoxDecoration)
            .color!;
    List<Widget> others() => [
      for (final (type, colored) in [
        (DockMark, CustomPaint),
        (SettingsPicture, ShaderMask),
      ])
        tester.widget(
          find.descendant(
            of: find.byType(type),
            matching: find.byType(colored),
          ),
        ),
      tester
          .widgetList(
            find.descendant(
              of: find.byType(AnsweringDots),
              matching: find.byType(Container),
            ),
          )
          .first,
    ];

    await show('classic');
    final before = others();
    expect(icon(), ConsoleTheme.all.first.primary);

    await show('christmas');
    expect(icon(), blue);
    expect(blue, isNot(ConsoleTheme.all.first.primary));
    for (final (index, widget) in others().indexed) {
      expect(widget, isNot(same(before[index])));
    }
  });
}
