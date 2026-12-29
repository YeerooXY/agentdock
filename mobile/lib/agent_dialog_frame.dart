import 'package:flutter/material.dart';

import 'action_row.dart';
import 'dock_style.dart';

/// The panel around a question of an agent and its answers. It stands above the
/// message box and never takes more than about half of the screen.
class AgentDialogFrame extends StatelessWidget {
  const AgentDialogFrame({
    super.key,
    required this.children,
    required this.buttons,
    this.busy = false,
    this.error = '',
    this.place,
    this.scroll,
  });
  final List<Widget> children, buttons;
  final bool busy;
  final String error;

  /// A new one for each question, which starts at its top.
  final Key? place;
  final ScrollController? scroll;

  @override
  Widget build(BuildContext context) {
    // Small screens and large text keep the room for the choices.
    final height = MediaQuery.sizeOf(context).height;
    final tight =
        height < 600 || MediaQuery.textScalerOf(context).scale(10) > 13;
    final actions = Padding(
      padding: const EdgeInsets.fromLTRB(10, 4, 10, 10),
      child: ActionRow(children: buttons),
    );
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 6, 10, 0),
      child: Material(
        color: const Color(0xff11131e),
        borderRadius: BorderRadius.circular(DockRadius.panel),
        clipBehavior: Clip.antiAlias,
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: height * (tight ? 0.56 : 0.46),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              SizedBox(
                height: 2,
                child: busy ? const LinearProgressIndicator() : null,
              ),
              Flexible(
                child: SingleChildScrollView(
                  key: place,
                  controller: scroll,
                  padding: const EdgeInsets.fromLTRB(8, 8, 8, 4),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      ...children,
                      if (tight && buttons.isNotEmpty) actions,
                    ],
                  ),
                ),
              ),
              if (error.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.fromLTRB(14, 4, 14, 0),
                  child: Semantics(
                    liveRegion: true,
                    child: Text(error, style: TextStyle(color: accentText)),
                  ),
                ),
              if (!tight && buttons.isNotEmpty) actions,
            ],
          ),
        ),
      ),
    );
  }
}
