import { contextBridge, ipcRenderer } from 'electron';
import { BrowserSettings } from '../shared/types';

contextBridge.exposeInMainWorld('vadak', {
  createTab: (wsId: string, url?: string, isPrivate?: boolean) =>
    ipcRenderer.invoke('tabs:create', wsId, url, isPrivate),
  activateTab: (id: string) => ipcRenderer.invoke('tabs:activate', id),
  navigate: (id: string, url: string) => ipcRenderer.invoke('tabs:navigate', id, url),
  goBack: (id: string) => ipcRenderer.invoke('tabs:back', id),
  goForward: (id: string) => ipcRenderer.invoke('tabs:forward', id),
  reload: (id: string) => ipcRenderer.invoke('tabs:reload', id),
  closeTab: (id: string) => ipcRenderer.invoke('tabs:close', id),
  toggleDualView: (id: string | null) => ipcRenderer.invoke('tabs:dual-view', id),
  setLayoutMetrics: (metrics: { sidebarWidth?: number; aiSidebarWidth?: number }) =>
    ipcRenderer.invoke('layout:metrics', metrics),

  getWorkspaces: () => ipcRenderer.invoke('workspaces:list'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (s: BrowserSettings) => ipcRenderer.invoke('settings:save', s),
  getHistory: () => ipcRenderer.invoke('history:list'),
  clearHistory: () => ipcRenderer.invoke('history:clear'),

  getAiConfig: () => ipcRenderer.invoke('ai:get-config'),
  saveAiConfig: (cfg: unknown) => ipcRenderer.invoke('ai:save-config', cfg),
  getPageContext: () => ipcRenderer.invoke('ai:page-context'),
  streamAiChat: (requestId: string, messages: unknown[]) =>
    ipcRenderer.send('ai:stream-chat', { requestId, messages }),

  onStateUpdated: (cb: (state: unknown) => void) => {
    const listener = (_e: unknown, data: unknown) => cb(data);
    ipcRenderer.on('browser:state-updated', listener);
    return () => ipcRenderer.removeListener('browser:state-updated', listener);
  },
  onAiChunk: (cb: (data: { requestId: string; delta: string }) => void) => {
    const listener = (_e: unknown, data: { requestId: string; delta: string }) => cb(data);
    ipcRenderer.on('ai:stream-chunk', listener);
    return () => ipcRenderer.removeListener('ai:stream-chunk', listener);
  },
  onAiDone: (cb: (data: { requestId: string }) => void) => {
    const listener = (_e: unknown, data: { requestId: string }) => cb(data);
    ipcRenderer.on('ai:stream-done', listener);
    return () => ipcRenderer.removeListener('ai:stream-done', listener);
  },
  onAiError: (cb: (data: { requestId: string; error: string }) => void) => {
    const listener = (_e: unknown, data: { requestId: string; error: string }) => cb(data);
    ipcRenderer.on('ai:stream-error', listener);
    return () => ipcRenderer.removeListener('ai:stream-error', listener);
  }
});
