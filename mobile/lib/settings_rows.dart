import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'dock_client.dart';
import 'dock_style.dart';

/// Rows that belong together, on one surface.
class SettingsGroup extends StatelessWidget {
  const SettingsGroup({
    super.key,
    this.title,
    this.titleFocus,
    this.indent = 16,
    required this.children,
  });
  final String? title;

  /// Takes the focus when a control of the group goes away.
  final FocusNode? titleFocus;

  /// Where the lines between the rows begin: under the text, not the icon.
  final double indent;
  final List<Widget> children;

  Widget _focusable(Widget child) =>
      titleFocus == null ? child : Focus(focusNode: titleFocus, child: child);

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 20),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (title != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(8, 0, 8, 8),
            child: _focusable(
              Semantics(
                container: true,
                header: true,
                child: Text(
                  title!,
                  style: TextStyle(
                    color: accentText,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ),
          ),
        Material(
          color: settingsSurface,
          borderRadius: BorderRadius.circular(DockRadius.panel),
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: [
              for (final (index, child) in children.indexed) ...[
                if (index > 0) Divider(
                    height: 1,
                    indent: indent,
                    color: Colors.white.withValues(alpha: .08),
                  ),
                child,
              ],
            ],
          ),
        ),
      ],
    ),
  );
}

/// The surface of a group: black with a little of the theme's color.
Color get settingsSurface =>
    Color.alphaBlend(blue.withValues(alpha: .07), const Color(0xff0b0c12));

/// Black or white, whichever is easier to read on [back].
Color textOn(Color back) => back.computeLuminance() < .18 ? Colors.white : ink;

/// The colored mark in front of a row.
class SettingsIcon extends StatelessWidget {
  const SettingsIcon(this.icon, {super.key, this.tint = 0, this.color});
  final IconData icon;

  /// The place of the color between the two colors of the theme.
  final double tint;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    followTheme(context);
    final ground = color ?? Color.lerp(blue, pink, tint)!;
    return Container(
      width: 36,
      height: 36,
      decoration: BoxDecoration(
        color: ground,
        borderRadius: BorderRadius.circular(DockRadius.inset),
      ),
      child: Icon(icon, size: 21, color: textOn(ground)),
    );
  }
}

/// A row that opens a page and shows what is chosen there.
class SettingsRow extends StatelessWidget {
  const SettingsRow({
    super.key,
    required this.icon,
    required this.title,
    required this.onTap,
    this.value = '',
    this.attention = false,
    this.leaves = false,
    this.tint = 0,
  });
  final IconData icon;
  final String title, value;
  final VoidCallback onTap;

  /// Opens another app.
  final bool leaves;

  /// Something here waits for the person.
  final bool attention;

  /// The place of the icon's color between the two colors of the theme.
  final double tint;

  @override
  Widget build(BuildContext context) {
    return MergeSemantics(
      child: Semantics(
        button: true,
        child: InkWell(
          onTap: onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 56),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 8, 10, 8),
              child: Row(
                children: [
                  SettingsIcon(icon, tint: tint),
                  const SizedBox(width: 16),
                  Expanded(
                    child: Wrap(
                      alignment: WrapAlignment.spaceBetween,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      spacing: 12,
                      children: [
                        Text(title, style: const TextStyle(fontSize: 16)),
                        if (value.isNotEmpty)
                          attention
                              ? Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 3,
                                  ),
                                  decoration: BoxDecoration(
                                    color: blue,
                                    borderRadius: BorderRadius.circular(
                                      DockRadius.small,
                                    ),
                                  ),
                                  child: Text(
                                    value,
                                    style: TextStyle(
                                      color: textOn(blue),
                                      fontSize: 13,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                )
                              : Text(
                                  value,
                                  style: const TextStyle(color: muted),
                                ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 6),
                  Icon(
                    leaves ? Icons.open_in_new : Icons.chevron_right,
                    color: muted,
                    size: leaves ? 20 : 22,
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// A switch with a sentence only where the name does not say enough.
class SettingsSwitch extends StatelessWidget {
  const SettingsSwitch({
    super.key,
    this.icon,
    required this.title,
    required this.subtitle,
    required this.value,
    required this.onChanged,
  });
  final Widget? icon;
  final String title, subtitle;
  final bool value;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) => SwitchListTile(
    contentPadding: const EdgeInsets.fromLTRB(14, 6, 12, 6),
    horizontalTitleGap: 16,
    secondary: icon,
    title: Text(title),
    subtitle: Text(subtitle, style: const TextStyle(color: muted)),
    value: value,
    onChanged: onChanged,
  );
}

/// One page of the settings. [children] is asked again when the app changes.
class SettingsSubpage extends StatefulWidget {
  const SettingsSubpage({
    super.key,
    required this.client,
    required this.title,
    required this.children,
  });
  final DockClient client;
  final String title;

  /// Gets a function that runs a change and shows its result on the page.
  final List<Widget> Function(void Function(Future<String?> Function()) run)
  children;

  @override
  State<SettingsSubpage> createState() => _SettingsSubpageState();
}

class _SettingsSubpageState extends State<SettingsSubpage> {
  bool _busy = false;
  String _message = '';

  Future<void> _run(Future<String?> Function() change) async {
    if (_busy) return;
    _busy = true;
    setState(() => _message = '');
    try {
      final next = await change();
      if (mounted) setState(() => _message = next ?? '');
    } catch (e) {
      if (mounted) {
        setState(
          () => _message = e is PlatformException
              ? e.message ?? 'This action is unavailable.'
              : e.toString().replaceFirst('Bad state: ', ''),
        );
      }
    } finally {
      _busy = false;
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(widget.title)),
    body: SafeArea(
      child: ListenableBuilder(
        listenable: Listenable.merge([
          widget.client,
          widget.client.appearanceSignal,
        ]),
        builder: (context, _) => ListView(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
          children: [
            ...widget.children(_run),
            if (_message.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(8, 16, 8, 0),
                child: Semantics(
                  liveRegion: true,
                  child: Text(_message, style: TextStyle(color: pink)),
                ),
              ),
          ],
        ),
      ),
    ),
  );
}
