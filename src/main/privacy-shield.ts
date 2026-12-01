import { Session } from 'electron';
import { VadakDatabase } from './database';

const TRACKER_HOSTS = new Set([
  'doubleclick.net',
  'google-analytics.com',
  'googletagmanager.com',
  'connect.facebook.net',
  'ads-twitter.com',
  'scorecardresearch.com',
  'criteo.com',
  'taboola.com',
  'outbrain.com',
  'hotjar.com',
  'mixpanel.com'
]);

export class PrivacyShield {
  private blockedCount = 0;

  attachToSession(ses: Session, db: VadakDatabase) {
    ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
      const settings = db.getSettings();
      let parsed: URL;
      try {
        parsed = new URL(details.url);
      } catch {
        return callback({});
      }

      const hostname = parsed.hostname.replace(/^www\./, '');

      if (settings.focusModeEnabled && details.resourceType === 'mainFrame') {
        if (settings.blockedDomains.some((d) => hostname === d || hostname.endsWith(`.${d}`))) {
          return callback({ cancel: true });
        }
      }

      if (settings.blockTrackers) {
        const isTracker = Array.from(TRACKER_HOSTS).some(
          (t) => hostname === t || hostname.endsWith(`.${t}`)
        );
        if (isTracker) {
          this.blockedCount++;
          return callback({ cancel: true });
        }
      }

      if (settings.httpsOnly && parsed.protocol === 'http:' && parsed.hostname !== 'localhost') {
        parsed.protocol = 'https:';
        return callback({ redirectURL: parsed.toString() });
      }

      callback({});
    });

    ses.setPermissionRequestHandler((_webContents, permission, callback) => {
      const safePermissions = new Set(['fullscreen', 'clipboard-sanitized-write']);
      callback(safePermissions.has(permission));
    });
  }

  getBlockedCount(): number {
    return this.blockedCount;
  }
}
