import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../dock_client.dart';
import '../../dock_style.dart';
import 'attachment_controller.dart';
import 'project_choice.dart';

/// What the phone cuts from a photo: the square picture of a project or the
/// image behind its row. The sizes match electron/projects.cjs.
enum LookPart {
  picture('picture', 'Picture', 128, 128),
  banner('banner', 'Row image', 960, 180);

  final String field, label;
  final int width, height;
  const LookPart(this.field, this.label, this.width, this.height);
}

/// Opens the sheet that changes how a project looks in the lists.
Future<void> showProjectLook(
  BuildContext context,
  DockClient client,
  ProjectChoice project, {
  VoidCallback? onChanged,
}) => showModalBottomSheet<void>(
  context: context,
  showDragHandle: true,
  isScrollControlled: true,
  useSafeArea: true,
  builder: (_) =>
      ProjectLookSheet(client: client, project: project, onChanged: onChanged),
);

class ProjectLookSheet extends StatefulWidget {
  final DockClient client;
  final ProjectChoice project;
  final VoidCallback? onChanged;
  const ProjectLookSheet({
    super.key,
    required this.client,
    required this.project,
    this.onChanged,
  });

  @override
  State<ProjectLookSheet> createState() => _ProjectLookSheetState();
}

class _ProjectLookSheetState extends State<ProjectLookSheet> {
  static const media = AttachmentController.media;
  ProjectChoice get project => widget.project;
  late final pc = widget.client.activePC;
  LookPart? busy;
  String error = '';

  Uint8List? _image(LookPart part) =>
      part == LookPart.picture ? project.picture : project.banner;

  /// The photo picker sends the app to the background, and it connects again.
  Future<void> _connected() async {
    final client = widget.client;
    for (var i = 0; i < 40 && !(client.foreground && client.connected); i++) {
      await Future<void>.delayed(const Duration(milliseconds: 250));
    }
    if (client.activePC != pc) throw StateError('The PC changed. Open the project again.');
  }

  Future<void> _change(LookPart part, Future<Uint8List?> Function() read) async {
    if (busy != null) return;
    setState(() {
      busy = part;
      error = '';
    });
    try {
      final bytes = await read();
      if (bytes == null) return;
      await _connected();
      final type = part == LookPart.picture ? 'png' : 'jpeg';
      await widget.client.request('projects.look', {
        'id': project.id,
        part.field: bytes.isEmpty
            ? ''
            : 'data:image/$type;base64,${base64Encode(bytes)}',
      });
      final shown = bytes.isEmpty ? null : bytes;
      if (part == LookPart.picture) {
        project.picture = shown;
      } else {
        project.banner = shown;
      }
      widget.onChanged?.call();
    } on PlatformException catch (problem) {
      error = problem.message ?? 'This image could not be opened. Choose another one.';
    } catch (_) {
      error = 'Could not save the image. Check the connection and try again.';
    } finally {
      if (mounted) setState(() => busy = null);
    }
  }

  Future<Uint8List?> _pick(LookPart part) async {
    final uri = (await media.invokeListMethod<String>('pickMany', {
      'one': true,
    }))?.firstOrNull;
    if (uri == null) return null;
    final whole = await media.invokeMethod<Uint8List>('cropImage', {'uri': uri});
    if (whole == null || !mounted) return null;
    final place = await Navigator.push<Alignment>(
      context,
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (_) => CropPage(image: whole, part: part),
      ),
    );
    if (place == null) return null;
    return media.invokeMethod<Uint8List>('cropImage', {
      'uri': uri,
      'width': part.width,
      'height': part.height,
      'x': (place.x + 1) / 2,
      'y': (place.y + 1) / 2,
      'picture': part == LookPart.picture,
    });
  }

  @override
  Widget build(BuildContext context) => SafeArea(
    child: SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ProjectRow(project: project),
          const SizedBox(height: 16),
          for (final part in LookPart.values) _part(part),
          if (error.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Semantics(
                liveRegion: true,
                child: Text(error, style: const TextStyle(color: Color(0xffffa7bc))),
              ),
            ),
        ],
      ),
    ),
  );

  Widget _part(LookPart part) => Row(
    children: [
      Expanded(
        child: ListTile(
          contentPadding: const EdgeInsets.symmetric(horizontal: 8),
          shape: dockShape(),
          leading: BusyIcon(
            part == LookPart.picture
                ? Icons.image_outlined
                : Icons.panorama_outlined,
            busy: busy == part,
          ),
          title: Text(part.label),
          onTap: () => _change(part, () => _pick(part)),
        ),
      ),
      if (_image(part) != null)
        IconButton(
          tooltip: 'Remove ${part.label.toLowerCase()}',
          onPressed: () => _change(part, () async => Uint8List(0)),
          icon: const Icon(Icons.delete_outline),
        ),
    ],
  );
}

/// Shows the part of a photo that will be kept. Dragging moves the photo.
class CropPage extends StatefulWidget {
  final Uint8List image;
  final LookPart part;
  const CropPage({super.key, required this.image, required this.part});

  @override
  State<CropPage> createState() => _CropPageState();
}

class _CropPageState extends State<CropPage> {
  Alignment place = Alignment.center;
  Size? size;
  late final photo = MemoryImage(widget.image);
  late final ImageStream stream = photo.resolve(ImageConfiguration.empty);
  late final listener = ImageStreamListener((info, _) {
    if (mounted) {
      setState(() => size = Size(info.image.width / 1, info.image.height / 1));
    }
    info.dispose();
  }, onError: (_, _) {});

  @override
  void initState() {
    super.initState();
    stream.addListener(listener);
  }

  @override
  void dispose() {
    stream.removeListener(listener);
    super.dispose();
  }

  void _drag(Offset delta, Size frame) {
    final photo = size;
    if (photo == null) return;
    final scaled = applyBoxFit(BoxFit.cover, photo, frame).source;
    final scale = frame.width / scaled.width;
    // How far the photo reaches past the frame on each axis.
    final room = Offset(
      photo.width * scale - frame.width,
      photo.height * scale - frame.height,
    );
    double move(double at, double by, double room) =>
        room < 1 ? 0 : (at - by * 2 / room).clamp(-1.0, 1.0);
    setState(
      () => place = Alignment(
        move(place.x, delta.dx, room.dx),
        move(place.y, delta.dy, room.dy),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Text(
        widget.part.label,
        style: const TextStyle(color: Colors.white),
      ),
      centerTitle: true,
    ),
    body: SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            Expanded(
              child: Center(
                child: ConstrainedBox(
                  constraints: BoxConstraints(
                    maxWidth: widget.part == LookPart.picture ? 280 : 560,
                  ),
                  child: AspectRatio(
                    aspectRatio: widget.part.width / widget.part.height,
                    child: LayoutBuilder(
                      builder: (context, box) => GestureDetector(
                        behavior: HitTestBehavior.opaque,
                        onPanUpdate: (drag) => _drag(drag.delta, box.biggest),
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(DockRadius.control),
                          child: Image(
                            image: photo,
                            fit: BoxFit.cover,
                            alignment: place,
                            semanticLabel: 'The part of the photo that is kept',
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
            const Text('Drag the photo to choose the part to show.', style: TextStyle(color: muted)),
            const SizedBox(height: 16),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: () => Navigator.pop(context, place),
                child: const Text('Save'),
              ),
            ),
          ],
        ),
      ),
    ),
  );
}
