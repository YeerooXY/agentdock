import '../../account_usage.dart';
import '../../dock_client.dart';
import '../schedules/schedule.dart' show nearTime;

/// When a chat goes on by itself after its limit, or what it still waits for,
/// in the words of the PC (src/console/account-menu.js). Empty when nothing waits.
String goesOnText(Map<String, dynamic> session, DateTime now) {
  final wait = session['goesOn'];
  if (wait is! Map) return '';
  final at = usageDate(wait['at']), reason = '${wait['reason'] ?? ''}';
  return [
    if (reason.isNotEmpty) reason,
    if (at != null)
      'This chat goes on by itself ${nearTime(at, now)}.'
    else if (reason.isEmpty)
      'This chat goes on now.',
  ].join(' ');
}

/// What a press does about it. Null when there is nothing to wait for.
({String label, String method})? limitWait(
  DockClient c,
  Map<String, dynamic> session,
  Allowance allowance,
) {
  if (!c.supports('console.waits')) return null;
  if (session['goesOn'] is Map) {
    return (label: 'Stop waiting', method: 'waits.stop');
  }
  // An empty chat has nothing to go on with.
  return allowance.left == 0 &&
          session['keepGoing'] == true &&
          session['said'] == true
      ? (label: 'Go on when it is back', method: 'waits.start')
      : null;
}
