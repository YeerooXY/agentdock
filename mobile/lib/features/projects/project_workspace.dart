import 'package:flutter/material.dart';

import '../../dock_style.dart';

class ProjectWorkspace extends StatelessWidget {
  final Map<String, dynamic>? knowledge;
  final ValueChanged<String> onReadSection;
  final VoidCallback? onLoadMore;

  const ProjectWorkspace({
    super.key,
    this.knowledge,
    required this.onReadSection,
    this.onLoadMore,
  });

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 16),
    child: _knowledgeTab(context),
  );

  Widget _knowledgeTab(BuildContext context) {
    final k = knowledge;
    final mode = '${k?['mode'] ?? ''}'.toLowerCase();
    final title = Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Text('Knowledge', style: Theme.of(context).textTheme.titleMedium),
    );
    if (k == null || mode == 'off') {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          title,
          const Text(
            'Project knowledge is off.',
            style: TextStyle(color: muted),
          ),
        ],
      );
    }

    final status = '${k['status'] ?? ''}';
    final error = '${k['error'] ?? ''}';
    final nextCursor = k['nextCursor'];
    final items = (k['items'] as List? ?? [])
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        title,
        if (items.isNotEmpty)
          const Padding(
            padding: EdgeInsets.only(bottom: 8),
            child: Text(
              'Written by agents and not verified.',
              style: TextStyle(color: muted, fontSize: 12),
            ),
          ),
        if (status == 'loading')
          const Padding(
            padding: EdgeInsets.only(bottom: 8),
            child: Text('Loading knowledge…', style: TextStyle(color: muted)),
          ),
        if (error.isNotEmpty) ...[
          Text(
            'Error: $error',
            style: TextStyle(color: Theme.of(context).colorScheme.error),
          ),
          const SizedBox(height: 8),
        ],
        if (items.isEmpty && status != 'loading' && error.isEmpty)
          const Text('Nothing recorded yet.', style: TextStyle(color: muted)),
        for (final item in items) ...[
          _knowledgeItemTile(item),
        ],
        if (nextCursor != null) ...[
          const SizedBox(height: 8),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              onPressed: onLoadMore,
              child: const Text('Load more'),
            ),
          ),
        ],
      ],
    );
  }

  Widget _knowledgeItemTile(Map<String, dynamic> item) {
    final id = '${item['id'] ?? ''}';
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      clipBehavior: Clip.antiAlias,
      child: ListTile(
        key: ValueKey('knowledge-$id'),
        leading: Icon(Icons.article_outlined, color: blue),
        title: Text('${item['title'] ?? id}'),
        onTap: () => onReadSection(id),
      ),
    );
  }
}
