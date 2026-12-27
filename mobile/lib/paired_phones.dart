import 'package:flutter/material.dart';

import 'dock_client.dart';
import 'dock_style.dart';

/// The other phones that may use the connected PC, each with a way to end that.
/// This phone's own access ends with "Forget computer".
class PairedPhones extends StatefulWidget {
  const PairedPhones({super.key, required this.client});
  final DockClient client;
  @override
  State<PairedPhones> createState() => _PairedPhonesState();
}

class _PairedPhonesState extends State<PairedPhones> {
  final heading = FocusNode(debugLabel: 'Phones with access');
  List<Map<String, dynamic>>? phones;
  String? removing;
  String error = '';

  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void dispose() {
    heading.dispose();
    super.dispose();
  }

  Future<void> load() async {
    try {
      final list = await widget.client.pairedPhones();
      if (mounted) setState(() => phones = list.where((x) => x['own'] != true).toList());
    } catch (e) {
      if (mounted) setState(() => error = '$e'.replaceFirst('Bad state: ', ''));
    }
  }

  Future<void> remove(Map<String, dynamic> phone) async {
    if (removing != null) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Remove ${phone['name']}?'),
        content: const Text(
          'It loses access to this PC at once. To use it again, pair it again.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Remove'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() {
      removing = phone['id'] as String;
      error = '';
    });
    try {
      await widget.client.removePhone(phone['id'] as String);
      if (mounted) {
        setState(() => phones?.remove(phone));
        // The pressed button is gone.
        heading.requestFocus();
      }
    } catch (e) {
      if (mounted) setState(() => error = '$e'.replaceFirst('Bad state: ', ''));
      await load();
    } finally {
      if (mounted) setState(() => removing = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final list = phones ?? const [];
    if (list.isEmpty && error.isEmpty && !heading.hasFocus) {
      return const SizedBox.shrink();
    }
    return Padding(
      padding: const EdgeInsets.only(top: 28),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Focus(
            focusNode: heading,
            child: Semantics(
              header: true,
              child: Text(
                'Other phones with access',
                style: TextStyle(
                  fontSize: 22,
                  color: pink,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ),
          const SizedBox(height: 8),
          if (list.isEmpty && error.isEmpty)
            const Text('None', style: TextStyle(color: muted, height: 1.5)),
          for (final phone in list)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: Icon(Icons.smartphone, color: blue),
              title: Text('${phone['name']}'),
              subtitle: Text(
                phone['connected'] == true ? 'Connected now' : 'Not connected',
              ),
              trailing: TextButton(
                onPressed: () => remove(phone),
                child: Text(
                  removing == phone['id'] ? 'Removing…' : 'Remove',
                  semanticsLabel: 'Remove ${phone['name']}',
                ),
              ),
            ),
          if (error.isNotEmpty)
            Semantics(
              liveRegion: true,
              child: Text(error, style: TextStyle(color: pink, height: 1.5)),
            ),
        ],
      ),
    );
  }
}
