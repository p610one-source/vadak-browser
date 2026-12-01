export interface Workspace {
  id: string;
  name: string;
  icon: string;
  accentColor: string;
  wallpaper: string;
}

export interface TabItem {
  id: string;
  workspaceId: string;
  title: string;
  url: string;
  favicon?: string;
  isPinned: boolean;
  isSuspended: boolean;
  isPrivate: boolean;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  isSecure: boolean;
}

export interface BrowserSettings {
  theme: 'dark' | 'light' | 'nebula' | 'obsidian';
  accentColor: string;
  sidebarPosition: 'left' | 'right';
  searchEngine: 'google' | 'duckduckgo' | 'brave' | 'perplexity';
  blockTrackers: boolean;
  httpsOnly: boolean;
  tabSuspendMinutes: number;
  focusModeEnabled: boolean;
  blockedDomains: string[];
  weatherCity: string;
}
