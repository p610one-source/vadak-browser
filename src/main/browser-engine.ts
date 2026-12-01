import { BaseWindow, WebContentsView, session } from 'electron';
import { TabItem } from '../shared/types';
import { VadakDatabase } from './database';
import { PrivacyShield } from './privacy-shield';

interface ManagedTab {
  meta: TabItem;
  view: WebContentsView | null;
  lastActiveAt: number;
}

export class BrowserEngine {
  private win: BaseWindow;
  private shellView: WebContentsView;
  private tabs = new Map<string, ManagedTab>();
  private activeTabId: string | null = null;
  private secondaryDualTabId: string | null = null;
  private sidebarWidth = 260;
  private topBarHeight = 52;
  private aiSidebarWidth = 0;

  constructor(
    win: BaseWindow,
    shellView: WebContentsView,
    private db: VadakDatabase,
    private shield: PrivacyShield
  ) {
    this.win = win;
    this.shellView = shellView;
    this.shield.attachToSession(session.defaultSession, db);

    this.win.on('resize', () => this.layoutViews());
    setInterval(() => this.suspendInactiveTabs(), 60_000);
  }

  setLayoutMetrics(metrics: { sidebarWidth?: number; aiSidebarWidth?: number }) {
    if (metrics.sidebarWidth !== undefined) this.sidebarWidth = metrics.sidebarWidth;
    if (metrics.aiSidebarWidth !== undefined) this.aiSidebarWidth = metrics.aiSidebarWidth;
    this.layoutViews();
  }

  createTab(workspaceId: string, url = 'vadak://home', isPrivate = false): TabItem {
    const id = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const meta: TabItem = {
      id,
      workspaceId,
      title: url === 'vadak://home' ? 'VADAK Home' : 'Loading...',
      url,
      isPinned: false,
      isSuspended: false,
      isPrivate,
      isLoading: url !== 'vadak://home',
      canGoBack: false,
      canGoForward: false,
      isSecure: url.startsWith('https://') || url.startsWith('vadak://')
    };

    const managed: ManagedTab = { meta, view: null, lastActiveAt: Date.now() };
    this.tabs.set(id, managed);

    if (!url.startsWith('vadak://')) {
      this.attachWebView(managed, url);
    }

    this.activateTab(id);
    return meta;
  }

  private attachWebView(managed: ManagedTab, url: string) {
    const partition = managed.meta.isPrivate ? `private-${managed.meta.id}` : 'persist:vadak-main';
    const ses = session.fromPartition(partition);
    this.shield.attachToSession(ses, this.db);

    const view = new WebContentsView({
      webPreferences: {
        session: ses,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false
      }
    });

    const wc = view.webContents;

    wc.setWindowOpenHandler(({ url: targetUrl }) => {
      this.createTab(managed.meta.workspaceId, targetUrl, managed.meta.isPrivate);
      return { action: 'deny' };
    });

    wc.on('did-start-loading', () => {
      managed.meta.isLoading = true;
      this.broadcastState();
    });

    wc.on('did-stop-loading', () => {
      managed.meta.isLoading = false;
      managed.meta.title = wc.getTitle() || managed.meta.url;
      managed.meta.canGoBack = wc.navigationHistory.canGoBack();
      managed.meta.canGoForward = wc.navigationHistory.canGoForward();
      if (!managed.meta.isPrivate) {
        this.db.addHistory(managed.meta.url, managed.meta.title);
      }
      this.broadcastState();
    });

    wc.on('did-navigate', (_e, newUrl) => {
      managed.meta.url = newUrl;
      managed.meta.isSecure = newUrl.startsWith('https://');
      this.broadcastState();
    });

    wc.on('page-favicon-updated', (_e, favicons) => {
      if (favicons.length > 0) {
        managed.meta.favicon = favicons[0];
        this.broadcastState();
      }
    });

    managed.view = view;
    managed.meta.isSuspended = false;
    wc.loadURL(url).catch(() => {});
  }

  activateTab(id: string) {
    const target = this.tabs.get(id);
    if (!target) return;

    for (const tab of this.tabs.values()) {
      if (tab.view && tab.meta.id !== this.secondaryDualTabId) {
        this.win.contentView.removeChildView(tab.view);
      }
    }

    this.activeTabId = id;
    target.lastActiveAt = Date.now();

    if (target.meta.isSuspended && !target.meta.url.startsWith('vadak://')) {
      this.attachWebView(target, target.meta.url);
    }

    if (target.view && !target.meta.url.startsWith('vadak://')) {
      this.win.contentView.addChildView(target.view);
    }

    this.layoutViews();
    this.broadcastState();
  }

  toggleDualView(secondaryTabId: string | null) {
    if (this.secondaryDualTabId) {
      const prev = this.tabs.get(this.secondaryDualTabId);
      if (prev?.view) this.win.contentView.removeChildView(prev.view);
    }
    this.secondaryDualTabId = secondaryTabId;
    if (secondaryTabId) {
      const sec = this.tabs.get(secondaryTabId);
      if (sec?.view) this.win.contentView.addChildView(sec.view);
    }
    this.layoutViews();
    this.broadcastState();
  }

