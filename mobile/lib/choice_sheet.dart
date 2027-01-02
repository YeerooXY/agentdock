import 'package:flutter/material.dart';

/// Offers a few values in a sheet. Returns the chosen one, or null when the
/// sheet was closed or the value is the same as before.
Future<T?> chooseOne<T>(
  BuildContext context, {
  required List<T> options,
  required T value,
  required String Function(T) words,
  String Function(T)? detail,
  Widget Function(T)? mark,
}) async {
  final chosen = await showModalBottomSheet<T>(
    context: context,
    useSafeArea: true,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (context) => SingleChildScrollView(
      padding: const EdgeInsets.only(bottom: 8),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (final option in options)
            ListTile(
              minTileHeight: 52,
              leading: mark?.call(option),
              title: Text(words(option)),
              subtitle: detail == null || detail(option).isEmpty ? null : Text(detail(option)),
              selected: option == value,
              trailing: option == value ? const Icon(Icons.check) : null,
              onTap: () => Navigator.pop(context, option),
            ),
        ],
      ),
    ),
  );
  return chosen == value ? null : chosen;
}
