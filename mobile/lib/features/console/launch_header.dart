import 'package:flutter/material.dart';

import '../../dock_style.dart';
import 'launch_options.dart';

/// The bar above the steps of a new console: back, the title in the middle and,
/// on the last step, its options.
class LaunchHeader extends StatelessWidget {
  final String title;
  final Widget? mark;
  final VoidCallback onBack;
  final LaunchOptions options;

  /// Whether the console opens from this step.
  final bool last;
  const LaunchHeader({
    super.key,
    required this.title,
    required this.onBack,
    required this.options,
    required this.last,
    this.mark,
  });

  void _showOptions(BuildContext context) => showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => LaunchOptionsSheet(options: options),
  );

  @override
  Widget build(BuildContext context) => SizedBox(
    height: 56,
    child: Row(
      children: [
        IconButton(
          tooltip: 'Back',
          onPressed: onBack,
          icon: const Icon(Icons.arrow_back),
        ),
        Expanded(
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              if (mark != null) ...[mark!, const SizedBox(width: 10)],
              Flexible(
                child: Semantics(
                  header: true,
                  liveRegion: true,
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Text(
                      title,
                      maxLines: 1,
                      style: const TextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
        ListenableBuilder(
          listenable: options,
          builder: (context, _) => last && options.offered
              ? IconButton(
                  tooltip: 'Options',
                  onPressed: () => _showOptions(context),
                  icon: Icon(Icons.tune, color: options.changed ? blue : null),
                )
              // Keeps the title in the middle.
              : const SizedBox(width: 48),
        ),
      ],
    ),
  );
}
