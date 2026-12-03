import { DatabaseSync } from 'node:sqlite';
import { app, safeStorage } from 'electron';
import path from 'path';
import { BrowserSettings, Workspace } from '../shared/types';

export class VadakDatabase {
  private db: DatabaseSync;

  constructor() {
    const dbPath = path.join(app.getPath('userData'), 'vadak-core.sqlite');
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.initSchema();
  }

  private initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        icon TEXT NOT NULL,
        accentColor TEXT NOT NULL,
        wallpaper TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        visitedAt INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS kv_store (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS secure_secrets (
        key TEXT PRIMARY KEY,
        cipher BLOB NOT NULL
      );
    `);

    const count = this.db.prepare('SELECT COUNT(*) as c FROM workspaces').get() as { c: number };
    if (count.c === 0) {
      const defaults: Workspace[] = [
        { id: 'ws-personal', name: 'Personal', icon: 'Compass', accentColor: '#6366f1', wallpaper: 'aurora' },
        { id: 'ws-work', name: 'Work', icon: 'Briefcase', accentColor: '#0ea5e9', wallpaper: 'obsidian' },
        { id: 'ws-research', name: 'Research', icon: 'BookOpen', accentColor: '#10b981', wallpaper: 'emerald' },
        { id: 'ws-gaming', name: 'Gaming', icon: 'Gamepad2', accentColor: '#f43f5e', wallpaper: 'crimson' }
      ];
      const insert = this.db.prepare(
        'INSERT INTO workspaces (id, name, icon, accentColor, wallpaper) VALUES (?, ?, ?, ?, ?)'
      );
      defaults.forEach((w) => insert.run(w.id, w.name, w.icon, w.accentColor, w.wallpaper));
    }
  }

  getWorkspaces(): Workspace[] {
    return this.db.prepare('SELECT * FROM workspaces').all() as unknown as Workspace[];
  }

  addHistory(url: string, title: string) {
    if (!url.startsWith('http')) return;
    this.db.prepare('INSERT INTO history (url, title, visitedAt) VALUES (?, ?, ?)').run(url, title, Date.now());
  }

  getHistory(limit = 100) {
    return this.db.prepare('SELECT * FROM history ORDER BY visitedAt DESC LIMIT ?').all(limit);
  }

  clearHistory() {
    this.db.prepare('DELETE FROM history').run();
  }

  getSettings(): BrowserSettings {
    const row = this.db.prepare("SELECT value FROM kv_store WHERE key = 'settings'").get() as { value: string } | undefined;
    const defaults: BrowserSettings = {
      theme: 'dark',
      accentColor: '#6366f1',
      sidebarPosition: 'left',
      searchEngine: 'google',
      blockTrackers: true,
      httpsOnly: true,
      tabSuspendMinutes: 15,
      focusModeEnabled: false,
      blockedDomains: ['youtube.com', 'reddit.com', 'x.com'],
      weatherCity: 'Gurugram'
    };
    return row ? { ...defaults, ...JSON.parse(row.value) } : defaults;
  }

  saveSettings(settings: BrowserSettings) {
    this.db.prepare("INSERT OR REPLACE INTO kv_store (key, value) VALUES ('settings', ?)").run(JSON.stringify(settings));
  }

  setSecret(key: string, plaintext: string) {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('OS secure encryption storage is unavailable.');
    }
    const cipher = safeStorage.encryptString(plaintext);
    this.db.prepare('INSERT OR REPLACE INTO secure_secrets (key, cipher) VALUES (?, ?)').run(key, cipher);
  }

  getSecret(key: string): string | null {
    const row = this.db.prepare('SELECT cipher FROM secure_secrets WHERE key = ?').get(key) as { cipher: Uint8Array } | undefined;
    if (!row || !safeStorage.isEncryptionAvailable()) return null;
    return safeStorage.decryptString(Buffer.from(row.cipher));
  }
}
