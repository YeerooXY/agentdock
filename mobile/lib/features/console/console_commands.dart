import 'dart:async';

import 'package:flutter/material.dart';

import '../../console_actions.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import 'command_target.dart';
import 'composer_controller.dart';
import 'continue_chat_sheet.dart';
import 'still_running.dart';

/// Console changes confirmed in a dialog: create, close, rename, project and
/// account switching.
///
/// Every request is checked against the console, launch, PC and connection
/// the dialog was opened for. A change in between drops the request.
class ConsoleCommands {
  ConsoleCommands({
    required this.client,
    required this.run,
    required this.releaseInput,
    required this.onConsolePage,
  });

  final DockClient client;
  final RunAction run;

  /// Stops terminal typing and closes the keyboard before a dialog opens.
  final VoidCallback releaseInput;

  /// Whether the console page is showing in a mounted home screen.
  final bool Function() onConsolePage;

  void _tell(BuildContext context, String message) =>
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(message)));

  /// Stays long enough to read what to do next.
  void _tellError(BuildContext context, Object error) =>
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('$error'.replaceFirst('Bad state: ', '')),
          duration: const Duration(seconds: 12),
          showCloseIcon: true,
        ),
      );

  /// Opens the new-console page and creates the console on the same PC and
  /// connection. [onCreated] receives the new console's ID.
  Future<void> create(
    BuildContext context, {
    String? projectId,
    required Future<void> Function(String id, bool chooseModel) onCreated,
  }) async {
    final pc = client.activePC;
    releaseInput();
    final value = await Navigator.push<Map<String, dynamic>>(
      context,
      MaterialPageRoute(
        builder: (_) => NewConsolePage(client: client, projectId: projectId),
      ),
    );
    // The page reads its lists again after each reconnect to the same PC.
    final generation = client.generation;
    bool sameConnection() =>
        client.connected &&
        client.activePC == pc &&
        client.generation == generation;
    if (value == null || !context.mounted || !sameConnection()) return;
    await run(() async {
      final session = await client.request('console.create', value);
      if (context.mounted && sameConnection()) {
        await onCreated(session['id'] as String, value['chooseModel'] == true);
      }
    });
  }

  /// Opens the agent's own list of models in its terminal with [command].
  /// [onOpened] shows that terminal and the keys to choose with.
  Future<void> openModelList(
    BuildContext context,
    Map<String, dynamic> session,
    String command, {
    required VoidCallback onOpened,
  }) async {
    if (!['open', 'ready', 'idle'].contains(session['state'])) {
      _tell(context, 'You can change it when the agent is done.');
      return;
    }
    final target = CommandTarget.capture(client);
    if (target == null) return;
    releaseInput();
    await run(() async {
      await client.submit(command, command: true);
      if (onConsolePage() && target.isCurrent(client)) onOpened();
    });
  }

  /// Lets the person choose who goes on with this chat, and shows the console
  /// that opened for it.
  Future<void> continueElsewhere(
    BuildContext context,
    LaunchTarget target, {
    required ValueChanged<String> onOpened,
  }) async {
    if (!target.isLiveLaunch(client)) {
      _tell(context, 'This console changed. Open its menu again.');
      return;
    }
    releaseInput();
    final next = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => ContinueChatSheet(client: client, target: target),
    );
    if (next == null || !context.mounted) return;
    onOpened(next['id'] as String);
    if (next['waits'] == true) {
      _tell(
        context,
        'When ${next['label']} is ready, the first message stands in its box. Press Enter to send it.',
      );
    }
  }

  /// Closes the selected console, or stops its worker for task consoles.
  Future<void> close(BuildContext context, Map<String, dynamic> session) async {
    if (session['taskId'] != null) {
      await _stopWorker(context, LaunchTarget.capture(client, session));
      return;
    }
    if (!client.supports('console.close')) {
      _tell(context, 'Update Paddock on your PC to close consoles here.');
      return;
    }
    final target = CommandTarget.capture(client);
    if (target == null) return;
    bool current() => onConsolePage() && target.isCurrent(client);
    releaseInput();
    final tree = session['worktree'] as Map?;
    Map? status;
    if (tree != null) {
      try {
        status = await client.request('console.worktree.status', {
          'id': target.session,
          'launchId': session['launchId'],
        }) as Map;
      } catch (_) {
        status = null;
      }
      if (!context.mounted || !current()) return;
    }
    final running = stillRunning(session);
    final ends = tree != null
        ? 'This ends the console and its running task. ${status?['dirty'] == false
              ? 'The worktree is clean. Removing the folder keeps branch ${tree['branch']} and its commits.'
              : status?['dirty'] == true
              ? 'The worktree has uncommitted changes and will be kept at ${tree['path']}.'
              : 'Worktree status is unavailable. The folder will be kept at ${tree['path']}.'}'
        : session['remote'] != null
        ? 'This ends the remote tmux session, including its running task. SSH-key login is required.'
        : 'This ends the console on your PC, including any running task.';
    final choice = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Close ${session['name']}?'),
        scrollable: true,
        content: Text(
          [
            if (running.isNotEmpty)
              'Still running in this chat: ${running.join(', ')}.',
            ends,
          ].join('\n\n'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Keep open'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, 'keep'),
            child: const Text('Close console'),
          ),
          if (tree != null && status?['dirty'] == false)
            FilledButton(
              onPressed: () => Navigator.pop(ctx, 'remove'),
              child: const Text('Close and remove worktree'),
            ),
        ],
      ),
    );
    if (choice != null && current()) {
      await run(
        () => client.request('console.close', {
          'id': target.session,
          'confirm': true,
          if (tree != null) ...{
            'worktree': choice,
            'launchId': session['launchId'],
          },
        }),
      );
    }
  }

  Future<void> _stopWorker(BuildContext context, LaunchTarget target) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Stop worker for ${target.session['name']}?'),
        content: const Text('All work is kept.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Keep running'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Stop worker'),
          ),
        ],
      ),
    );
    if (context.mounted &&
        confirmed == true &&
        client.activePC == target.pc &&
        client.generation == target.generation &&
        client.selected == target.id) {
      await run(
        () => client.request('worker.stop', {
          ...target.identity,
          'sliceId': target.session['sliceId'],
          'confirm': true,
        }),
      );
    }
  }

  /// Renames the console or changes its project (`rename` or `project`).
  Future<void> manage(
    BuildContext context,
    String action,
    LaunchTarget target,
  ) async {
    if (!client.supports('console.manage')) return;
    final session = target.session;
    Future<void> submit(Map<String, dynamic> value) => run(() async {
      if (!context.mounted || !target.isLiveLaunch(client)) {
        throw StateError('This console changed. Open its menu again.');
      }
      await client.request('console.$action', {...target.identity, ...value});
    });
    if (action == 'rename') {
      var editedName = session['name'] as String;
      final name = await showDialog<String>(
        context: context,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, update) => AlertDialog(
            title: const Text('Rename console'),
            content: TextFormField(
              initialValue: editedName,
              autofocus: true,
              maxLength: 64,
              decoration: const InputDecoration(labelText: 'Name'),
              onChanged: (value) => update(() => editedName = value),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text('Cancel'),
              ),
              FilledButton(
                onPressed: editedName.trim().isEmpty
                    ? null
                    : () => Navigator.pop(ctx, editedName.trim()),
                child: const Text('Save'),
              ),
            ],
          ),
        ),
      );
      if (name != null && context.mounted) await submit({'name': name});
      return;
    }
    final projects = (client.state['projects'] as List? ?? []).whereType<Map>();
    final missingProject =
        session['projectId'] != null &&
        !projects.any((project) => project['id'] == session['projectId']);
    final choice = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      constraints: BoxConstraints(
        maxHeight: MediaQuery.sizeOf(context).height * .75,
      ),
      builder: (ctx) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            if (missingProject)
              const ListTile(
                title: Text('Archived project'),
                enabled: false,
                selected: true,
                trailing: Icon(Icons.check),
              ),
            for (final project in <Map>[
              {'id': null, 'name': 'No project'},
              ...projects,
            ])
              ListTile(
                title: Text(project['name'] as String),
                leading: project['id'] == null ? null : CircleAvatar(
                  radius: 5,
                  backgroundColor: projectColor(project['color']) ?? blue,
                ),
                selected: project['id'] == session['projectId'],
                trailing: project['id'] == session['projectId']
                    ? const Icon(Icons.check)
                    : null,
                onTap: () => Navigator.pop(ctx, {'projectId': project['id']}),
              ),
          ],
        ),
      ),
    );
    if (choice != null && context.mounted) await submit(choice);
  }

  Map<String, dynamic> _accountPayload(LaunchTarget target, String accountId) =>
      {
        'id': target.id,
        'launchId': target.session['launchId'],
        'consoleKey': target.session['consoleKey'],
        'accountId': target.session['accountId'],
        'targetAccountId': accountId,
      };

  /// Switches the console's CLI to another signed-in account. The console page
  /// shows the steps from the PC's state, also after a reconnect.
  Future<void> switchAccount(
    BuildContext context,
    LaunchTarget target,
    String accountId, {
    required ValueChanged<String> onSetup,
  }) async {
    if (!context.mounted) return;
    final session = client.sessions
        .where((item) => item['id'] == target.id)
        .firstOrNull;
    final label = target.launch.switchTargets
        .where((item) => item.id == accountId)
        .firstOrNull
        ?.label;
    final other = label == null || label.isEmpty ? 'the other account' : label;
    if (session != null &&
            !await mayRestart(
              context,
              session,
              title: 'Switch ${session['name']} to $other?',
              action: 'Switch account',
            ) ||
        !context.mounted) {
      return;
    }
    if (!target.isSameAccount(client)) {
      _tell(context, 'Console changed. Open its account menu again.');
      return;
    }
    try {
      final result = await client.request(
        'console.switch',
        _accountPayload(target, accountId),
      );
      // The question of the other account is on the screen. A notice would
      // cover its answers.
      if (!context.mounted || result is Map && result['asks'] == true) return;
      _tell(context, 'Switched to $other.');
    } catch (error) {
      if (!context.mounted) return;
      // The PC names its own menu for an account that first asks something.
      final setup = RegExp(
        r' Select "(Set up [^"]+)" in this console.s account menu and answer the question there\.',
      ).firstMatch('$error');
      if (setup == null) {
        _tellError(context, error);
        return;
      }
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            '$error'
                .replaceFirst('Bad state: ', '')
                .replaceFirst(setup[0]!, ''),
          ),
          duration: const Duration(seconds: 30),
          action: SnackBarAction(
            label: setup[1]!,
            onPressed: () => unawaited(
              setupAccount(context, target, accountId, onOpened: onSetup),
            ),
          ),
        ),
      );
    }
  }

  /// Opens a setup console, where the account's first questions are answered.
  Future<void> setupAccount(
    BuildContext context,
    LaunchTarget target,
    String accountId, {
    required ValueChanged<String> onOpened,
  }) async {
    if (!context.mounted) return;
    if (!target.isSameAccount(client)) {
      _tell(context, 'Console changed. Open its account menu again.');
      return;
    }
    try {
      final setup = await client.request(
        'console.setup',
        _accountPayload(target, accountId),
      );
      if (!context.mounted) return;
      if (target.isSameAccount(client)) onOpened(setup['id'] as String);
    } catch (error) {
      if (context.mounted) _tellError(context, error);
    }
  }
}
