import { useState, useRef, useCallback, useEffect } from 'react';
import type { VoiceNote, SystemLog, PipelineStats, IdentityKind, WSEvent, ChatMessage, ActiveUser, TypingUser } from '../types';
import { INITIAL_STATS } from '../types';
import { decodeAndCacheAudio } from './useWaveform';
import { uid } from '../lib/utils';

const WS_URL = (host: string) => `ws://${host}:8887`;

export interface UseWebSocketReturn {
  connected: boolean;
  clientId: string;
  voiceNotes: VoiceNote[];
  chatMessages: ChatMessage[];
  typingUsers: TypingUser[];
  stats: PipelineStats;
  systemLogs: SystemLog[];
  activeUsers: ActiveUser[];
  identify: (kind: IdentityKind, adminToken?: string) => void;
  getMessages: () => void;
  getStats: () => void;
  transcribe: (msgId: string) => void;
  getAudio: (msgId: string) => void;
  sendAudioBinary: (blob: Blob) => void;
  sendChatMessage: (text: string) => void;
  sendTyping: (typing: boolean) => void;
  clearLogs: () => void;
  setVoiceNotes: React.Dispatch<React.SetStateAction<VoiceNote[]>>;
}

export function useWebSocket(): UseWebSocketReturn {
  const [connected, setConnected] = useState(false);
  const [clientId, setClientId] = useState('');
  const [voiceNotes, setVoiceNotes] = useState<VoiceNote[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([]);
  const [stats, setStats] = useState<PipelineStats>(INITIAL_STATS);
  const [systemLogs, setSystemLogs] = useState<SystemLog[]>([]);
  const [activeUsers, setActiveUsers] = useState<ActiveUser[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const clientIdRef = useRef('');
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    clientIdRef.current = clientId;
  }, [clientId]);

  const connect = useCallback(() => {
    const host = window.location.hostname || 'localhost';
    const ws = new WebSocket(WS_URL(host));
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      ws.send(JSON.stringify({ action: 'IDENTIFY', kind: 'CLIENT' }));
      ws.send(JSON.stringify({ action: 'GET_MESSAGES' }));
    };

    ws.onclose = () => {
      setConnected(false);
      setClientId('');
      reconnectTimerRef.current = setTimeout(connect, 3000);
    };

    ws.onerror = (err) => console.error('WS error:', err);

    ws.onmessage = (event) => {
      // Binary audio frame
      if (event.data instanceof ArrayBuffer) {
        try {
          const view = new DataView(event.data);
          const msgIdLen = view.getUint8(0);
          const msgId = new TextDecoder().decode(
            new Uint8Array(event.data, 1, msgIdLen)
          );
          const audioBytes = new Uint8Array(
            event.data,
            1 + msgIdLen
          );
          const audioBuf = audioBytes.buffer.slice(
            audioBytes.byteOffset,
            audioBytes.byteOffset + audioBytes.byteLength
          );
          const url = URL.createObjectURL(
            new Blob([audioBuf], { type: 'audio/webm' })
          );
          setVoiceNotes((prev) =>
            prev.map((n) =>
              n.msgId === msgId ? { ...n, audioUrl: url } : n
            )
          );
          decodeAndCacheAudio(msgId, audioBuf, setVoiceNotes);
          void playAudioURL(msgId, url);
        } catch (e) {
          console.error('Binary audio decode error:', e);
        }
        return;
      }

      // Text JSON frame
      try {
        const data = JSON.parse(event.data as string) as WSEvent;
        switch (data.event) {
          case 'CONNECTED':
            setClientId(data.clientId ?? '');
            break;
          case 'MESSAGE_LIST':
            if (data.messages) {
              setVoiceNotes(
                data.messages.map((m: VoiceNote) => ({
                  msgId: m.msgId,
                  status: m.status,
                  transcription: m.transcription,
                  expiresAt: m.expiresAt || 0,
                  filePath: m.filePath,
                  timestamp: Date.now(),
                })),
              );
            }
            if (data.chatMessages) {
              setChatMessages(
                data.chatMessages.map((m: ChatMessage) => ({
                  msgId: m.msgId,
                  text: m.text,
                  from: m.from,
                  timestamp: m.timestamp,
                })),
              );
            }
            if (data.activeUsers) {
              setActiveUsers(
                (data.activeUsers as ActiveUser[]).map((u) => ({
                  id: u.id,
                  name: u.name,
                  avatar: u.avatar,
                  color: u.color,
                  online: u.online,
                }))
              );
            }
            break;
          case 'ACTIVE_USERS':
            setActiveUsers(
              ((data.users as ActiveUser[]) || []).map((u) => ({
                id: u.id,
                name: u.name,
                avatar: u.avatar,
                color: u.color,
                online: u.online,
              }))
            );
            break;
          case 'AUDIO_SAVED':
            setVoiceNotes((prev) =>
              prev.some((n) => n.msgId === data.msgId)
                ? prev
                : [
                    {
                      msgId: data.msgId!,
                      status: 'SAVED',
                      expiresAt: 0,
                      timestamp: Date.now(),
                    },
                    ...prev,
                  ]
            );
            break;
          case 'AUDIO_DECODED':
            setVoiceNotes((prev) =>
              prev.map((n) =>
                n.msgId === data.msgId
                  ? { ...n, rms: data.dsp_rms }
                  : n
              )
            );
            break;
          case 'TRANSCRIPTION_READY':
            setVoiceNotes((prev) =>
              prev.map((n) =>
                n.msgId === data.msgId
                  ? {
                      ...n,
                      status: 'COMPLETED',
                      transcription: data.transcription,
                      expiresAt:
                        data.expiresAt || Date.now() + 30000,
                    }
                  : n
              )
            );
            break;
          case 'TRANSCRIPTION_EXPIRED':
            setVoiceNotes((prev) =>
              prev.map((n) =>
                n.msgId === data.msgId
                  ? { ...n, status: 'EXPIRED', expiresAt: 0 }
                  : n
              )
            );
            break;
          case 'STATS_UPDATE':
            setStats({
              activeConnections: data.activeConnections ?? 0,
              totalVoiceNotes: data.totalVoiceNotes ?? 0,
              totalTranscriptions: data.totalTranscriptions ?? 0,
              activeTranscriptions: data.activeTranscriptions ?? 0,
              lastInferenceLatencyMs: data.lastInferenceLatencyMs ?? 0,
              lastWorkerLatencyMs: data.lastWorkerLatencyMs ?? 0,
              lastLlmLatencyMs: data.lastLlmLatencyMs ?? 0,
              lastMirRoundTripLatencyMs: data.lastMirRoundTripLatencyMs ?? 0,
              activeMirRequests: data.activeMirRequests ?? 0,
              totalMirResponses: data.totalMirResponses ?? 0,
              cachedItemsCount: data.cachedItemsCount ?? 0,
              decodeQueueDepth: data.decodeQueueDepth ?? 0,
              dispatchQueueDepth: data.dispatchQueueDepth ?? 0,
              ioQueueDepth: data.ioQueueDepth ?? 0,
              delayedExecutorWork: data.delayedExecutorWork ?? 0,
              failedWork: data.failedWork ?? 0,
              inFlightTranscriptions: data.inFlightTranscriptions ?? 0,
            });
            break;
          case 'SYSTEM_LOG':
            setSystemLogs((prev) => [
              ...prev.slice(-99),
              {
                timestamp: data.timestamp || Date.now(),
                message: data.message ?? '',
                id: uid(),
              },
            ]);
            break;
          case 'IDENTIFIED':
            break;
          case 'PENDING':
            if (data.msgId) {
              setVoiceNotes((prev) =>
                prev.map((n) =>
                  n.msgId === data.msgId
                    ? { ...n, status: 'PENDING' }
                    : n
                )
              );
            }
            break;
          case 'ERROR':
            if (data.msgId) {
              setVoiceNotes((prev) =>
                prev.map((n) =>
                  n.msgId === data.msgId
                    ? {
                        ...n,
                        status: 'ERROR',
                        transcription: `[Error: ${data.detail}]`,
                        expiresAt: 0,
                      }
                    : n
                )
              );
            }
            break;
          case 'CHAT_MESSAGE': {
            const msgId = data.msgId as string;
            const text = data.text as string;
            const from = data.from as string;
            if (msgId && typeof text === 'string' && typeof from === 'string') {
              setTypingUsers((prev) => prev.filter((user) => user.id !== from));
              setChatMessages((prev) => [
                ...prev,
                {
                  msgId: msgId,
                  text: text,
                  from: from,
                  timestamp: data.timestamp || Date.now(),
                },
              ]);
            }
            break;
          }
          case 'TYPING_UPDATE': {
            const id = data.clientId as string;
            const name = (data.name as string) || id;
            const typing = data.typing === true;
            const isBot = data.isBot === true;
            if (!id || id === clientIdRef.current) break;

            setTypingUsers((prev) => {
              const withoutUser = prev.filter((user) => user.id !== id);
              if (!typing) return withoutUser;
              return [
                ...withoutUser,
                { id, name, isBot, updatedAt: Date.now() },
              ];
            });
            break;
          }
        }
      } catch (e) {
        console.error('WS parse error:', e);
      }
    };
  }, []);

  useEffect(() => {
    connect();
    return () => {
      wsRef.current?.close();
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
      }
    };
  }, [connect]);

  const send = useCallback((msg: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

    const identify = useCallback(
        (kind: IdentityKind, adminToken?: string) => {
            send({ action: 'IDENTIFY', kind, ...(adminToken && { adminToken }) });
        },
        [send]
    );
  const getMessages = useCallback(
    () => send({ action: 'GET_MESSAGES' }),
    [send]
  );
  const getStats = useCallback(
    () => send({ action: 'GET_STATS' }),
    [send]
  );
  const transcribe = useCallback(
    (msgId: string) => {
      setVoiceNotes((prev) =>
        prev.map((n) =>
          n.msgId === msgId
            ? { ...n, status: 'PENDING', transcription: null }
            : n
        )
      );
      send({ action: 'TRANSCRIBE', msgId });
    },
    [send]
  );
  const getAudio = useCallback(
    (msgId: string) => send({ action: 'GET_AUDIO', msgId }),
    [send]
  );

  const sendAudioBinary = useCallback(async (blob: Blob) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(await blob.arrayBuffer());
    }
  }, []);

  const sendChatMessage = useCallback(
    (text: string) => send({ action: 'SEND_CHAT', text }),
    [send]
  );

  const sendTyping = useCallback(
    (typing: boolean) => send({ action: 'TYPING', typing }),
    [send]
  );

  useEffect(() => {
    const interval = window.setInterval(() => {
      const now = Date.now();
      setTypingUsers((prev) =>
        prev.filter((user) => now - user.updatedAt < (user.isBot ? 120_000 : 6_000))
      );
    }, 2000);

    return () => window.clearInterval(interval);
  }, []);

  const clearLogs = useCallback(() => setSystemLogs([]), []);

  return {
    connected,
    clientId,
    voiceNotes,
    chatMessages,
    typingUsers,
    stats,
    systemLogs,
    activeUsers,
    identify,
    getMessages,
    getStats,
    transcribe,
    getAudio,
    sendAudioBinary,
    sendChatMessage,
    sendTyping,
    clearLogs,
    setVoiceNotes,
  };
}

