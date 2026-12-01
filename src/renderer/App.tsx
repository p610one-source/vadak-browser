import React, { useEffect, useState } from 'react';
import {
  ArrowLeft, ArrowRight, RotateCw, Plus, X, Sparkles, ShieldCheck,
  Columns2, Search, Compass, Briefcase, BookOpen, Gamepad2, Send, Trash2, Settings, Home
} from 'lucide-react';
import { TabItem, Workspace } from '../shared/types';

declare global {
  interface Window {
    vadak: {
      createTab: (wsId: string, url?: string, isPrivate?: boolean) => Promise<TabItem>;
      activateTab: (id: string) => Promise<void>;
      navigate: (id: string, url: string) => Promise<void>;
      goBack: (id: string) => Promise<void>;
      goForward: (id: string) => Promise<void>;
      reload: (id: string) => Promise<void>;
      closeTab: (id: string) => Promise<void>;
      toggleDualView: (id: string | null) => Promise<void>;
      setLayoutMetrics: (metrics: { sidebarWidth?: number; aiSidebarWidth?: number }) => Promise<void>;
      getWorkspaces: () => Promise<Workspace[]>;
      getAiConfig: () => Promise<{ provider: string; baseUrl: string; model: string; hasApiKey: boolean }>;
      saveAiConfig: (cfg: { provider: string; baseUrl: string; model: string; apiKey?: string }) => Promise<void>;
      getPageContext: () => Promise<{ title: string; url: string; content: string }>;
      streamAiChat: (requestId: string, messages: unknown[]) => void;
      onStateUpdated: (cb: (state: {
        tabs: TabItem[];
        activeTabId: string | null;
        secondaryDualTabId: string | null;
        blockedTrackersCount: number;
      }) => void) => () => void;
      onAiChunk: (cb: (data: { requestId: string; delta: string }) => void) => () => void;
      onAiDone: (cb: (data: { requestId: string }) => void) => () => void;
      onAiError: (cb: (data: { requestId: string; error: string }) => void) => () => void;
    };
  }
}

const SHORTCUTS = [
  { name: 'GitHub', url: 'https://github.com' },
  { name: 'Wikipedia', url: 'https://www.wikipedia.org' },
  { name: 'Hacker News', url: 'https://news.ycombinator.com' },
  { name: 'MDN Web Docs', url: 'https://developer.mozilla.org' }
];

