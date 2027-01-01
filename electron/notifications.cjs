'use strict';

function isForeground(window) {
  return !!(window && !window.isDestroyed?.() && window.isFocused?.() &&
    window.isVisible?.() !== false && window.isMinimized?.() !== true);
}

// Windows keeps a notification in its notification centre long after the banner is gone. A click there reaches
// Paddock only while it holds the notice, so a notice stays here until it is opened or dismissed, or until its console
// is seen. Each console has one at most, like on the phone. The balloon clicks of the tray take the same way.
class DockNotifications {
  constructor({ Notification, getTray, getWindow, reveal, icon }) {
    Object.assign(this, { Notification, getTray, getWindow, reveal, icon });
    this.live = new Map(); this.balloonClick = null;
    // Windows can still show one from before a crash. Its chat is unknown.
    Notification?.handleActivation?.(() => this.reveal());
  }
  /** Takes the notice of a console or task out of the notification centre, or all of them. */
  clear(key) {
    for (const id of key ? [key] : [...this.live.keys()]) { const notice = this.live.get(id); this.live.delete(id); notice?.close(); }
  }
  async open(item) {
    const window = this.getWindow();
    if (!window || window.isDestroyed()) return;
    await this.reveal();
    if (window.isDestroyed()) return;
    window.webContents.send('dock:notice', item);
  }
  show(item) {
    if (isForeground(this.getWindow())) return;
    const key = String(item.sessionId || item.taskId || item.id).slice(0, 64), forget = notice => { if (this.live.get(key) === notice) this.live.delete(key); };
    const activate = () => this.open(item).catch(() => this.reveal());
    const fallback = () => {
      if (isForeground(this.getWindow())) return;
      const tray = this.getTray();
      if (tray && process.platform === 'win32') {
        this.balloonClick = activate;
        tray.displayBalloon({ title: item.title, content: item.message || 'Ready for your review.', respectQuietTime: true });
      }
    };
    if (!this.Notification.isSupported()) { fallback(); return; }
    try {
      // Closing the older one later would take the new one with it: Windows knows both by the same id.
      this.clear(key);
      const notice = new this.Notification({ id: key, title: item.title, body: item.message || 'Ready for your review.', icon: this.icon });
      this.live.set(key, notice);
      notice.once('click', () => { forget(notice); return activate(); });
      notice.on('close', details => { if (details?.reason !== 'timedOut') forget(notice); });
      notice.once('failed', () => { forget(notice); fallback(); });
      notice.show();
      if (this.live.size > 64) this.clear(this.live.keys().next().value);
    } catch { fallback(); }
  }
}
module.exports = { DockNotifications, isForeground };