// ─── Inline playAudioURL (used by WS binary handler) ──────────────────────

let audioPlayerRef: HTMLAudioElement | null = null;
let playingNoteIdRef: string | null = null;
let progressRafRef: number | null = null;
let onPlaybackEnded: ((msgId: string) => void) | null = null;
let onPlaybackStarted: ((msgId: string) => void) | null = null;

export function registerAudioPlayer(
  player: HTMLAudioElement | null,
  onEnded: (msgId: string) => void,
  onStarted?: (msgId: string) => void
) {
  audioPlayerRef = player;
  onPlaybackEnded = onEnded;
  onPlaybackStarted = onStarted ?? null;
}

function playAudioURL(msgId: string, url: string) {
  const audio = audioPlayerRef;
  if (!audio) return;

  if (playingNoteIdRef !== null && onPlaybackEnded) {
    onPlaybackEnded(playingNoteIdRef);
  }

  audio.src = url;
  audio.onended = () => {
    if (playingNoteIdRef === msgId) {
      if (progressRafRef !== null) {
        cancelAnimationFrame(progressRafRef);
        progressRafRef = null;
      }
      playingNoteIdRef = null;
      if (onPlaybackEnded) onPlaybackEnded(msgId);
    }
  };
  audio
    .play()
    .then(() => {
      playingNoteIdRef = msgId;
      // Notify the UI hook about playback start so it updates state
      if (onPlaybackStarted) onPlaybackStarted(msgId);
    })
    .catch((e) => console.error('Playback failed:', e));
}
