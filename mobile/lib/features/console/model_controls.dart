import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../agent_selection.dart';
import '../../console_surface.dart' show consoleMotionReduced;
import '../../dock_client.dart';
import '../../dock_style.dart';
import 'effort_look.dart';
import 'effort_slider.dart';
import 'model_button.dart';
import 'soft_size.dart';

/// The levels that the PC can set in the open chat, without a new start. The
/// first can be [_ownLevel], which leaves it to the model.
List<String> openEfforts(Map session) =>
    (session['efforts'] as List? ?? const []).whereType<String>().toList();

const _ownLevel = 'default';

/// Asks the PC for another effort in the open chat. False when the agent asks
/// the person first, in the chat.
Future<bool> changeEffort(DockClient client, Map session, String effort) async {
  final result = await client.request('console.effort', {
    for (final field in ['id', 'launchId', 'accountId', 'consoleKey'])
      field: session[field],
    'effort': effort,
  });
  return !(result is Map && result['asks'] == true);
}

/// The model of the chat and its effort. Where the open chat can change its
/// effort, that side opens a small card above the message box, and the chat
/// has the new level as soon as the finger leaves the line.
class ModelControls extends StatefulWidget {
  const ModelControls({
    super.key,
    required this.client,
    required this.session,
    required this.box,
    required this.message,
    required this.onModel,
    this.showsModel = true,
  });

  final DockClient client;
  final Map<String, dynamic> session;

  /// The message box, above which the card stands.
  final LayerLink box;

  /// Writing on closes the card.
  final TextEditingController message;

  /// Opens the list of models. Null while nothing can be changed.
  final VoidCallback? onModel;

  /// Whether the PC can change the model of this chat too.
  final bool showsModel;

  @override
  State<ModelControls> createState() => _ModelControlsState();
}