export default function App() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWsId, setActiveWsId] = useState('ws-personal');
  const [tabs, setTabs] = useState<TabItem[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [dualTabId, setDualTabId] = useState<string | null>(null);
  const [blockedCount, setBlockedCount] = useState(0);
  const [omnibox, setOmnibox] = useState('');
  const [homeQuery, setHomeQuery] = useState('');

  const [aiOpen, setAiOpen] = useState(false);
  const [aiMessages, setAiMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const [aiInput, setAiInput] = useState('');
  const [aiStreaming, setAiStreaming] = useState(false);
  const [showAiConfig, setShowAiConfig] = useState(false);
  const [aiProvider, setAiProvider] = useState('openai');
  const [aiBaseUrl, setAiBaseUrl] = useState('https://api.openai.com/v1');
  const [aiModel, setAiModel] = useState('gpt-4o-mini');
  const [aiKey, setAiKey] = useState('');

  const activeTab = tabs.find((t) => t.id === activeTabId) || null;

  useEffect(() => {
    window.vadak.getWorkspaces().then(setWorkspaces);
    window.vadak.getAiConfig().then((c) => {
      setAiProvider(c.provider);
      setAiBaseUrl(c.baseUrl);
      setAiModel(c.model);
    });

    const unsubState = window.vadak.onStateUpdated((s) => {
      setTabs(s.tabs);
      setActiveTabId(s.activeTabId);
      setDualTabId(s.secondaryDualTabId);
      setBlockedCount(s.blockedTrackersCount);
      const cur = s.tabs.find((t) => t.id === s.activeTabId);
      if (cur) setOmnibox(cur.url === 'vadak://home' ? '' : cur.url);
    });

    const unsubChunk = window.vadak.onAiChunk(({ delta }) => {
      setAiMessages((prev) => {
        const copy = [...prev];
        const last = copy[copy.length - 1];
        if (last?.role === 'assistant') last.content += delta;
        return copy;
      });
    });
    const unsubDone = window.vadak.onAiDone(() => setAiStreaming(false));
    const unsubErr = window.vadak.onAiError(({ error }) => {
      setAiStreaming(false);
      setAiMessages((prev) => [...prev, { role: 'assistant', content: `Error: ${error}` }]);
    });

    return () => {
      unsubState();
      unsubChunk();
      unsubDone();
      unsubErr();
    };
  }, []);

  useEffect(() => {
    window.vadak.setLayoutMetrics({ sidebarWidth: 260, aiSidebarWidth: aiOpen ? 360 : 0 });
  }, [aiOpen]);

  const handleNavigate = (targetUrl: string) => {
    if (!activeTabId) return;
    window.vadak.navigate(activeTabId, targetUrl);
  };

  const sendAiPrompt = async (override?: string) => {
    const text = (override ?? aiInput).trim();
    if (!text || aiStreaming) return;
    setAiInput('');
    setAiStreaming(true);

    const next = [...aiMessages, { role: 'user' as const, content: text }, { role: 'assistant' as const, content: '' }];
    setAiMessages(next);

    const ctx = await window.vadak.getPageContext();
    const payload = [
      { role: 'system', content: 'You are VADAK AI inside VADAK Browser. Answer clearly and concisely.' },
      ...(ctx.content ? [{ role: 'system', content: `Active Tab (${ctx.title}):\n${ctx.content}` }] : []),
      ...next.slice(0, -1)
    ];
    window.vadak.streamAiChat(`req-${Date.now()}`, payload);
  };

  const wsTabs = tabs.filter((t) => t.workspaceId === activeWsId);

  return (
    <div className="h-screen w-screen flex bg-zinc-950 text-zinc-100 overflow-hidden">
      {/* Left Arc-style Vertical Sidebar */}
      <aside className="w-[260px] shrink-0 bg-zinc-900/90 border-r border-white/10 flex flex-col justify-between p-3">
        <div className="space-y-4">
          <div className="flex items-center justify-between px-2 pt-1">
            <span className="font-bold tracking-widest text-sm bg-gradient-to-r from-indigo-400 to-cyan-300 bg-clip-text text-transparent">
              VADAK
            </span>
            <span className="text-[11px] text-emerald-400 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" /> {blockedCount}
            </span>
          </div>

          <button
            onClick={() => window.vadak.createTab(activeWsId, 'vadak://home')}
            className="w-full py-2 px-3 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-xs font-medium flex items-center justify-center gap-2 transition"
          >
            <Plus className="w-4 h-4" /> New Tab
          </button>

          <div className="space-y-1 max-h-[60vh] overflow-y-auto">
            {wsTabs.map((tab) => (
              <div
                key={tab.id}
                onClick={() => window.vadak.activateTab(tab.id)}
                className={`group flex items-center justify-between px-3 py-2 rounded-xl text-xs cursor-pointer transition ${
                  tab.id === activeTabId ? 'bg-white/10 text-white font-medium' : 'text-zinc-400 hover:bg-white/5'
                }`}
              >
                <span className="truncate pr-2">{tab.title}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    window.vadak.closeTab(tab.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 hover:text-rose-400"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Smart Spaces Switcher */}
        <div className="grid grid-cols-4 gap-1.5 pt-3 border-t border-white/10">
          {workspaces.map((ws) => (
            <button
              key={ws.id}
              title={ws.name}
              onClick={() => {
                setActiveWsId(ws.id);
                const existing = tabs.find((t) => t.workspaceId === ws.id);
                if (existing) window.vadak.activateTab(existing.id);
                else window.vadak.createTab(ws.id, 'vadak://home');
              }}
              className={`p-2 rounded-lg flex items-center justify-center border transition ${
                ws.id === activeWsId
                  ? 'bg-indigo-500/20 border-indigo-400/50 text-white'
                  : 'bg-white/5 border-transparent text-zinc-400 hover:text-white'
              }`}
            >
              {ws.icon === 'Compass' && <Compass className="w-4 h-4" />}
              {ws.icon === 'Briefcase' && <Briefcase className="w-4 h-4" />}
              {ws.icon === 'BookOpen' && <BookOpen className="w-4 h-4" />}
              {ws.icon === 'Gamepad2' && <Gamepad2 className="w-4 h-4" />}
            </button>
          ))}
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Navigation Bar */}
        <header className="h-[52px] shrink-0 px-3 border-b border-white/10 bg-zinc-950 flex items-center gap-2">
          <button
            onClick={() => activeTabId && window.vadak.goBack(activeTabId)}
            className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => activeTabId && window.vadak.goForward(activeTabId)}
            className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            onClick={() => activeTabId && window.vadak.reload(activeTabId)}
            className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400"
          >
            <RotateCw className="w-4 h-4" />
          </button>
          <button
            onClick={() => handleNavigate('vadak://home')}
            className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400"
          >
            <Home className="w-4 h-4" />
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (omnibox.trim()) handleNavigate(omnibox.trim());
            }}
            className="flex-1"
          >
            <input
              value={omnibox}
              onChange={(e) => setOmnibox(e.target.value)}
              placeholder="Search or enter website address..."
              className="w-full px-4 py-1.5 rounded-xl bg-white/5 border border-white/10 focus:border-indigo-500 outline-none text-xs text-zinc-100"
            />
          </form>

          <button
            title="Toggle Dual View"
            onClick={() => {
              if (dualTabId) {
                window.vadak.toggleDualView(null);
              } else {
                const other = wsTabs.find((t) => t.id !== activeTabId && !t.url.startsWith('vadak://'));
                if (other) window.vadak.toggleDualView(other.id);
              }
            }}
            className={`p-2 rounded-lg border text-xs ${
              dualTabId ? 'bg-indigo-500/20 border-indigo-400 text-indigo-300' : 'border-white/10 text-zinc-400 hover:text-white'
            }`}
          >
            <Columns2 className="w-4 h-4" />
          </button>

          <button
            onClick={() => setAiOpen((v) => !v)}
            className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-medium flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" /> VADAK AI
          </button>
        </header>

        {/* Viewport Area (VADAK Home renders here; real websites render in native WebContentsView above) */}
        <main className="flex-1 relative bg-gradient-to-br from-zinc-950 via-slate-950 to-indigo-950/30">
          {(!activeTab || activeTab.url.startsWith('vadak://')) && (
            <div className="h-full flex flex-col items-center justify-center p-8 max-w-xl mx-auto space-y-6">
              <h1 className="text-3xl font-semibold tracking-tight text-white">VADAK Home</h1>
              <p className="text-xs text-zinc-400">Browse Beyond Limits.</p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (homeQuery.trim()) handleNavigate(homeQuery.trim());
                }}
                className="w-full relative"
              >
                <Search className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  value={homeQuery}
                  onChange={(e) => setHomeQuery(e.target.value)}
                  placeholder="Search the web or type a URL..."
                  className="w-full pl-11 pr-4 py-3.5 rounded-2xl bg-white/5 border border-white/10 focus:border-indigo-500 outline-none text-sm"
                />
              </form>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 w-full">
                {SHORTCUTS.map((s) => (
                  <button
                    key={s.url}
                    onClick={() => handleNavigate(s.url)}
                    className="p-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium transition"
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Right VADAK AI Sidebar */}
      {aiOpen && (
        <aside className="w-[360px] shrink-0 bg-zinc-950 border-l border-white/10 flex flex-col">
          <div className="h-[52px] px-4 border-b border-white/10 flex items-center justify-between">
            <span className="text-sm font-semibold flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-400" /> VADAK AI
            </span>
            <div className="flex gap-1">
              <button onClick={() => setAiMessages([])} className="p-1.5 hover:bg-white/10 rounded-lg text-zinc-400">
                <Trash2 className="w-4 h-4" />
              </button>
              <button onClick={() => setShowAiConfig((v) => !v)} className="p-1.5 hover:bg-white/10 rounded-lg text-zinc-400">
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>

          {showAiConfig ? (
            <div className="p-4 space-y-3 text-xs">
              <p className="font-medium text-zinc-200">AI Provider Settings (Encrypted via OS Keychain)</p>
              <input
                value={aiProvider}
                onChange={(e) => setAiProvider(e.target.value)}
                placeholder="Provider (openai / ollama)"
                className="w-full p-2 rounded-lg bg-white/5 border border-white/10"
              />
              <input
                value={aiBaseUrl}
                onChange={(e) => setAiBaseUrl(e.target.value)}
                placeholder="Base URL"
                className="w-full p-2 rounded-lg bg-white/5 border border-white/10"
              />
              <input
                value={aiModel}
                onChange={(e) => setAiModel(e.target.value)}
                placeholder="Model name"
                className="w-full p-2 rounded-lg bg-white/5 border border-white/10"
              />
              <input
                type="password"
                value={aiKey}
                onChange={(e) => setAiKey(e.target.value)}
                placeholder="API Key (leave blank to keep existing)"
                className="w-full p-2 rounded-lg bg-white/5 border border-white/10"
              />
              <button
                onClick={async () => {
                  await window.vadak.saveAiConfig({
                    provider: aiProvider,
                    baseUrl: aiBaseUrl,
                    model: aiModel,
                    apiKey: aiKey
                  });
                  setAiKey('');
                  setShowAiConfig(false);
                }}
                className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 font-medium"
              >
                Save Encrypted Settings
              </button>
            </div>
          ) : (
            <>
              <div className="p-2 border-b border-white/10 flex gap-1.5">
                <button
                  onClick={() => sendAiPrompt('Summarize this webpage in bullet points.')}
                  className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs"
                >
                  Summarize Page
                </button>
                <button
                  onClick={() => sendAiPrompt('Explain this webpage in simple terms.')}
                  className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs"
                >
                  Explain Simply
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
                {aiMessages.map((m, i) => (
                  <div
                    key={i}
                    className={`p-3 rounded-xl whitespace-pre-wrap ${
                      m.role === 'user' ? 'bg-indigo-600/20 ml-6' : 'bg-white/5 mr-2'
                    }`}
                  >
                    {m.content || '...'}
                  </div>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendAiPrompt();
                }}
                className="p-3 border-t border-white/10 flex gap-2"
              >
                <input
                  value={aiInput}
                  onChange={(e) => setAiInput(e.target.value)}
                  placeholder="Ask VADAK AI..."
                  className="flex-1 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs outline-none"
                />
                <button type="submit" className="px-3 py-2 rounded-xl bg-indigo-600">
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </>
          )}
        </aside>
      )}
    </div>
  );
}
