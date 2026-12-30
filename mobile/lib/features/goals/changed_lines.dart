import 'package:flutter/material.dart';

import '../../dock_style.dart';
import 'goal_parts.dart';

/// One line of a comparison as Git writes it.
class ChangedLine {
  ChangedLine(this.sign, this.text, this.number, [this.words]);

  /// '+', '-', a space, or '@' for the place where a part begins.
  final String sign, text;
  final int number;

  /// The part of an altered line that differs.
  TextRange? words;
}

final _place = RegExp(r'^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)');

/// Reads the lines, counts them, and finds the words that differ where as many
/// lines came as went.
List<ChangedLine> readChangedLines(List<Object?> lines) {
  final all = <ChangedLine>[];
  var before = 0, after = 0;
  for (final line in lines) {
    final text = '$line';
    if (_place.firstMatch(text) case final place?) {
      before = int.parse(place[1]!);
      after = int.parse(place[2]!);
      all.add(ChangedLine('@', place[3]!, after));
    } else if (text.isNotEmpty) {
      final sign = text[0];
      all.add(ChangedLine(sign, text.substring(1), sign == '-' ? before : after));
      if (sign != '+') before++;
      if (sign != '-') after++;
    }
  }
  for (var at = 0; at < all.length; at++) {
    int run(int from, String sign) => all.skip(from).takeWhile((line) => line.sign == sign).length;
    final gone = run(at, '-'), came = run(at + gone, '+');
    if (gone > 0 && gone == came) {
      for (var i = at; i < at + gone; i++) {
        _pair(all[i], all[i + gone]);
      }
    }
    if (gone > 0) at += gone + came - 1;
  }
  return all;
}

final _letter = RegExp(r'\w');
bool _cuts(String text, int at) => at > 0 && at < text.length && _letter.hasMatch(text[at - 1]) && _letter.hasMatch(text[at]);

/// What is the same at both ends of two lines stays plain, when that is most of
/// them. A word is marked as a whole.
void _pair(ChangedLine old, ChangedLine now) {
  final a = old.text, b = now.text, most = a.length < b.length ? a.length : b.length;
  var from = 0, to = 0;
  while (from < most && a[from] == b[from]) {
    from++;
  }
  while (to < most - from && a[a.length - 1 - to] == b[b.length - 1 - to]) {
    to++;
  }
  while (_cuts(a, from) || _cuts(b, from)) {
    from--;
  }
  while (_cuts(a, a.length - to) || _cuts(b, b.length - to)) {
    to--;
  }
  if (a.substring(0, from).trim().length + to < (a.length > b.length ? a : b).trim().length / 2) return;
  old.words = TextRange(start: from, end: a.length - to);
  now.words = TextRange(start: from, end: b.length - to);
}

/// A line with its number, its sign and its own colour. Long ones wrap.
class ChangedLineRow extends StatelessWidget {
  const ChangedLineRow(this.line, {super.key, required this.gutter});
  final ChangedLine line;

  /// Enough room for the highest number.
  final double gutter;

  static const style = TextStyle(fontFamily: 'monospace', fontSize: 13, height: 1.45, color: consoleText);

  @override
  Widget build(BuildContext context) {
    if (line.sign == '@') {
      return Container(
        color: const Color(0xff1a2136),
        padding: EdgeInsets.fromLTRB(gutter + 28, 5, 10, 5),
        constraints: const BoxConstraints(minHeight: 28),
        child: Text(line.text, maxLines: 1, overflow: TextOverflow.ellipsis, style: style.copyWith(color: muted)),
      );
    }
    final (ground, strong, color) = switch (line.sign) {
      '+' => (const Color(0xff12301f), const Color(0xff25683f), goalGreen),
      '-' => (const Color(0xff381723), const Color(0xff7b2c42), goalRed),
      _ => (null, null, muted),
    };
    final words = line.words;
    return Container(
      color: ground,
      padding: const EdgeInsets.only(right: 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(width: gutter, child: Text('${line.number}', textAlign: TextAlign.right, style: style.copyWith(color: const Color(0xff8a93ad)))),
          SizedBox(
            width: 28,
            child: Text(
              switch (line.sign) { '-' => '\u2212', ' ' => '', final sign => sign },
              textAlign: TextAlign.center,
              semanticsLabel: switch (line.sign) { '+' => 'New', '-' => 'Gone', _ => null },
              style: style.copyWith(color: color, fontWeight: FontWeight.w700),
            ),
          ),
          Expanded(
            child: words == null || words.isCollapsed
                ? Text(line.text, style: style)
                : Text.rich(
                    TextSpan(
                      style: style,
                      children: [
                        TextSpan(text: words.textBefore(line.text)),
                        TextSpan(text: words.textInside(line.text), style: TextStyle(backgroundColor: strong)),
                        TextSpan(text: words.textAfter(line.text)),
                      ],
                    ),
                  ),
          ),
        ],
      ),
    );
  }
}
