import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';

import '../../dock_client.dart';
import '../../dock_style.dart';

/// A picture an agent showed, read from the PC once and kept while the app runs.
class PreviewPicture extends StatefulWidget {
  const PreviewPicture({
    super.key,
    required this.client,
    required this.id,
    required this.label,
    this.small = false,
    this.fit = BoxFit.contain,
    this.alignment = Alignment.center,
  });

  final DockClient client;
  final String id;

  /// Read aloud. Empty for a decorative thumbnail.
  final String label;
  final bool small;
  final BoxFit fit;

  /// Which part stays when the picture is cut to fit.
  final Alignment alignment;

  static final _loaded = <String, Uint8List>{};
  static void clearCache() => _loaded.clear();

  @override
  State<PreviewPicture> createState() => _PreviewPictureState();
}

class _PreviewPictureState extends State<PreviewPicture> {
  Uint8List? bytes;
  bool failed = false;
  int version = 0;

  String get key => '${widget.client.activePC}/${widget.id}/${widget.small}';

  @override
  void initState() {
    super.initState();
    unawaited(load());
  }

  @override
  void didUpdateWidget(PreviewPicture old) {
    super.didUpdateWidget(old);
    if (old.id != widget.id || old.small != widget.small) {
      bytes = null;
      unawaited(load());
    }
  }

  Future<void> load() async {
    final current = ++version, wanted = key;
    failed = false;
    final known = PreviewPicture._loaded[wanted];
    if (known != null) {
      bytes = known;
      return;
    }
    try {
      final value = await widget.client.request('images.preview', {
        'id': widget.id,
        'thumbnail': widget.small,
      });
      final read = base64Decode(
        ((value as Map)['image'] as String).split(',').last,
      );
      final cache = PreviewPicture._loaded;
      cache[wanted] = read;
      if (cache.length > 24) cache.remove(cache.keys.first);
      if (mounted && current == version) setState(() => bytes = read);
    } catch (_) {
      if (mounted && current == version) setState(() => failed = true);
    }
  }

  void retry() {
    setState(() => failed = false);
    unawaited(load());
  }

  @override
  Widget build(BuildContext context) {
    final read = bytes;
    if (read != null) {
      return Image.memory(
        read,
        fit: widget.fit,
        alignment: widget.alignment,
        gaplessPlayback: true,
        excludeFromSemantics: widget.label.isEmpty,
        semanticLabel: widget.label.isEmpty ? null : widget.label,
      );
    }
    if (widget.small) {
      return failed
          ? const Icon(Icons.broken_image_outlined, size: 20, color: muted)
          : const SizedBox.shrink();
    }
    return Center(
      child: failed
          ? Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Text(
                  'Picture unavailable',
                  style: TextStyle(color: muted),
                ),
                TextButton(onPressed: retry, child: const Text('Load again')),
              ],
            )
          : const CircularProgressIndicator(),
    );
  }
}
