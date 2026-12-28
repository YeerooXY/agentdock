'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const MAX_IMAGE = 4 * 1024 * 1024, KEEP_BYTES = 256 * 1024 * 1024, KEEP_FILES = 1000;
const OWN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(?:png|jpg)$/;
function imageType(bytes) {
  if (bytes.length >= 33 && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
      bytes.toString('ascii', 12, 16) === 'IHDR' && bytes.readUInt32BE(16) > 0 &&
      bytes.readUInt32BE(20) > 0 && bytes.readUInt32BE(16) <= 8192 && bytes.readUInt32BE(20) <= 8192) return '.png';
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes.at(-2) === 255 && bytes.at(-1) === 217) return '.jpg';
  throw new Error('Choose a PNG or JPEG image.');
}
/** Removes the oldest pictures of a project once there are too many. Only Paddock's own files count, and never the new one. */
async function makeRoom(folder, added, { bytes = KEEP_BYTES, files = KEEP_FILES } = {}) {
  const kept = [];
  for (const name of await fs.readdir(folder)) {
    const file = path.join(folder, name), stat = OWN.test(name) ? await fs.lstat(file).catch(() => null) : null;
    if (stat?.isFile()) kept.push({ file, size: stat.size, time: file === added ? Infinity : stat.mtimeMs });
  }
  kept.sort((a, b) => b.time - a.time);
  let used = 0;
  for (const [index, { file, size }] of kept.entries()) {
    used += size;
    if (index && (index >= files || used > bytes)) await fs.unlink(file).catch(() => {});
  }
}
class MobileAttachments {
  uploaded = new WeakMap();

  async forPlan(client, session, text) {
    const uploads = this.uploaded.get(client.device || client);
    const images = [];
    for (const match of text.matchAll(/^Inspect the attached image file: (.+)$/gm)) {
      const file = match[1];
      const upload = uploads?.get(file);
      if (upload?.session !== session || upload.launchId !== session.launchId) continue;
      if (images.includes(file)) continue;
      if (images.length === 10) throw new Error('Use up to 10 attached images.');
      const stat = await fs.lstat(file).catch(() => null);
      if (!stat?.isFile() || await fs.realpath(file).catch(() => null) !== file) throw new Error('An attached image moved or was deleted. Choose it again.');
      images.push(file);
    }
    return images;
  }

  begin(client, session, size) {
    if (client.uploadFinishing) throw new Error('Wait for the image transfer to finish.');
    if (!session?.alive || session.remote || !Number.isSafeInteger(size) || size < 4 || size > MAX_IMAGE) throw new Error('Choose a local console and an image up to 4 MB.');
    const upload = { id: randomUUID(), session, launchId: session.launchId, size, bytes: 0, chunks: [], expires: Date.now() + 120000 };
    client.upload = upload;
    return { uploadId: upload.id };
  }
  current(client, payload) {
    const upload = client.upload;
    if (!upload || upload.id !== payload.uploadId || upload.expires < Date.now() ||
        client.selected !== upload.session.id || upload.launchId !== upload.session.launchId || !upload.session.alive || upload.session.dismissed) {
      delete client.upload; throw new Error('Attachment expired or console changed. Choose the image again.');
    }
    return upload;
  }
  chunk(client, payload) {
    const upload = this.current(client, payload);
    if (payload.offset !== upload.bytes || typeof payload.data !== 'string' || payload.data.length > 44000 ||
        !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(payload.data)) throw new Error('Invalid image chunk.');
    const bytes = Buffer.from(payload.data, 'base64');
    if (!bytes.length || upload.bytes + bytes.length > upload.size) throw new Error('Image is too large.');
    upload.chunks.push(bytes); upload.bytes += bytes.length;
    return true;
  }
  async finish(client, payload, authorized) {
    if (client.uploadFinishing) throw new Error('Wait for the image transfer to finish.');
    const upload = this.current(client, payload);
    if (upload.bytes !== upload.size) throw new Error('Image transfer is incomplete.');
    delete client.upload;
    client.uploadFinishing = true;
    try { return await this.save(client, upload, authorized); }
    finally { client.uploadFinishing = false; }
  }
  async save(client, upload, authorized) {
    const bytes = Buffer.concat(upload.chunks), ext = imageType(bytes);
    const base = await fs.realpath(upload.session.cwd);
    let folder = base;
    for (const name of ['.agentdock', 'mobile-attachments']) {
      folder = path.join(folder, name);
      await fs.mkdir(folder).catch(error => { if (error.code !== 'EEXIST') throw error; });
      const stat = await fs.lstat(folder);
      if (!stat.isDirectory() || stat.isSymbolicLink() || await fs.realpath(folder) !== folder) throw new Error('The attachment folder must not be linked.');
    }
    const current = () => authorized() && client.selected === upload.session.id && upload.launchId === upload.session.launchId && upload.session.alive && !upload.session.dismissed;
    if (!current()) throw new Error('Connection or console changed.');
    const file = path.join(folder, randomUUID() + ext);
    await fs.writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
    if (!current()) {
      await fs.unlink(file); throw new Error('Connection or console changed.');
    }
    await makeRoom(folder, file).catch(() => {});
    const owner = client.device || client;
    const uploads = this.uploaded.get(owner) || new Map();
    uploads.set(file, { session: upload.session, launchId: upload.launchId });
    if (uploads.size > 128) uploads.delete(uploads.keys().next().value);
    this.uploaded.set(owner, uploads);
    return { path: file, size: bytes.length };
  }
}
module.exports = { MobileAttachments, imageType, makeRoom, MAX_IMAGE };
