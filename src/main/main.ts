import { app, BaseWindow, WebContentsView, ipcMain } from 'electron';
import path from 'path';
import { VadakDatabase } from './database';
import { PrivacyShield } from './privacy-shield';
import { BrowserEngine } from './browser-engine';
import { VadakAiService } from './ai-service';

let mainWindow: BaseWindow | null = null;

app.whenReady().then(() => {
  const db = new VadakDatabase();
  const shield = new PrivacyShield();
  const aiService = new VadakAiService(db);

  mainWindow = new BaseWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#09090b'
  });

  const shellView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.contentView.addChildView(shellView);

  if (process.env.VITE_DEV_SERVER_URL) {
    shellView.webContents.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    shellView.webContents.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  const engine = new BrowserEngine(mainWindow, shellView, db, shield);
  engine.createTab('ws-personal', 'vadak://home');

  ipcMain.handle('tabs:create', (_e, wsId: string, url?: string, isPrivate?: boolean) =>
    engine.createTab(wsId, url, isPrivate)
  );
  ipcMain.handle('tabs:activate', (_e, id: string) => engine.activateTab(id));
  ipcMain.handle('tabs:navigate', (_e, id: string, url: string) => engine.navigate(id, url));
  ipcMain.handle('tabs:back', (_e, id: string) => engine.goBack(id));
  ipcMain.handle('tabs:forward', (_e, id: string) => engine.goForward(id));
  ipcMain.handle('tabs:reload', (_e, id: string) => engine.reload(id));
  ipcMain.handle('tabs:close', (_e, id: string) => engine.closeTab(id));
  ipcMain.handle('tabs:dual-view', (_e, id: string | null) => engine.toggleDualView(id));
  ipcMain.handle('layout:metrics', (_e, metrics) => engine.setLayoutMetrics(metrics));

  ipcMain.handle('workspaces:list', () => db.getWorkspaces());
  ipcMain.handle('settings:get', () => db.getSettings());
  ipcMain.handle('settings:save', (_e, s) => db.saveSettings(s));
  ipcMain.handle('history:list', () => db.getHistory());
  ipcMain.handle('history:clear', () => db.clearHistory());

  ipcMain.handle('ai:get-config', () => aiService.getConfig());
  ipcMain.handle('ai:save-config', (_e, cfg) => aiService.saveConfig(cfg));
  ipcMain.handle('ai:page-context', () => engine.extractActivePageText());
  ipcMain.on('ai:stream-chat', (e, { requestId, messages }) => {
    aiService.streamChat(e.sender, requestId, messages);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
