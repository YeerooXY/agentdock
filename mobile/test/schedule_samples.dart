/// Schedules as the PC sends them: one that an agent suggests, and others with
/// runs in every state.
const _minute = 60000, _hour = 60 * _minute, _day = 24 * _hour;

Map<String, dynamic> run(String id, int ago, String state, {Map<String, dynamic> more = const {}}) => {
  'id': id, 'at': DateTime.now().millisecondsSinceEpoch - ago, 'state': state, 'reason': '', 'consoleId': null, 'chat': false, 'stops': false, ...more,
};

Map<String, dynamic> schedule(
  String id, {
  required String name,
  String text = 'Look at what changed.',
  Map<String, dynamic> when = const {'kind': 'days', 'days': [1, 2, 3, 4, 5], 'time': '09:00'},
  String says = 'Weekdays at 09:00',
  Map<String, dynamic> launch = const {},
  bool on = true,
  int? next = _day,
  List<Map<String, dynamic>> runs = const [],
  Map<String, dynamic> more = const {},
}) => {
  'id': id, 'name': name, 'text': text, 'when': when, 'says': says, 'chat': 'new', 'late': true, 'on': on,
  'nextAt': on && next != null ? DateTime.now().millisecondsSinceEpoch + next : null, 'runs': runs,
  'launch': {'provider': 'claude', 'accountId': 'claude-work', 'model': '', 'effort': null, 'permissions': 'default', 'projectId': 'shop', 'folder': '', ...launch},
  ...more,
};

List<Map<String, dynamic>> scheduleSamples() => [
  schedule(
    's-links',
    name: 'Check the shop for broken links',
    text: 'Open every page of the shop and follow each link.\n\nList the broken ones with the page they are on and what they should lead to. Do not change any files.',
    when: const {'kind': 'days', 'days': [1], 'time': '08:00'},
    says: 'Mondays at 08:00',
    launch: const {'provider': 'codex', 'accountId': 'codex:default'},
    on: false,
    more: const {'proposed': true, 'by': 'Checkout page'},
  ),
  schedule(
    's-morning',
    name: 'Morning overview',
    text: 'Look at what changed since yesterday and at what is still open. Tell me in five lines what matters today.',
    launch: const {'model': 'claude-opus-5-6', 'permissions': 'unrestricted'},
    more: const {'chat': 'same'},
    runs: [
      run('r-m1', 5 * _hour, 'done', more: const {'chat': true, 'summary': 'Two changes since yesterday: the delivery date on the checkout page and the tax rates. The shipping rate for Norway is still open. All 42 tests pass.'}),
      run('r-m2', 29 * _hour, 'skipped', more: const {'reason': 'The run before it still waited for your answer.', 'times': 3}),
      run('r-m3', 2 * _day + 5 * _hour, 'stopped', more: const {'chat': true, 'reason': 'You stopped it.'}),
      run('r-m4', 9 * _day, 'done', more: const {'chat': true, 'summary': 'Nothing changed.'}),
    ],
  ),
  schedule(
    's-tests',
    name: 'Run every test and find the cause when one fails on a phone',
    text: 'Run all tests.',
    when: const {'kind': 'days', 'days': [0, 1, 2, 3, 4, 5, 6], 'time': '00:00', 'hours': 6, 'to': '23:59'},
    says: 'Every 6 hours from 00:00, day and night',
    launch: const {'provider': 'codex', 'accountId': 'codex:default'},
    next: 3 * _hour,
    runs: [
      run('r-t1', 3 * _minute, 'working', more: const {'chat': true, 'consoleId': 'session-3'}),
      run('r-t2', 6 * _hour, 'failed', more: const {'chat': true, 'reason': 'The agent stopped with an error several times.'}),
    ],
  ),
  schedule(
    's-notes',
    name: 'Sum up the new lecture notes',
    text: 'Sum up what is new.',
    when: const {'kind': 'days', 'days': [0, 1, 3], 'time': '18:30'},
    says: 'Mon, Wed and Sun at 18:30',
    launch: const {'accountId': 'claude-side', 'projectId': 'notes'},
    runs: [
      run('r-n1', 20 * _minute, 'waiting', more: {'chat': true, 'consoleId': 'session-4', 'stops': true, 'until': DateTime.now().millisecondsSinceEpoch + 37 * _minute}),
    ],
  ),
  schedule(
    's-local',
    name: 'Names for the harbour levels',
    text: 'Think of ten names.',
    when: const {'kind': 'once', 'date': '2027-03-08', 'time': '07:15'},
    says: '8 March 2027 at 07:15',
    launch: const {'provider': 'opencode', 'accountId': 'opencode:strata', 'projectId': null, 'folder': 'a-folder-with-a-deliberately-long-name-for-small-windows'},
    on: false,
    more: const {'late': false},
  ),
];
