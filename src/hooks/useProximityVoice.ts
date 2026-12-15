import { useCallback, useEffect, useRef, useState } from 'react';
import type { LivePlayer } from '../types/campus';

interface ProximityVoiceOptions {
  selfId: string | null;
  players: LivePlayer[];
  enabled: boolean;
  sendSignal: (targetId: string, signal: unknown) => void;
}

export function useProximityVoice({ selfId, players, enabled, sendSignal }: ProximityVoiceOptions) {
  const [activePeers, setActivePeers] = useState<string[]>([]);
  const [micError, setMicError] = useState<string | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());

  const closePeer = useCallback((peerId: string) => {
    const pc = peersRef.current.get(peerId);
    if (pc) {
      pc.close();
      peersRef.current.delete(peerId);
    }
    const el = audioElsRef.current.get(peerId);
    if (el) {
      el.srcObject = null;
      el.remove();
      audioElsRef.current.delete(peerId);
    }
    setActivePeers(Array.from(peersRef.current.keys()));
  }, []);

  const getOrCreatePeer = useCallback(
    (peerId: string, initiator: boolean) => {
      let pc = peersRef.current.get(peerId);
      if (pc) return pc;

      pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          sendSignal(peerId, { type: 'candidate', candidate: e.candidate });
        }
      };

      pc.ontrack = (e) => {
        let el = audioElsRef.current.get(peerId);
        if (!el) {
          el = document.createElement('audio');
          el.autoplay = true;
          el.setAttribute('playsinline', 'true');
          document.body.appendChild(el);
          audioElsRef.current.set(peerId, el);
        }
        el.srcObject = e.streams[0] || new MediaStream([e.track]);
      };

      peersRef.current.set(peerId, pc);
      setActivePeers(Array.from(peersRef.current.keys()));

      if (initiator) {
        pc.createOffer()
          .then((offer) => pc!.setLocalDescription(offer).then(() => offer))
          .then((offer) => sendSignal(peerId, { type: 'offer', sdp: offer }))
          .catch(() => {});
      }

      return pc;
    },
    [sendSignal],
  );

  // Start/stop local mic when enabled toggles
  useEffect(() => {
    let cancelled = false;
    if (!enabled) {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      for (const id of Array.from(peersRef.current.keys())) closePeer(id);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError('Microphone unavailable in this browser.');
      return;
    }

    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        setMicError(null);
        localStreamRef.current = stream;
      })
      .catch(() => {
        setMicError('Microphone permission denied — spatial listening only.');
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, closePeer]);

  // Adjust spatial volume & manage nearby connections
  useEffect(() => {
    if (!enabled || !selfId) return;
    const me = players.find((p) => p.id === selfId);
    if (!me) return;

    const nearbyIds = new Set<string>();
    for (const other of players) {
      if (other.id === selfId || !other.voiceEnabled || other.floor !== me.floor) continue;
      const dist = Math.hypot(other.x - me.x, other.y - me.y);
      if (dist <= 7.5) {
        nearbyIds.add(other.id);
        const audioEl = audioElsRef.current.get(other.id);
        if (audioEl) {
          audioEl.volume = Math.max(0.08, Math.min(1, 1 - dist / 8));
        }
        if (!peersRef.current.has(other.id) && selfId < other.id) {
          getOrCreatePeer(other.id, true);
        }
      }
    }

    for (const id of Array.from(peersRef.current.keys())) {
      if (!nearbyIds.has(id)) closePeer(id);
    }
  }, [enabled, selfId, players, getOrCreatePeer, closePeer]);

  const handleSignal = useCallback(
    async (fromId: string, signal: { type: string; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) => {
      if (!enabled) return;
      const pc = getOrCreatePeer(fromId, false);
      try {
        if (signal.type === 'offer' && signal.sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendSignal(fromId, { type: 'answer', sdp: answer });
        } else if (signal.type === 'answer' && signal.sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        } else if (signal.type === 'candidate' && signal.candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        }
      } catch {
        // ignore negotiation race
      }
    },
    [enabled, getOrCreatePeer, sendSignal],
  );

  useEffect(() => {
    return () => {
      if (localStreamRef.current) localStreamRef.current.getTracks().forEach((t) => t.stop());
      for (const id of Array.from(peersRef.current.keys())) closePeer(id);
    };
  }, [closePeer]);

  return { activePeers, micError, handleSignal };
}