class _ModelControlsState extends State<ModelControls>
    with SingleTickerProviderStateMixin {
  final _portal = OverlayPortalController(), _tap = Object();
  final _button = FocusNode(debugLabel: 'Effort');
  final _inside = FocusNode(
    debugLabel: 'Effort card',
    canRequestFocus: false,
    skipTraversal: true,
  );
  late final _shown = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 160),
  );
  bool _open = false, _sending = false;

  /// As it was when the card opened, so that nothing moves in it.
  bool _working = false, _undecided = false;
  String _text = '';

  /// What the person chose, until the PC shows it too.
  String? _chosen;
  String? get _level {
    final level = _chosen ?? _reportedLevel;
    return level == _ownLevel ? null : level;
  }

  String? get _reportedLevel =>
      _reported.effort ??
      (openEfforts(widget.session).contains(_ownLevel) ? _ownLevel : null);
  String _error = '';
  Timer? _later;

  AgentSelection get _reported =>
      widget.client.agentSelection(widget.session['id'] as String);

  @override
  void initState() {
    super.initState();
    widget.message.addListener(_written);
  }

  @override
  void didUpdateWidget(ModelControls old) {
    super.didUpdateWidget(old);
    if (!_sending && _chosen != null && _reportedLevel == _chosen) {
      _chosen = null;
    }
    if (widget.onModel == null) _close();
  }

  @override
  void dispose() {
    widget.message.removeListener(_written);
    _later?.cancel();
    _shown.dispose();
    _button.dispose();
    _inside.dispose();
    super.dispose();
  }

  void _written() {
    if (_open && widget.message.text != _text) _close();
  }

  void _toggle() {
    if (_open) return _close();
    setState(() {
      _open = true;
      _error = '';
      _text = widget.message.text;
      _working = widget.session['state'] == 'active';
      _undecided = _level == null;
    });
    _portal.show();
    consoleMotionReduced(context) ? _shown.value = 1 : _shown.forward();
  }

  void _close() {
    if (!_open) return;
    _later?.cancel();
    if (_inside.hasFocus) _button.requestFocus();
    // It can close while the page is being built.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) setState(() {});
    });
    _open = false;
    void gone() {
      if (mounted && !_open) _portal.hide();
    }

    if (consoleMotionReduced(context)) {
      _shown.value = 0;
      WidgetsBinding.instance.addPostFrameCallback((_) => gone());
    } else {
      _shown.reverse().whenCompleteOrCancel(gone);
    }
  }

  void _slide(String? level) {
    final choice =
        level ??
        (openEfforts(widget.session).contains(_ownLevel) ? _ownLevel : null);
    if (choice == null) return;
    _later?.cancel();
    setState(() {
      _chosen = choice;
      _error = '';
    });
  }

  /// Sends the level where the finger stopped. The last one counts when more
  /// follow while the PC is at it.
  Future<void> _apply(String? level) async {
    _slide(level);
    if (_sending) return;
    _sending = true;
    var now = _reportedLevel;
    try {
      while (mounted && _chosen != null && _chosen != now) {
        final want = _chosen!;
        if (!await changeEffort(widget.client, widget.session, want)) {
          _chosen = null;
          if (mounted) _close();
          return;
        }
        now = want;
      }
    } catch (error) {
      if (mounted) {
        setState(() {
          _chosen = null;
          _error = '$error'.replaceFirst('Bad state: ', '');
        });
      }
      return;
    } finally {
      _sending = false;
    }
    if (!mounted) return;
    setState(() {
      if (_reportedLevel == _chosen) _chosen = null;
    });
    // Done, so the chat is free again. With the keyboard or a screen reader
    // the person closes it.
    if (_open &&
        !MediaQuery.accessibleNavigationOf(context) &&
        FocusManager.instance.highlightMode == FocusHighlightMode.touch) {
      _later = Timer(const Duration(milliseconds: 650), _close);
    }
  }

  @override
  Widget build(BuildContext context) {
    final reported = _reported, levels = openEfforts(widget.session);
    final split = levels.length > 1, on = widget.onModel != null;
    final button = ModelButton(
      model: reported.model == null ? null : modelLabel(reported.model!),
      effort: _level,
      onPressed: on
          ? () {
              _close();
              widget.onModel!();
            }
          : null,
      split: split,
      showsModel: widget.showsModel,
      open: _open,
      onEffort: on ? _toggle : null,
      effortNode: _button,
    );
    if (!split) return button;
    return PopScope(
      canPop: !_open,
      onPopInvokedWithResult: (popped, _) {
        if (!popped) _close();
      },
      child: CallbackShortcuts(
        bindings: {
          if (_open) const SingleActivator(LogicalKeyboardKey.escape): _close,
        },
        child: OverlayPortal(
          controller: _portal,
          overlayChildBuilder: (context) => _card(context, levels, _level),
          child: TapRegion(groupId: _tap, child: button),
        ),
      ),
    );
  }

  Widget _card(BuildContext context, List<String> levels, String? level) {
    final width =
        widget.box.leaderSize?.width ?? MediaQuery.sizeOf(context).width;
    const style = TextStyle(fontSize: 13, height: 1.35, letterSpacing: 0);
    return CompositedTransformFollower(
      link: widget.box,
      targetAnchor: Alignment.topLeft,
      followerAnchor: Alignment.bottomLeft,
      offset: const Offset(0, -8),
      showWhenUnlinked: false,
      child: Align(
        alignment: Alignment.bottomLeft,
        child: FadeTransition(
          opacity: _shown,
          child: SlideTransition(
            position: Tween(
              begin: const Offset(0, .12),
              end: Offset.zero,
            ).animate(CurvedAnimation(parent: _shown, curve: Curves.easeOut)),
            child: TapRegion(
              groupId: _tap,
              onTapOutside: (_) => _close(),
              child: Focus(
                focusNode: _inside,
                child: Container(
                  key: const ValueKey('effort-card'),
                  width: width.clamp(0, 520),
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 12),
                  decoration: BoxDecoration(
                    color: const Color(0xff141926),
                    borderRadius: BorderRadius.circular(DockRadius.panel),
                    boxShadow: [
                      const BoxShadow(color: Colors.black54, blurRadius: 28),
                      BoxShadow(
                        color: effortColor(level, .2).withValues(alpha: .3),
                        blurRadius: 34,
                      ),
                    ],
                  ),
                  child: Material(
                    type: MaterialType.transparency,
                    child: SoftSize(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        spacing: 8,
                        children: [
                          EffortSlider(
                            provider: '${widget.session['provider'] ?? ''}',
                            levels: [
                              for (final item in levels)
                                if (item != _ownLevel) item,
                            ],
                            value: level,
                            none: '',
                            offersDefault:
                                _undecided || levels.contains(_ownLevel),
                            autofocus: true,
                            onChanged: _slide,
                            onSettled: _apply,
                          ),
                          if (_error.isNotEmpty)
                            Semantics(
                              liveRegion: true,
                              child: Text(
                                _error,
                                style: style.copyWith(color: accentText),
                              ),
                            )
                          else if (_working)
                            Text(
                              'Counts from your next message.',
                              style: style.copyWith(color: muted),
                            ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
