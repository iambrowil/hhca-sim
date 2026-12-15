import React, { useMemo, useState } from 'react';
import { MessageSquarePlus, Send, Trash2 } from 'lucide-react';
import { playCampusSfx } from '../lib/soundEngine';
import type { FreedomNoteColor, FreedomPost, FreedomReactionKey, UserAccount } from '../types/campus';

interface FreedomWallProps {
  token: string;
  user: UserAccount;
  posts: FreedomPost[];
  onPostsChange: (updater: (prev: FreedomPost[]) => FreedomPost[]) => void;
}

const NOTE_SURFACE: Record<FreedomNoteColor, string> = {
  amber: 'bg-amber-50 border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/60',
  sky: 'bg-sky-50 border-sky-200 dark:bg-sky-950/30 dark:border-sky-900/60',
  rose: 'bg-rose-50 border-rose-200 dark:bg-rose-950/30 dark:border-rose-900/60',
  emerald: 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-900/60',
  slate: 'bg-white border-slate-200 dark:bg-slate-900 dark:border-slate-800',
};

const COLOR_SWATCH: Record<FreedomNoteColor, string> = {
  amber: 'bg-amber-400',
  sky: 'bg-sky-400',
  rose: 'bg-rose-400',
  emerald: 'bg-emerald-400',
  slate: 'bg-slate-400',
};

const REACTIONS: Array<{ key: FreedomReactionKey; icon: string; label: string }> = [
  { key: 'heart', icon: '♥', label: 'Like' },
  { key: 'clap', icon: '👏', label: 'Clap' },
  { key: 'spark', icon: '✨', label: 'Inspire' },
  { key: 'laugh', icon: '😂', label: 'Laugh' },
];

