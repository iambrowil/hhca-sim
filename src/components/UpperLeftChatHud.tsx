import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Maximize2, MessageCircle, Send, Users } from 'lucide-react';
import { playCampusSfx, unlockCampusAudio } from '../lib/soundEngine';
import type { ChatMessage, FloorId, LivePlayer, UserAccount } from '../types/campus';

interface DmPeerOption {
  id: string;
  displayName: string;
  gradeLevel: UserAccount['gradeLevel'];
  online: boolean;
  floor: FloorId | null;
}

interface UpperLeftChatHudProps {
  token: string;
  user: UserAccount;
  floor: FloorId;
  zoneLabel: string;
  players: LivePlayer[];
  chatMessages: ChatMessage[];
  dmTarget: { id: string; name: string } | null;
  onSelectDmTarget: (peer: { id: string; name: string } | null) => void;
  onSendWorld: (text: string) => void;
  onOpenFullChat: () => void;
}

export const UpperLeftChatHud: React.FC<UpperLeftChatHudProps> = ({
  token,
  user,
  floor,
  zoneLabel,
  players,
  chatMessages,
  dmTarget,
  onSelectDmTarget,
  onSendWorld,
  onOpenFullChat,
}) => {
  const [tab, setTab] = useState<'world' | 'private'>('world');
  const [collapsed, setCollapsed] = useState(false);
  const [peers, setPeers] = useState<DmPeerOption[]>([]);
  const [dmThread, setDmThread] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [unreadPrivate, setUnreadPrivate] = useState(0);
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastSeenMsgIdRef = useRef<string | null>(null);

  const headers = useMemo(
    () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }),
    [token],
  );

  // Load classmate directory for Private tab
  useEffect(() => {
    let active = true;
    fetch('/api/dm/threads', { headers })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.peers) return;
        setPeers(data.peers);
        if (!dmTarget && data.peers.length > 0) {
          onSelectDmTarget({ id: data.peers[0].id, name: data.peers[0].displayName });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token]);

  // Merge online players into peer choices cleanly
  const mergedPeers = useMemo(() => {
    const map = new Map<string, DmPeerOption>();
    for (const p of peers) map.set(p.id, p);
    for (const lp of players) {
      if (lp.id === user.id) continue;
      map.set(lp.id, {
        id: lp.id,
        displayName: lp.displayName,
        gradeLevel: lp.gradeLevel,
        online: true,
        floor: lp.floor,
      });
    }
    return Array.from(map.values());
  }, [peers, players, user.id]);

  // Load selected DM conversation
  useEffect(() => {
    if (!dmTarget?.id) return;
    fetch(`/api/dm/${encodeURIComponent(dmTarget.id)}`, { headers })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.messages) setDmThread(data.messages);
      })
      .catch(() => {});
  }, [dmTarget?.id, headers]);

  // Track real-time WebSocket DM arrivals
  useEffect(() => {
    const incomingDms = chatMessages.filter((m) => m.channel === 'dm');
    if (incomingDms.length === 0) return;
    const latest = incomingDms[incomingDms.length - 1];
    if (latest.id === lastSeenMsgIdRef.current) return;
    lastSeenMsgIdRef.current = latest.id;

    const otherId = latest.senderId === user.id ? latest.recipientId : latest.senderId;
    if (otherId && otherId === dmTarget?.id) {
      setDmThread((prev) => (prev.some((m) => m.id === latest.id) ? prev : [...prev, latest]));
    }
    if (latest.senderId !== user.id && (tab !== 'private' || collapsed || otherId !== dmTarget?.id)) {
      setUnreadPrivate((n) => n + 1);
    }
  }, [chatMessages, dmTarget?.id, user.id, tab, collapsed]);

  const worldMsgs = useMemo(
    () => chatMessages.filter((m) => m.channel === 'global' || m.channel === 'proximity').slice(-40),
    [chatMessages],
  );

  const visibleMsgs = tab === 'world' ? worldMsgs : dmThread.slice(-40);

  useEffect(() => {
    if (!collapsed && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [visibleMsgs.length, tab, collapsed]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text) return;
    unlockCampusAudio();

    if (tab === 'world') {
      playCampusSfx('chat_pop');
      onSendWorld(text);
      setInput('');
      return;
    }

    if (!dmTarget?.id) return;
    setSending(true);
    try {
      const res = await fetch(`/api/dm/${encodeURIComponent(dmTarget.id)}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ text }),
      });
      if (res.ok) {
        const data = await res.json();
        playCampusSfx('chat_pop');
        setDmThread((prev) => (prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]));
        setInput('');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed top-2.5 left-2.5 z-30 w-[260px] sm:w-[315px] max-w-[calc(100vw-130px)] pointer-events-auto">
      <div className="rounded-xl border border-white/15 bg-slate-950/78 backdrop-blur-md shadow-2xl overflow-hidden text-white">
        {/* Compact Zone + Chat Toggle Header */}
        <div className="flex items-center justify-between gap-2 px-2.5 py-2 border-b border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-6 min-w-[26px] items-center justify-center rounded-md bg-[#0F2547] border border-amber-400/40 px-1.5 text-[10px] font-bold text-amber-300 shrink-0">
              {floor}
            </span>
            <span className="text-[11px] font-bold truncate text-slate-100">{zoneLabel}</span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                playCampusSfx('ui_open');
                onOpenFullChat();
              }}
              className="flex h-6 w-6 items-center justify-center rounded text-slate-300 hover:bg-white/15 hover:text-white"
              title="Open Full Chat Drawer"
              aria-label="Open Full Chat Drawer"
            >
              <Maximize2 className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => {
                playCampusSfx('ui_click');
                setCollapsed((c) => !c);
              }}
              className="flex h-6 w-6 items-center justify-center rounded text-slate-300 hover:bg-white/15 hover:text-white"
              title={collapsed ? 'Show Live Chat' : 'Minimize Live Chat'}
              aria-label={collapsed ? 'Show Live Chat' : 'Minimize Live Chat'}
            >
              {collapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        {/* World / Private Tab Bar */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-900/60 border-b border-white/10">
          <button
            type="button"
            onClick={() => {
              playCampusSfx('ui_click');
              setTab('world');
              setCollapsed(false);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1 text-[11px] font-bold transition-colors ${
              tab === 'world' && !collapsed
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-300 hover:bg-white/10'
            }`}
          >
            <Users className="h-3 w-3" />
            <span>World</span>
          </button>
          <button
            type="button"
            onClick={() => {
              playCampusSfx('ui_click');
              setTab('private');
              setCollapsed(false);
              setUnreadPrivate(0);
            }}
            className={`relative flex items-center justify-center gap-1.5 rounded-lg py-1 text-[11px] font-bold transition-colors ${
              tab === 'private' && !collapsed
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-300 hover:bg-white/10'
            }`}
          >
            <MessageCircle className="h-3 w-3" />
            <span>Private</span>
            {unreadPrivate > 0 && (
              <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white tabular-nums">
                {unreadPrivate}
              </span>
            )}
          </button>
        </div>

        {/* Live Chat Feed + Input */}
        {!collapsed && (
          <div className="p-2 space-y-1.5">
            {tab === 'private' && (
              <select
                value={dmTarget?.id || ''}
                onChange={(e) => {
                  const found = mergedPeers.find((p) => p.id === e.target.value);
                  onSelectDmTarget(found ? { id: found.id, name: found.displayName } : null);
                  setUnreadPrivate(0);
                  playCampusSfx('ui_click');
                }}
                className="w-full rounded-lg border border-white/15 bg-slate-900/90 px-2 py-1 text-[11px] font-semibold text-white focus:outline-none focus:border-amber-400"
              >
                {mergedPeers.length === 0 ? (
                  <option value="">No classmates available</option>
                ) : (
                  mergedPeers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.online ? '● ' : '○ '}
                      {p.displayName} ({p.gradeLevel})
                    </option>
                  ))
                )}
              </select>
            )}

            <div
              ref={scrollRef}
              className="h-[116px] sm:h-[140px] overflow-y-auto space-y-1 pr-1 text-[11px] leading-snug"
            >
              {visibleMsgs.length === 0 ? (
                <p className="text-slate-400 text-center py-6 text-[10px]">
                  {tab === 'world'
                    ? 'No world chat messages yet. Say hi!'
                    : dmTarget
                      ? `Private chat with ${dmTarget.name}`
                      : 'Select a classmate to chat privately.'}
                </p>
              ) : (
                visibleMsgs.map((m) => {
                  const isMe = m.senderId === user.id;
                  return (
                    <div key={m.id} className="rounded-md bg-white/5 px-2 py-1">
                      <span
                        className={`font-bold mr-1.5 ${
                          isMe ? 'text-amber-300' : 'text-sky-300'
                        }`}
                      >
                        [{m.senderName.split(' ')[0]}]:
                      </span>
                      <span className="text-slate-100 break-words">{m.text}</span>
                    </div>
                  );
                })
              )}
            </div>

            <form onSubmit={handleSend} className="flex gap-1.5">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  tab === 'world'
                    ? 'Message world chat...'
                    : dmTarget
                      ? `DM ${dmTarget.name.split(' ')[0]}...`
                      : 'Select peer first...'
                }
                disabled={tab === 'private' && !dmTarget}
                className="flex-1 min-w-0 rounded-lg border border-white/15 bg-slate-900/80 px-2.5 py-1.5 text-[11px] text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                disabled={sending || !input.trim() || (tab === 'private' && !dmTarget)}
                className="flex h-7 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40"
                aria-label="Send message"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
