import 'package:flutter/material.dart';

import '../../agent_profiles.dart';
import '../../dock_client.dart';

/// What most consoles leave as it is: the model and a worktree. Paddock names
/// the console after its work.
class LaunchOptions extends ChangeNotifier {
  LaunchOptions(this.client);
  final DockClient client;
  String model = '';
  bool chooseModel = false, worktree = false, loading = false;
  bool liveMenu = false, worktreeOffered = false;
  List<Map<String, dynamic>> models = [];
  int _revision = 0;

  bool get changed => model.isNotEmpty || chooseModel || worktree;

  /// Whether there is anything to choose.
  bool get offered =>
      loading || models.isNotEmpty || liveMenu || worktreeOffered;

  void set(VoidCallback change) {
    change();
    notifyListeners();
  }

  /// Follows the chosen agent. A model of another agent never carries over.
  Future<void> follow(Map<String, dynamic>? agent, {required bool remote}) async {
    final revision = ++_revision;
    final features = AgentProfiles.consoleFeaturesFor(agent ?? const {});
    set(() {
      models = [];
      model = '';
      chooseModel = false;
      liveMenu = agent != null && features['liveModelMenu'] == true;
      worktreeOffered = !remote && client.supports('console.worktree');
      if (!worktreeOffered) worktree = false;
      loading = agent != null && features['mobileModelChoices'] == true && !remote;
    });
    if (!loading) return;
    try {
      final result = await client.request('console.models', {
        'provider': agent!['id'],
      });
      if (revision == _revision) {
        models = (result['models'] as List? ?? []).cast<Map<String, dynamic>>();
      }
    } catch (_) {
      // Older PCs and CLIs can still use the live picker after opening.
    } finally {
      if (revision == _revision) set(() => loading = false);
    }
  }

  @override
  void dispose() {
    // An answer that arrives later is dropped.
    _revision++;
    super.dispose();
  }
}

class LaunchOptionsSheet extends StatelessWidget {
  final LaunchOptions options;
  const LaunchOptionsSheet({super.key, required this.options});

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: options,
    builder: (context, _) => SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              'Options',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 16),
            if (options.loading)
              const Padding(
                padding: EdgeInsets.only(top: 16),
                child: Center(child: CircularProgressIndicator()),
              ),
            if (options.models.isNotEmpty) ...[
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: options.model,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Model'),
                items: [
                  const DropdownMenuItem(value: '', child: Text('Agent default')),
                  for (final m in options.models)
                    DropdownMenuItem(
                      value: m['id'] as String,
                      child: Text(
                        m['name'] as String,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                ],
                onChanged: (value) =>
                    options.set(() => options.model = value ?? ''),
              ),
            ],
            if (options.liveMenu && options.models.isEmpty && !options.loading)
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Choose the model after opening'),
                value: options.chooseModel,
                onChanged: (value) =>
                    options.set(() => options.chooseModel = value),
              ),
            if (options.worktreeOffered)
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Isolated worktree'),
                subtitle: const Text(
                  'Works on a new branch in its own folder. Your current files stay untouched.',
                ),
                value: options.worktree,
                onChanged: (value) =>
                    options.set(() => options.worktree = value),
              ),
          ],
        ),
      ),
    ),
  );
}
