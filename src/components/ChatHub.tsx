import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, Search, Send, Users } from 'lucide-react';
import { playCampusSfx } from '../lib/soundEngine';
import type { ChatMessage, FloorId, LivePlayer, UserAccount } from '../types/campus';

interface DmPeerSummary {
  id: string;
  username: string;
  displayName: string;
  gradeLevel: UserAccount['gradeLevel'];
  role: UserAccount['role'];
  online: boolean;
  floor: FloorId | null;
  lastMessage: ChatMessage | null;
  unreadCount: number;
}

interface ChatHubProps {
  token: string;
  user: UserAccount;
  floor: FloorId;
  players: LivePlayer[];
  chatMessages: ChatMessage[];
  initialPeer?: { id: string; name: string } | null;
  onSendCommunity: (channel: 'global' | 'proximity', text: string) => void;
  onNewDmReceived?: (msg: ChatMessage) => void;
}

export const ChatHub: React.FC<ChatHubProps> = ({
  token,
  user,
  floor,
  players,
  chatMessages,
  initialPeer,
  onSendCommunity,
}) => {
  const [mode, setMode] = useState<'community' | 'dm'>(initialPeer ? 'dm' : 'dm');
  const [communityChannel, setCommunityChannel] = useState<'global' | 'proximity'>('global');
  const [peers, setPeers] = useState<DmPeerSummary[]>([]);
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(initialPeer?.id || null);
  const [dmThread, setDmThread] = useState<ChatMessage[]>([]);
  const [search, setSearch] = useState('');
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const headers = useMemo(
    () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }),
    [token],
  );

  const loadPeers = async () => {
    try {
      const res = await fetch('/api/dm/threads', { headers });
      if (res.ok) {
        const data = await res.json();
        setPeers(data.peers || []);
        if (!selectedPeerId && data.peers?.length > 0) {
          setSelectedPeerId(data.peers[0].id);
        }
      }
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    void loadPeers();
  }, [token]);

  useEffect(() => {
    if (initialPeer) {
      setMode('dm');
      setSelectedPeerId(initialPeer.id);
    }
  }, [initialPeer?.id]);

  // Load selected DM history and clear unread count
  useEffect(() => {
    if (!selectedPeerId || mode !== 'dm') return;
    fetch(`/api/dm/${encodeURIComponent(selectedPeerId)}`, { headers })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.messages) {
          setDmThread(data.messages);
          setPeers((prev) => prev.map((p) => (p.id === selectedPeerId ? { ...p, unreadCount: 0 } : p)));
        }
      })
      .catch(() => {});
  }, [selectedPeerId, mode, headers]);

  // Merge real-time incoming WebSocket DM messages into active thread & peer preview
  useEffect(() => {
    const incomingDms = chatMessages.filter((m) => m.channel === 'dm');
    if (incomingDms.length === 0) return;
    const latest = incomingDms[incomingDms.length - 1];
    const otherId = latest.senderId === user.id ? latest.recipientId : latest.senderId;

    if (otherId && otherId === selectedPeerId) {
      setDmThread((prev) => (prev.some((m) => m.id === latest.id) ? prev : [...prev, latest]));
    }
    if (otherId) {
      setPeers((prev) =>
        prev.map((p) =>
          p.id === otherId
            ? {
                ...p,
                lastMessage: latest,
                unreadCount:
                  mode === 'dm' && selectedPeerId === otherId
                    ? 0
                    : latest.senderId !== user.id
                      ? p.unreadCount + (p.lastMessage?.id === latest.id ? 0 : 1)
                      : p.unreadCount,
              }
            : p,
        ),
      );
    }
  }, [chatMessages, selectedPeerId, user.id, mode]);

  // Keep peer online status synced with live WebSocket players
  const liveMap = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);

  const filteredPeers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return peers.filter(
      (p) =>
        !q ||
        p.displayName.toLowerCase().includes(q) ||
        p.username.toLowerCase().includes(q) ||
        p.gradeLevel.toLowerCase().includes(q),
    );
  }, [peers, search]);

  const selectedPeer = useMemo(
    () => peers.find((p) => p.id === selectedPeerId) || null,
    [peers, selectedPeerId],
  );

  const visibleCommunityMsgs = useMemo(
    () => chatMessages.filter((m) => m.channel === communityChannel),
    [chatMessages, communityChannel],
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [dmThread.length, visibleCommunityMsgs.length, mode, selectedPeerId]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = inputText.trim();
    if (!text) return;

    if (mode === 'community') {
      playCampusSfx('chat_pop');
      onSendCommunity(communityChannel, text);
      setInputText('');
      return;
    }

    if (!selectedPeerId) return;
    setSending(true);
    try {
      const res = await fetch(`/api/dm/${encodeURIComponent(selectedPeerId)}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ text }),
      });
      if (res.ok) {
        const data = await res.json();
        playCampusSfx('chat_pop');
        setDmThread((prev) => (prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]));
        setPeers((prev) =>
          prev.map((p) => (p.id === selectedPeerId ? { ...p, lastMessage: data.message } : p)),
        );
        setInputText('');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-3 sm:gap-4 h-full min-h-0">
      {/* Left Column: Mode Switcher + Peer Directory */}
      <div className="md:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 sm:p-4 flex flex-col max-h-[260px] md:max-h-none md:h-full min-h-0">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 mb-3">
          <button
            type="button"
            onClick={() => setMode('dm')}
            className={`flex-1 flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-colors ${
              mode === 'dm' ? 'bg-[#0F2547] text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <MessageCircle className="h-3.5 w-3.5" />
            Private Chats
          </button>
          <button
            type="button"
            onClick={() => setMode('community')}
            className={`flex-1 flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-colors ${
              mode === 'community' ? 'bg-[#0F2547] text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Community Chat
          </button>
        </div>

        <div className="relative mb-3">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find classmate or grade..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-3 py-2 text-xs"
          />
        </div>

        <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
          {filteredPeers.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-6">No matching classmates found.</p>
          ) : (
            filteredPeers.map((peer) => {
              const live = liveMap.get(peer.id);
              const isOnline = Boolean(live);
              const isSelected = mode === 'dm' && selectedPeerId === peer.id;
              return (
                <button
                  key={peer.id}
                  type="button"
                  onClick={() => {
                    setMode('dm');
                    setSelectedPeerId(peer.id);
                  }}
                  className={`w-full text-left rounded-lg border p-2.5 transition-colors flex items-center justify-between gap-2 ${
                    isSelected
                      ? 'border-[#0F2547] bg-[#0F2547]/5 dark:border-amber-500 dark:bg-amber-950/20'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 rounded-full shrink-0 ${
                          isOnline ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                      />
                      <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {peer.displayName}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {peer.lastMessage
                        ? peer.lastMessage.text
                        : `${peer.gradeLevel} · ${isOnline ? `On ${live?.floor || peer.floor || 'G'}` : 'Offline'}`}
                    </p>
                  </div>
                  <div className="flex flex-col items-end shrink-0 gap-1">
                    <span className="text-[10px] font-medium text-slate-400">{peer.gradeLevel}</span>
                    {peer.unreadCount > 0 && (
                      <span className="rounded-md bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-slate-950 tabular-nums">
                        {peer.unreadCount}
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Column: Active Conversation */}
      <div className="md:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 sm:p-4 flex flex-col flex-1 min-h-[300px] md:h-full">
        {mode === 'dm' ? (
          selectedPeer ? (
            <>
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">{selectedPeer.displayName}</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {selectedPeer.gradeLevel} · Private Direct Message ·{' '}
                    {liveMap.has(selectedPeer.id)
                      ? `Online (${liveMap.get(selectedPeer.id)?.floor})`
                      : 'Offline (saved in inbox)'}
                  </p>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                {dmThread.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    Start a private conversation with {selectedPeer.displayName}.
                  </div>
                ) : (
                  dmThread.map((m) => {
                    const isSelf = m.senderId === user.id;
                    return (
                      <div key={m.id} className={`flex ${isSelf ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[78%] rounded-xl px-3.5 py-2 text-xs ${
                            isSelf
                              ? 'bg-[#0F2547] text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          <p className="leading-relaxed">{m.text}</p>
                          <p
                            className={`mt-1 text-[10px] font-mono tabular-nums ${
                              isSelf ? 'text-slate-300 text-right' : 'text-slate-400'
                            }`}
                          >
                            {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              <form onSubmit={handleSend} className="mt-3 flex gap-2 border-t border-slate-100 dark:border-slate-800 pt-3">
                <input
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={`Message ${selectedPeer.displayName} privately...`}
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={sending || !inputText.trim()}
                  className="flex items-center gap-1.5 rounded-lg bg-[#0F2547] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send
                </button>
              </form>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
              Select a classmate on the left to start private chatting.
            </div>
          )
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3 mb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Campus Community Chat</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Real-time messages across the school or nearby students on {floor}
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
                <button
                  type="button"
                  onClick={() => setCommunityChannel('global')}
                  className={`rounded-md px-3 py-1 text-xs font-semibold ${
                    communityChannel === 'global' ? 'bg-white dark:bg-slate-900 text-[#0F2547] dark:text-white shadow-sm' : 'text-slate-500'
                  }`}
                >
                  All Campus
                </button>
                <button
                  type="button"
                  onClick={() => setCommunityChannel('proximity')}
                  className={`rounded-md px-3 py-1 text-xs font-semibold ${
                    communityChannel === 'proximity' ? 'bg-white dark:bg-slate-900 text-[#0F2547] dark:text-white shadow-sm' : 'text-slate-500'
                  }`}
                >
                  Nearby ({floor})
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {visibleCommunityMsgs.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  No messages in this channel yet. Say hello to everyone!
                </div>
              ) : (
                visibleCommunityMsgs.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {m.senderName} <span className="font-normal text-slate-400">· {m.senderGrade}</span>
                      </span>
                      <span className="font-mono tabular-nums">
                        {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-700 dark:text-slate-200 leading-relaxed">{m.text}</p>
                  </div>
                ))
              )}
              <div ref={bottomRef} />
            </div>

            <form onSubmit={handleSend} className="mt-3 flex gap-2 border-t border-slate-100 dark:border-slate-800 pt-3">
              <input
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={
                  communityChannel === 'proximity'
                    ? `Message nearby students on ${floor}...`
                    : 'Share a message with the whole campus...'
                }
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={!inputText.trim()}
                className="flex items-center gap-1.5 rounded-lg bg-[#0F2547] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
