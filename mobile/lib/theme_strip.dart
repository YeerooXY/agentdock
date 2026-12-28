import 'package:flutter/material.dart';

import 'console_theme.dart';
import 'dock_style.dart';
import 'features/console/glow_tap.dart';

/// All themes in one row, each with its own background and colors.
class ThemeStrip extends StatefulWidget {
  const ThemeStrip({super.key, required this.selected, required this.onChanged});
  final String selected;
  final ValueChanged<String> onChanged;

  @override
  State<ThemeStrip> createState() => _ThemeStripState();
}

class _ThemeStripState extends State<ThemeStrip> {
  final _scroll = ScrollController();
  final _chosen = GlobalKey();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final box = _chosen.currentContext?.findRenderObject();
      // Only this row moves, never the page around it.
      if (box != null && _scroll.hasClients) {
        _scroll.position.ensureVisible(box, alignment: .5);
      }
    });
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final width =
        84 * MediaQuery.textScalerOf(context).scale(1).clamp(1.0, 1.7);
    return SingleChildScrollView(
      controller: _scroll,
      scrollDirection: Axis.horizontal,
      clipBehavior: Clip.none,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final theme in ConsoleTheme.all)
            SizedBox(
              key: theme.id == widget.selected ? _chosen : ValueKey(theme.id),
              width: width,
              child: _tile(theme, theme.id == widget.selected),
            ),
        ],
      ),
    );
  }

  Widget _tile(ConsoleTheme theme, bool on) => GlowTap(
    key: ValueKey('theme-${theme.id}'),
    radius: DockRadius.panel,
    onTap: () => widget.onChanged(theme.id),
    child: Semantics(
      inMutuallyExclusiveGroup: true,
      checked: on,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(1, 1, 1, 8),
        child: Column(
          children: [
            Container(
              height: 100,
              padding: const EdgeInsets.all(3),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(DockRadius.panel),
                border: Border.all(
                  width: 2,
                  color: on ? blue : Colors.transparent,
                ),
              ),
              child: Container(
                alignment: Alignment.bottomCenter,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: theme.background,
                  borderRadius: BorderRadius.circular(DockRadius.control),
                  image: DecorationImage(
                    image: ResizeImage(
                      AssetImage(theme.picture(tall: true)),
                      width: 420,
                    ),
                    fit: BoxFit.cover,
                    alignment: theme.pictureAlignment,
                  ),
                ),
                child: Container(
                  height: 7,
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(4),
                    gradient: LinearGradient(
                      colors: [theme.primary, theme.secondary],
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 6),
            Text(
              theme.label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 13,
                color: on ? Colors.white : muted,
                fontWeight: on ? FontWeight.w600 : null,
              ),
            ),
          ],
        ),
      ),
    ),
  );
}