  navigate(id: string, input: string) {
    const managed = this.tabs.get(id);
    if (!managed) return;

    const resolvedUrl = this.resolveOmniboxInput(input);
    managed.meta.url = resolvedUrl;

    if (resolvedUrl.startsWith('vadak://')) {
      if (managed.view) {
        this.win.contentView.removeChildView(managed.view);
        managed.view.webContents.close();
        managed.view = null;
      }
      managed.meta.title = 'VADAK Home';
      this.broadcastState();
      return;
    }

    if (!managed.view) {
      this.attachWebView(managed, resolvedUrl);
      if (this.activeTabId === id && managed.view) {
        this.win.contentView.addChildView(managed.view);
        this.layoutViews();
      }
    } else {
      managed.view.webContents.loadURL(resolvedUrl).catch(() => {});
    }
  }

  private resolveOmniboxInput(raw: string): string {
    const trimmed = raw.trim();
    if (trimmed.startsWith('vadak://') || /^https?:\/\//i.test(trimmed)) return trimmed;
    if (/^[a-zA-Z0-9-]+(\.[a-zA-Z]{2,})+(\/.*)?$/.test(trimmed)) return `https://${trimmed}`;

    const engine = this.db.getSettings().searchEngine;
    const encoded = encodeURIComponent(trimmed);
    const engines: Record<string, string> = {
      google: `https://www.google.com/search?q=${encoded}`,
      duckduckgo: `https://duckduckgo.com/?q=${encoded}`,
      brave: `https://search.brave.com/search?q=${encoded}`,
      perplexity: `https://www.perplexity.ai/search?q=${encoded}`
    };
    return engines[engine] || engines.google;
  }

  goBack(id: string) {
    this.tabs.get(id)?.view?.webContents.navigationHistory.goBack();
  }

  goForward(id: string) {
    this.tabs.get(id)?.view?.webContents.navigationHistory.goForward();
  }

  reload(id: string) {
    this.tabs.get(id)?.view?.webContents.reload();
  }

  closeTab(id: string) {
    const managed = this.tabs.get(id);
    if (!managed) return;
    if (managed.view) {
      this.win.contentView.removeChildView(managed.view);
      managed.view.webContents.close();
    }
    this.tabs.delete(id);

    if (this.activeTabId === id) {
      const remaining = Array.from(this.tabs.keys());
      if (remaining.length > 0) {
        this.activateTab(remaining[remaining.length - 1]);
      } else {
        this.createTab('ws-personal', 'vadak://home');
      }
    }
    this.broadcastState();
  }

  async extractActivePageText(): Promise<{ title: string; url: string; content: string }> {
    if (!this.activeTabId) return { title: '', url: '', content: '' };
    const active = this.tabs.get(this.activeTabId);
    if (!active || !active.view) {
      return { title: active?.meta.title || 'VADAK Home', url: active?.meta.url || '', content: '' };
    }
    const text = await active.view.webContents.executeJavaScript(
      `document.body ? document.body.innerText.slice(0, 18000) : ''`,
      true
    );
    return { title: active.meta.title, url: active.meta.url, content: text };
  }

  private suspendInactiveTabs() {
    const suspendMs = this.db.getSettings().tabSuspendMinutes * 60_000;
    if (suspendMs <= 0) return;

    const now = Date.now();
    for (const [id, tab] of this.tabs.entries()) {
      if (
        id !== this.activeTabId &&
        id !== this.secondaryDualTabId &&
        !tab.meta.isPinned &&
        tab.view &&
        now - tab.lastActiveAt > suspendMs
      ) {
        this.win.contentView.removeChildView(tab.view);
        tab.view.webContents.close();
        tab.view = null;
        tab.meta.isSuspended = true;
      }
    }
    this.broadcastState();
  }

  layoutViews() {
    const [width, height] = this.win.getContentSize();
    this.shellView.setBounds({ x: 0, y: 0, width, height });

    const contentX = this.sidebarWidth;
    const contentY = this.topBarHeight;
    const contentW = Math.max(0, width - this.sidebarWidth - this.aiSidebarWidth);
    const contentH = Math.max(0, height - this.topBarHeight);

    const active = this.activeTabId ? this.tabs.get(this.activeTabId) : null;
    const secondary = this.secondaryDualTabId ? this.tabs.get(this.secondaryDualTabId) : null;

    if (active?.view && !active.meta.url.startsWith('vadak://')) {
      if (secondary?.view) {
        const halfW = Math.floor(contentW / 2) - 2;
        active.view.setBounds({ x: contentX, y: contentY, width: halfW, height: contentH });
        secondary.view.setBounds({ x: contentX + halfW + 4, y: contentY, width: halfW, height: contentH });
      } else {
        active.view.setBounds({ x: contentX, y: contentY, width: contentW, height: contentH });
      }
    }
  }

  private broadcastState() {
    this.shellView.webContents.send('browser:state-updated', {
      tabs: Array.from(this.tabs.values()).map((t) => t.meta),
      activeTabId: this.activeTabId,
      secondaryDualTabId: this.secondaryDualTabId,
      blockedTrackersCount: this.shield.getBlockedCount()
    });
  }
}
