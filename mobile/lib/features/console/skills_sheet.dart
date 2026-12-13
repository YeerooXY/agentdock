import 'package:flutter/material.dart';

import '../../dock_client.dart';
import '../../dock_style.dart';

/// One skill or shared tool the console's agent can use. [insert] is the
/// text the PC chose for this agent, such as `/web-ux-ui ` for Claude Code.
class ConsoleSkill {
  const ConsoleSkill(this.title, this.description, this.insert, this.tool);
  final String title;
  final String description;
  final String insert;
  final bool tool;
}

/// Lists the console's skills and tools; returns the text to insert.
Future<String?> showSkillsSheet(
  BuildContext context,
  DockClient client,
  Map<String, dynamic> session,
) => showModalBottomSheet<String>(
  context: context,
  showDragHandle: true,
  isScrollControlled: true,
  builder: (context) => _SkillsSheet(client: client, session: session),
);

class _SkillsSheet extends StatefulWidget {
  const _SkillsSheet({required this.client, required this.session});
  final DockClient client;
  final Map<String, dynamic> session;

  @override
  State<_SkillsSheet> createState() => _SkillsSheetState();
}

class _SkillsSheetState extends State<_SkillsSheet> {
  final _search = TextEditingController();
  List<ConsoleSkill>? _items;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
    _search.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final value = await widget.client.request('console.skills', {
        'id': widget.session['id'],
        'launchId': widget.session['launchId'],
      });
      ConsoleSkill read(dynamic x, bool tool) => ConsoleSkill(
        '${x['name'] ?? ''}',
        '${x['description'] ?? ''}',
        '${x['insert'] ?? ''}',
        tool,
      );
      final map = value is Map ? value : const {};
      if (!mounted) return;
      setState(
        () => _items = [
          for (final x in map['skills'] as List? ?? const []) read(x, false),
          for (final x in map['tools'] as List? ?? const []) read(x, true),
        ],
      );
    } catch (error) {
      if (mounted) {
        setState(
          () => _error = '$error'.replaceFirst('Bad state: ', ''),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final words = _search.text.toLowerCase().split(RegExp(r'\s+'))
      ..removeWhere((w) => w.isEmpty);
    final shown = (_items ?? const <ConsoleSkill>[])
        .where(
          (x) => words.every(
            (w) => '${x.title} ${x.description}'.toLowerCase().contains(w),
          ),
        )
        .toList();
    Widget section(String title, bool tool) {
      final rows = shown.where((x) => x.tool == tool).toList();
      if (rows.isEmpty) return const SizedBox.shrink();
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(24, 12, 24, 4),
            child: Text(title, style: theme.textTheme.labelLarge),
          ),
          for (final x in rows)
            ListTile(
              leading: Icon(
                tool ? Icons.handyman_outlined : Icons.menu_book_outlined,
              ),
              iconColor: blue,
              title: Text(x.title),
              subtitle: x.description.isEmpty
                  ? null
                  : Text(
                      x.description,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
              onTap: () => Navigator.pop(context, x.insert),
            ),
        ],
      );
    }

    final Widget body;
    if (_error != null) {
      body = Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          children: [
            Text(_error!, textAlign: TextAlign.center),
            const SizedBox(height: 12),
            FilledButton.tonal(onPressed: _load, child: const Text('Retry')),
          ],
        ),
      );
    } else if (_items == null) {
      body = const Padding(
        padding: EdgeInsets.all(32),
        child: Center(child: CircularProgressIndicator()),
      );
    } else if (_items!.isEmpty) {
      body = const Padding(
        padding: EdgeInsets.all(24),
        child: Text(
          'No skills or tools are installed for this agent. '
          'Add them on the PC in Settings, Tools & skills.',
          textAlign: TextAlign.center,
        ),
      );
    } else {
      body = shown.isEmpty
          ? const Padding(
              padding: EdgeInsets.all(24),
              child: Text('No skills or tools match.'),
            )
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [section('Skills', false), section('Tools', true)],
            );
    }
    final hasList = _items?.isNotEmpty == true;
    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(context).height * .8,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(24, 0, 24, 8),
              child: Text(
                'Skills and tools',
                style: theme.textTheme.titleLarge,
              ),
            ),
            if (hasList)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 4),
                child: TextField(
                  controller: _search,
                  decoration: const InputDecoration(
                    prefixIcon: Icon(Icons.search),
                    hintText: 'Search skills and tools',
                  ),
                  textInputAction: TextInputAction.search,
                  onSubmitted: (_) => FocusScope.of(context).unfocus(),
                ),
              ),
            Flexible(child: SingleChildScrollView(child: body)),
          ],
        ),
      ),
    );
  }
}
