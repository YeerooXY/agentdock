import { escapeHtml } from './html-escape.js';

export function pictureMarkup(picture, folderIcon) {
  return picture ? `<img src="${escapeHtml(picture)}" alt="">` : folderIcon;
}

export async function readProjectPicture(file) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPEG, or WebP picture.');
  if (file.size > 10 * 1024 * 1024) throw new Error('Choose a picture up to 10 MB.');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const side = Math.min(bitmap.width, bitmap.height);
    canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 128, 128);
    return canvas.toDataURL('image/png');
  } catch {
    throw new Error('This picture could not be opened. Choose another file.');
  } finally {
    bitmap?.close();
  }
}
