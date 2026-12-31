import 'package:flutter/material.dart';

import '../../dock_client.dart';
import '../../dock_style.dart';
import 'glow_tap.dart';

/// The account under which the PC opens a console with its local model.
const localAccount = 'opencode:strata';

/// The picture of a choice. The local model has its own, not that of OpenCode.
String launchMark(String agent, String account) =>
    account == localAccount ? 'local' : agent;

/// What the model on the PC does now. Its name comes first when it has one.
String localNote(Map local) {
  final name = '${local['name'] ?? ''}';
  final state = switch (local['readiness']) {
    'unconfigured' => 'Not set up',
    'unchecked' => 'Checking…',
    // The PC names a problem unless it can start the model itself.
    'offline' when local['starts'] == 'now' => 'Starting…',
    'offline' when local['starts'] == 'can' => 'Starts when opened',
    'offline' => 'Not running',
    'locked' || 'missing' => 'Not available',
    _ => local['busy'] == true ? 'Busy' : 'Ready',
  };
  return name.isEmpty ? state : '$name, ${state.toLowerCase()}';
}

/// What a console can start with besides an account: small cards beside each
/// other, all as high as the highest.
class StartTiles extends StatelessWidget {
  final List<Widget> tiles;
  const StartTiles(this.tiles, {super.key});

  @override
  Widget build(BuildContext context) => IntrinsicHeight(
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final (index, tile) in tiles.indexed) ...[
          if (index > 0) const SizedBox(width: 12),
          Expanded(child: tile),
        ],
      ],
    ),
  );
}

class StartTile extends StatelessWidget {
  /// A picture in `assets/cards`.
  final String picture;
  final String name, note;

  /// The PC looks what the note should say.
  final bool busy, autofocus;
  final VoidCallback? onTap;
  const StartTile({
    super.key,
    required this.picture,
    required this.name,
    required this.note,
    required this.onTap,
    this.busy = false,
    this.autofocus = false,
  });

  @override
  Widget build(BuildContext context) => GlowTap(
    onTap: onTap,
    autofocus: autofocus,
    ground: const DecoratedBox(
      decoration: BoxDecoration(
        gradient: RadialGradient(
          center: Alignment(0, -.4),
          radius: 1,
          colors: [Color(0xff234a5a), Color(0xff0e1420)],
          stops: [0, .75],
        ),
      ),
    ),
    child: Padding(
      padding: const EdgeInsets.fromLTRB(10, 14, 10, 16),
      child: Column(
        children: [
          Image.asset(
            'assets/cards/$picture.webp',
            width: 76,
            height: 76,
            excludeFromSemantics: true,
          ),
          const SizedBox(height: 10),
          Text(
            name,
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
          ),
          const SizedBox(height: 3),
          if (busy)
            const Padding(
              padding: EdgeInsets.all(3),
              child: SizedBox.square(
                dimension: 14,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  semanticsLabel: 'Checking',
                ),
              ),
            )
          else
            Text(
              note,
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 14, color: muted),
            ),
        ],
      ),
    ),
  );
}

/// The model on the PC. Its server is asked when the card appears, and again
/// before a start that could not work, so it can be turned on in between.
class LocalTile extends StatefulWidget {
  final DockClient client;

  /// What the PC knew when the page opened.
  final Map known;
  final String name;
  final bool autofocus;
  final VoidCallback? onChosen;

  /// Gets the next step when the model cannot answer.
  final ValueChanged<String> onProblem;
  const LocalTile({
    super.key,
    required this.client,
    required this.known,
    required this.name,
    required this.onChosen,
    required this.onProblem,
    this.autofocus = false,
  });

  @override
  State<LocalTile> createState() => _LocalTileState();
}

class _LocalTileState extends State<LocalTile> {
  late Map now = widget.known;
  bool checking = false;

  @override
  void initState() {
    super.initState();
    _look();
  }

  @override
  void didUpdateWidget(LocalTile old) {
    super.didUpdateWidget(old);
    if (identical(old.known, widget.known)) return;
    now = widget.known;
    _look();
  }

  Future<void> _look() async {
    try {
      final answer = await widget.client.request('console.local');
      if (mounted && answer is Map) setState(() => now = answer);
    } catch (_) {
      // What was known before still stands on the card.
    }
  }

  Future<void> _press() async {
    if (checking) return;
    if (now['problem'] != null) {
      setState(() => checking = true);
      await _look();
      if (!mounted) return;
      setState(() => checking = false);
      if (now['problem'] case final String problem) {
        return widget.onProblem(problem);
      }
    }
    widget.onChosen?.call();
  }

  @override
  Widget build(BuildContext context) => StartTile(
    picture: 'local',
    name: widget.name,
    note: localNote(now),
    busy: checking,
    autofocus: widget.autofocus,
    onTap: widget.onChosen == null ? null : _press,
  );
}