export const FreedomWall: React.FC<FreedomWallProps> = ({ token, user, posts, onPostsChange }) => {
  const [text, setText] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [noteColor, setNoteColor] = useState<FreedomNoteColor>('amber');
  const [category, setCategory] = useState<FreedomPost['category']>('Thought');
  const [filterCat, setFilterCat] = useState<'All' | FreedomPost['category']>('All');
  const [openRepliesId, setOpenRepliesId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyAnon, setReplyAnon] = useState(false);
  const [busy, setBusy] = useState(false);

  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  const submitPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    try {
      const res = await fetch('/api/freedom-wall', {
        method: 'POST',
        headers,
        body: JSON.stringify({ text, anonymous, noteColor, category }),
      });
      if (res.ok) {
        const data = await res.json();
        playCampusSfx('wall_pin');
        onPostsChange((prev) => (prev.some((p) => p.id === data.post.id) ? prev : [data.post, ...prev]));
        setText('');
      }
    } finally {
      setBusy(false);
    }
  };

  const toggleReaction = async (postId: string, reaction: FreedomReactionKey) => {
    const res = await fetch(`/api/freedom-wall/${postId}/react`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ reaction }),
    });
    if (res.ok) {
      const data = await res.json();
      playCampusSfx('ui_click');
      onPostsChange((prev) => prev.map((p) => (p.id === postId ? data.post : p)));
    }
  };

  const submitReply = async (e: React.FormEvent, postId: string) => {
    e.preventDefault();
    if (!replyText.trim()) return;
    const res = await fetch(`/api/freedom-wall/${postId}/reply`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ text: replyText, anonymous: replyAnon }),
    });
    if (res.ok) {
      const data = await res.json();
      playCampusSfx('chat_pop');
      onPostsChange((prev) => prev.map((p) => (p.id === postId ? data.post : p)));
      setReplyText('');
    }
  };

  const deletePost = async (postId: string) => {
    const res = await fetch(`/api/freedom-wall/${postId}`, { method: 'DELETE', headers });
    if (res.ok) {
      onPostsChange((prev) => prev.filter((p) => p.id !== postId));
    }
  };

  const visiblePosts = useMemo(
    () => (filterCat === 'All' ? posts : posts.filter((p) => p.category === filterCat)),
    [posts, filterCat],
  );

  return (
    <div className="space-y-6">
      {/* Freedom Wall Note Composer */}
      <form
        onSubmit={submitPost}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#0F2547] dark:text-white">Student Freedom Wall</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Share shoutouts, campus thoughts, or anonymous notes respectfully with the HHCA community.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400 tabular-nums">{text.length}/450</span>
        </div>

        <textarea
          required
          maxLength={450}
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Write something on the wall..."
          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as FreedomPost['category'])}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-semibold"
            >
              {(['Thought', 'Shoutout', 'Campus Note', 'Confession'] as const).map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>

            <div className="flex items-center gap-1.5" aria-label="Note color">
              {(Object.keys(COLOR_SWATCH) as FreedomNoteColor[]).map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setNoteColor(col)}
                  aria-label={`Use ${col} note`}
                  className={`h-6 w-6 rounded-md ${COLOR_SWATCH[col]} transition-transform ${
                    noteColor === col ? 'ring-2 ring-offset-2 ring-[#0F2547] dark:ring-amber-400 scale-105' : 'opacity-70 hover:opacity-100'
                  }`}
                />
              ))}
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={anonymous}
                onChange={(e) => setAnonymous(e.target.checked)}
                className="rounded border-slate-300"
              />
              Post Anonymously
            </label>
          </div>

          <button
            type="submit"
            disabled={busy || !text.trim()}
            className="flex items-center gap-1.5 rounded-lg bg-[#0F2547] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            Pin to Wall
          </button>
        </div>
      </form>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-900 p-1 overflow-x-auto border border-slate-200 dark:border-slate-800">
          {(['All', 'Shoutout', 'Thought', 'Campus Note', 'Confession'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilterCat(cat)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
                filterCat === cat
                  ? 'bg-[#0F2547] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
        <span className="text-xs text-slate-500 tabular-nums">{visiblePosts.length} notes</span>
      </div>

      {/* Freedom Wall Grid */}
      {visiblePosts.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
          No notes in this category yet. Pin the first note above!
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {visiblePosts.map((post) => {
            const canDelete = user.role === 'admin' || post.authorId === user.id;
            const repliesOpen = openRepliesId === post.id;
            return (
              <div
                key={post.id}
                className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${NOTE_SURFACE[post.noteColor]}`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2 text-xs">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{post.displayAuthor}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {post.anonymous ? 'Anonymous' : post.gradeLevel} · {post.category} ·{' '}
                        <span className="font-mono">
                          {new Date(post.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </p>
                    </div>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => void deletePost(post.id)}
                        className="p-1 text-slate-400 hover:text-red-600 rounded"
                        aria-label="Delete note"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap">
                    {post.text}
                  </p>
                </div>

                <div className="space-y-2 pt-2 border-t border-black/5 dark:border-white/10">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1">
                      {REACTIONS.map(({ key, icon, label }) => {
                        const list = post.reactions?.[key] || [];
                        const active = list.includes(user.id);
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => void toggleReaction(post.id, key)}
                            title={label}
                            className={`rounded-md border px-2 py-1 text-[11px] font-semibold tabular-nums transition-colors ${
                              active
                                ? 'border-[#0F2547] bg-[#0F2547] text-white dark:border-amber-400 dark:bg-amber-500 dark:text-slate-950'
                                : 'border-black/10 dark:border-white/10 bg-white/70 dark:bg-slate-950/50 text-slate-700 dark:text-slate-200 hover:bg-white'
                            }`}
                          >
                            {icon} {list.length}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => setOpenRepliesId(repliesOpen ? null : post.id)}
                      className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/5"
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" />
                      <span className="tabular-nums">{post.replies?.length || 0}</span>
                    </button>
                  </div>

                  {repliesOpen && (
                    <div className="space-y-2 pt-2 border-t border-black/5 dark:border-white/10">
                      {post.replies.map((rep) => (
                        <div key={rep.id} className="rounded-lg bg-white/80 dark:bg-slate-950/60 px-2.5 py-1.5 text-xs">
                          <span className="font-bold text-slate-900 dark:text-white mr-1.5">{rep.displayAuthor}:</span>
                          <span className="text-slate-700 dark:text-slate-200">{rep.text}</span>
                        </div>
                      ))}
                      <form onSubmit={(e) => void submitReply(e, post.id)} className="space-y-1.5">
                        <div className="flex gap-1.5">
                          <input
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder="Write a reply..."
                            className="flex-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                          />
                          <button
                            type="submit"
                            className="rounded-md bg-[#0F2547] px-2.5 py-1.5 text-xs font-semibold text-white"
                          >
                            Reply
                          </button>
                        </div>
                        <label className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                          <input
                            type="checkbox"
                            checked={replyAnon}
                            onChange={(e) => setReplyAnon(e.target.checked)}
                          />
                          Reply anonymously
                        </label>
                      </form>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
