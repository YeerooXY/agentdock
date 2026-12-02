'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function catalogueReferences(targets, root = path.join(os.homedir(), 'Projects', 'ui-catalogue')) {
  return targets.flatMap(target => target.references.map(({ id, pattern }) => {
    try {
      const directory = path.join(root, 'media', 'designs', id);
      if (fs.realpathSync(directory) !== path.join(fs.realpathSync(root), 'media', 'designs', id)) throw new Error();
      const metadata = JSON.parse(fs.readFileSync(path.join(directory, 'meta.json'), 'utf8'));
      const file = path.resolve(root, metadata.media.poster || metadata.media.file);
      const image = fs.realpathSync(file);
      if (metadata.id !== id || path.dirname(file) !== directory ||
          path.dirname(image) !== fs.realpathSync(directory) ||
          !/\.(?:webp|png|jpe?g)$/i.test(image) || !fs.statSync(image).isFile()) throw new Error();
      return { target: target.id, id, pattern, image, creator: metadata.creator?.name, source: metadata.source_url, poster: metadata.type === 'video' };
    } catch {
      throw new Error(`UI Catalogue reference ${id} for "${target.id}" has no readable local image. Restore the reference or choose another catalogue entry.`);
    }
  }));
}

function referenceFindings(references, supplied = []) {
  return references.filter(ref => !supplied.some(check => check?.target === ref.target &&
    check.id === ref.id && typeof check.observation === 'string' && check.observation.trim() &&
    typeof check.comparison === 'string' && check.comparison.trim())).map(ref => ({
    target: ref.target,
    severity: 'medium',
    issue: `Missing comparison against UI Catalogue reference ${ref.id}.`,
    fix: 'Describe a visible detail from the attached reference and compare it with the captured screen.'
  }));
}

module.exports = { catalogueReferences, referenceFindings };
