import '../../dock_client.dart';

/// Pictures or ideas an agent showed in one chat. Several are a choice.
class ChatPreview {
  ChatPreview(Map value)
    : id = '${value['id']}',
      consoleKey = '${value['consoleKey']}',
      question = '${value['question'] ?? ''}',
      choice = value['choice'] == true,
      open = value['state'] == 'open',
      chosen = value['state'] == 'chosen' ? value['chosen'] as int? : null,
      items = [
        for (final item in (value['items'] as List? ?? []).whereType<Map>())
          (
            title: '${item['title'] ?? ''}',
            text: '${item['text'] ?? ''}',
            image: item['image'] as String?,
            ratio: (item['ratio'] as num?)?.toDouble(),
          ),
      ];

  final String id, consoleKey, question;
  final bool choice, open;
  final int? chosen;
  final List<({String title, String text, String? image, double? ratio})> items;

  static String letter(int index) => String.fromCharCode(65 + index);

  /// "B, Wide hero" for a choice, otherwise the title.
  String label(int index) =>
      choice ? '${letter(index)}, ${items[index].title}' : items[index].title;

  static List<ChatPreview> all(DockClient client) => [
    for (final value
        in (client.state['chatPreviews'] as List? ?? []).whereType<Map>())
      ChatPreview(value),
  ];

  /// Newest first. Empty while the PC keeps previews off the phone.
  static List<ChatPreview> ofChat(DockClient client, Object? consoleKey) => [
    for (final preview in all(client))
      if (preview.consoleKey == consoleKey) preview,
  ];
}
