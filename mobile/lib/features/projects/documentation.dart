import '../../dock_client.dart';

typedef DocumentPart = ({
  String id,
  String kind,
  String title,
  String line,
  bool changed,
});
typedef DocumentWriterChoice = ({
  String accountId,
  String label,
  String model,
  bool local,
  bool perUse,
});

/// A project's documentation as the PC describes it: who wrote it, the run that
/// writes it now, who can write it, and its parts in reading order.
class Documentation {
  Documentation(Map value)
    : written = switch (value['written']) {
        final Map written => (
          at: _date(written['updatedAt']),
          by: '${written['by'] ?? ''}',
          wish: '${written['wish'] ?? ''}',
        ),
        _ => null,
      },
      run = switch (value['run']) {
        final Map run => (
          state: '${run['state']}',
          update: run['update'] == true,
          since: _date(run['startedAt']),
          by: '${run['by'] ?? ''}',
          model: '${run['model'] ?? ''}',
          error: '${run['error'] ?? ''}',
        ),
        _ => null,
      },
      upkeep = '${value['upkeep'] ?? ''}',
      suggested = '${value['suggested'] ?? ''}',
      writers = [
        for (final writer in _maps(value['writers']))
          (
            accountId: '${writer['accountId']}',
            label: '${writer['label'] ?? ''}',
            model: '${writer['model'] ?? ''}',
            local: writer['local'] == true,
            perUse: writer['funding'] == 'metered',
          ),
      ],
      folders = [
        for (final folder in _maps(value['folders']))
          '${folder['label'] ?? ''}',
      ],
      parts = [
        for (final part in _maps(value['parts']))
          (
            id: '${part['id']}',
            kind: '${part['kind']}',
            title: '${part['title'] ?? ''}',
            line: '${part['line'] ?? ''}',
            changed: part['changed'] == true,
          ),
      ];

  final ({DateTime? at, String by, String wish})? written;
  final ({
    String state,
    bool update,
    DateTime? since,
    String by,
    String model,
    String error,
  })?
  run;
  final String upkeep, suggested;
  final List<DocumentWriterChoice> writers;
  final List<String> folders;
  final List<DocumentPart> parts;

  bool get writing => run?.state == 'writing';

  /// What people read stands above what agents noted for each other.
  List<DocumentPart> get documented => [
    if (written != null) ...parts.where((part) => part.kind != 'note'),
  ];
  List<DocumentPart> get notes => [
    ...parts.where((part) => written == null || part.kind == 'note'),
  ];

  /// The account the person chose, or the one the PC suggests.
  DocumentWriterChoice? writer(String chosen) =>
      writers.where((writer) => writer.accountId == chosen).firstOrNull ??
      writers.where((writer) => writer.accountId == suggested).firstOrNull ??
      writers.firstOrNull;

  static Iterable<Map> _maps(Object? value) =>
      (value is List ? value : const []).whereType<Map>();
  static DateTime? _date(Object? value) =>
      value is num ? DateTime.fromMillisecondsSinceEpoch(value.toInt()) : null;
}

/// What the PC reports about a project between requests.
Map? liveProject(DockClient client, String id) =>
    (client.state['projects'] is List
            ? client.state['projects'] as List
            : const [])
        .whereType<Map>()
        .where((project) => project['id'] == id)
        .firstOrNull;

/// A PC from before the documentation page cannot answer for it.
bool canReadDocumentation(DockClient client) =>
    (client.state['capabilities'] as List? ?? []).contains(
      'projects.documents',
    );
