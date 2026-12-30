import 'package:flutter/material.dart';

import '../../account_usage.dart';
import '../../agent_identity.dart';
import '../../dock_client.dart';
import '../../dock_style.dart';
import 'command_target.dart';
import 'start_tiles.dart';

const continueTitle = 'Continue in another agent';

/// Whether another agent can go on with this chat: a local agent console on a
/// PC that offers it.
bool canContinueElsewhere(DockClient c, Map<String, dynamic> session) =>
    c.supports('console.continue') &&
    session['alive'] == true &&
    session['taskId'] == null &&
    session['remote'] == null &&
    (session['purpose'] ?? 'agent') == 'agent' &&
    !['shell', 'custom'].contains(session['provider']);

typedef _Choice = ({
  String agent,
  String account,
  String label,
  double? left,
  String text,
});

/// Every agent and account this chat can go on in, with what each has left.
/// One tap opens the new console; the sheet stays until it is open.
class ContinueChatSheet extends StatefulWidget {
  const ContinueChatSheet({
    super.key,
    required this.client,
    required this.target,
  });
  final DockClient client;
  final LaunchTarget target;

  @override
  State<ContinueChatSheet> createState() => _ContinueChatSheetState();
}

class _ContinueChatSheetState extends State<ContinueChatSheet> {
  DockClient get c => widget.client;
  Map<String, dynamic> get session => widget.target.session;
  List<Map<String, dynamic>>? agents;

  /// The model on the PC, when one is chosen there.
  Map? local;
  String error = '', opening = '';

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    setState(() => error = '');
    try {
      final result = await c.request('console.agents');
      if (!mounted) return;
      setState(() {
        agents = (result['agents'] as List).cast<Map<String, dynamic>>();
        local = result['local'] as Map?;
      });
      if (choices.any((choice) => choice.text == limitsUnknown)) {
        c.request('usage', {'refresh': true}).ignore();
      }
    } catch (_) {
      if (mounted) setState(() => error = 'Could not load the agents.');
    }
  }

  /// The most left first. An account with unknown limits comes before one that
  /// needs a sign-in, a used-up one comes last.
  List<_Choice> get choices {
    final usage = c.state['usage'], now = DateTime.now();
    final provider = session['provider'], onLocal = session['local'] == true;
    final own = onLocal
        ? localAccount
        : session['accountId'] ?? '$provider:default';
    // "Switch to" keeps the chat itself, so another account of the same agent
    // is only offered where that is not possible.
    final switches = canSwitchAccount(session);
    double rank(_Choice choice) =>
        choice.left ?? (choice.text == signInNeeded ? .25 : .5);
    final found = <_Choice>[];
    for (final agent in agents ?? const <Map<String, dynamic>>[]) {
      if (agent['installed'] != true) continue;
      final id = agent['id'] as String;
      final accounts = (agent['accounts'] as List? ?? []).cast<Map>();
      for (final account in accounts.isEmpty ? const [{}] : accounts) {
        final accountId = account['id'] as String? ?? '';
        final key = accountId.isEmpty ? '$id:default' : accountId;
        if (id == provider && (switches || key == own)) continue;
        final allowance = accountAllowance(usage, key, now);
        found.add((
          agent: id,
          account: accountId,
          label: accounts.length > 1
              ? '${agent['name']}, ${account['label']}'
              : agent['name'] as String,
          left: allowance.left,
          text: allowance.text,
        ));
      }
    }
    if (local != null && !onLocal) {
      found.add((
        agent: 'opencode',
        account: localAccount,
        label: 'Local model',
        left: null,
        text: localNote(local!),
      ));
    }
    final order = {for (final (i, choice) in found.indexed) choice: i};
    return found..sort((a, b) {
      final by = rank(b).compareTo(rank(a));
      return by != 0 ? by : order[a]!.compareTo(order[b]!);
    });
  }

  Future<void> open(_Choice choice) async {
    final messenger = ScaffoldMessenger.of(context);
    setState(() {
      opening = '${choice.agent} ${choice.account}';
      error = '';
    });
    try {
      final next = await c.request('console.continue', {
        ...widget.target.identity,
        'agent': choice.agent,
        'accountId': choice.account,
      });
      if (mounted) {
        Navigator.pop(context, <String, dynamic>{
          ...next as Map<String, dynamic>,
          'label': choice.label,
        });
      } else {
        messenger.showSnackBar(
          SnackBar(content: Text('${choice.label} opened in a new console.')),
        );
      }
    } catch (problem) {
      final text = '$problem'.replaceFirst('Bad state: ', '');
      if (!mounted) {
        messenger.showSnackBar(SnackBar(content: Text(text)));
        return;
      }
      setState(() {
        opening = '';
        error = text;
      });
    }
  }

  Widget row(_Choice choice) {
    final pressed = opening == '${choice.agent} ${choice.account}';
    return ListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: 12),
      enabled: c.connected && opening.isEmpty,
      selected: pressed,
      leading: ExcludeSemantics(
        child: SizedBox.square(
          dimension: 26,
          child: Center(
            child: pressed
                ? const BusyIcon(Icons.arrow_forward, busy: true)
                : AgentMark(launchMark(choice.agent, choice.account), size: 26),
          ),
        ),
      ),
      title: Text(choice.label),
      subtitle: Semantics(
        liveRegion: pressed,
        child: Text(
          pressed ? 'Opening…' : choice.text,
          style: TextStyle(
            fontSize: 12,
            color: (choice.left ?? 100) <= lowPercent ? pink : muted,
          ),
        ),
      ),
      onTap: () => open(choice),
    );
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: c,
    builder: (context, _) {
      final rows = choices;
      Widget note(String text, {Color color = muted}) => Padding(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
        child: Text(text, style: TextStyle(color: color)),
      );
      return SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(8, 0, 8, 16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                child: Text(
                  continueTitle,
                  style: TextStyle(color: pink, fontSize: 22),
                ),
              ),
              if (agents != null && rows.isEmpty)
                note(
                  'No other agent is installed on your PC. Add one there under Settings, Agents.',
                )
              else ...[
                note(
                  'The agent you choose reads this chat and goes on with it. This console stays open.',
                ),
                if (session['state'] == 'active')
                  note(
                    'This console is still working. Stop it first, or both change the same files.',
                  ),
              ],
              if (error.isNotEmpty || !c.connected)
                Semantics(
                  liveRegion: true,
                  child: note(
                    c.connected ? error : 'Your PC is not connected.',
                    color: pink,
                  ),
                ),
              const SizedBox(height: 12),
              if (agents != null)
                for (final choice in rows) row(choice)
              else if (error.isEmpty)
                const Padding(
                  padding: EdgeInsets.all(20),
                  child: Center(child: BusyIcon(Icons.refresh, busy: true)),
                )
              else
                Center(
                  child: FilledButton(
                    onPressed: load,
                    child: const Text('Try again'),
                  ),
                ),
            ],
          ),
        ),
      );
    },
  );
}
