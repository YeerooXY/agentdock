import 'package:agent_dock_mobile/action_row.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

Future<List<Rect>> rects(WidgetTester tester, double width, List<String> labels, {double scale = 1, bool oneLine = false}) async {
  await tester.pumpWidget(MaterialApp(
    home: MediaQuery(
      data: MediaQueryData(textScaler: TextScaler.linear(scale)),
      child: Center(child: SizedBox(
        width: width,
        child: ActionRow(oneLine: oneLine, children: [for (final label in labels) TextButton(onPressed: () {}, child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis))]),
      )),
    ),
  ));
  expect(tester.takeException(), isNull);
  return [for (final label in labels) tester.getRect(find.widgetWithText(TextButton, label))];
}

void main() {
  testWidgets('buttons share one line with the same width', (tester) async {
    final [seen, close] = await rects(tester, 320, ['Seen', 'Close']);
    expect(seen.top, close.top);
    expect(seen.width, close.width);
    expect(close.right - seen.left, 320);
    expect(seen.height, greaterThanOrEqualTo(48));
  });

  testWidgets('the first of three gets its own line when they do not fit', (tester) async {
    final [give, again, leave] = await rects(tester, 320, ['Give it to Work', 'Again', 'Leave']);
    expect(give.width, 320);
    expect(again.top, greaterThan(give.bottom));
    expect(again.top, leave.top);
    expect(again.width, leave.width);
  });

  testWidgets('long texts stand below each other', (tester) async {
    final all = await rects(tester, 280, ['Switch to Side projects', 'Use another agent'], scale: 2);
    expect(all.map((rect) => rect.width), everyElement(280));
    expect(all.last.top, greaterThan(all.first.bottom));
  });

  testWidgets('one line stays one line where the height is short', (tester) async {
    final [change, other] = await rects(tester, 300, ['Switch to an account with a long name', 'Use another agent'], oneLine: true);
    expect(change.top, other.top);
    expect([change.width, other.width], [146, 146]);
    expect(change.height, 48);
  });

  testWidgets('one button fills the line, and none takes no room', (tester) async {
    expect((await rects(tester, 300, ['Stop'])).single.width, 300);
    await rects(tester, 300, []);
    expect(tester.getSize(find.byType(ActionRow)).height, 0);
  });
}
