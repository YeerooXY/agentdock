// The sky Paddock shares with FamilyHub, and Paddock's own Christmas sky that
// takes its place. Panel placement and settings remain owned by Paddock.
import { mountSky as mountShared, refreshSky as refreshShared, setSkyLevel as setSharedLevel } from '../vendor/paddock-effects/index.mjs';

let festive = null, loading = null, look = [2, true];
const moving = () => [look[0], look[1] && document.body.dataset.windowIdle !== 'true'];
const christmas = () => document.body.dataset.festive === 'on' || !!document.querySelector('[data-frame=christmas]');

// The Christmas sky is loaded when something shows it for the first time.
const watcher = new MutationObserver(loadFestive);
watcher.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['data-frame', 'data-festive'] });
function loadFestive() {
  if (loading || !christmas()) return;
  loading = import('./festive-sky.js').then(module => {
    watcher.disconnect(); festive = module;
    festive.setFestiveLevel(...moving()); festive.watchFestiveSky(refreshShared);
    for (const sky of document.querySelectorAll('.panel-sky')) festive.mountFestiveSky(sky.parentElement);
  }).catch(() => { loading = null; });
}

export function mountSky(host, slot) {
  const canvas = mountShared(host, slot);
  festive?.mountFestiveSky(host); loadFestive();
  return canvas;
}
export function refreshSky() { refreshShared(); festive?.refreshFestiveSky(); }
export function setSkyLevel(level, motion = true) { look = [level, motion]; showLook(); }
function showLook() {
  setSharedLevel(...moving()); festive?.setFestiveLevel(...moving());
}
// The stars stand still while another window has the focus, like the lighting. Both skies draw all the time otherwise.
new MutationObserver(showLook).observe(document.body, { attributes: true, attributeFilter: ['data-window-idle'] });
