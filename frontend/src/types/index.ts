// ─── Domain Types ──────────────────────────────────────────────────────────

export interface VoiceNote {
  msgId: string;
  status: 'SAVED' | 'PENDING' | 'COMPLETED' | 'EXPIRED' | 'FAILED' | 'ERROR';
  transcription?: string | null;
  expiresAt: number;
  filePath?: string;
  timestamp: number;
  audioUrl?: string;
  rms?: number;
  waveform?: number[];       // normalised amplitude bars 0-1
  audioDurationS?: number;   // decoded duration in seconds
}

export interface ChatMessage {
  msgId: string;
  text: string;
  from: string;
  timestamp: number;
}

export interface ActiveUser {
  id: string;
  name: string;
  avatar?: string;
  color?: string;
  online?: boolean;
}

export interface TypingUser {
  id: string;
  name: string;
  isBot?: boolean;
  updatedAt: number;
}
export interface SystemLog {
  timestamp: number;
  message: string;
  id: string;
}

export interface PipelineStats {
  activeConnections: number;
  totalVoiceNotes: number;
  cacheHits: number;
  cacheMisses: number;
  totalTranscriptions: number;
  activeTranscriptions: number;
  lastInferenceLatencyMs: number;
  lastWorkerLatencyMs: number;
  cachedItemsCount: number;
}

export const INITIAL_STATS: PipelineStats = {
  activeConnections: 0,
  totalVoiceNotes: 0,
  cacheHits: 0,
  cacheMisses: 0,
  totalTranscriptions: 0,
  activeTranscriptions: 0,
  lastInferenceLatencyMs: 0,
  lastWorkerLatencyMs: 0,
  cachedItemsCount: 0,
};

export type TabKind = 'client' | 'admin';
export type IdentityKind = 'CLIENT' | 'ADMIN';

export interface WSMessage {
  action: string;
  kind?: IdentityKind;
  msgId?: string;
  [key: string]: unknown;
}

export interface WSEvent {
  event: string;
  msgId?: string;
  clientId?: string;
  messages?: VoiceNote[];
  chatMessages?: ChatMessage[];
  transcription?: string;
  expiresAt?: number;
  dsp_rms?: number;
  activeConnections?: number;
  totalVoiceNotes?: number;
  cacheHits?: number;
  cacheMisses?: number;
  totalTranscriptions?: number;
  activeTranscriptions?: number;
  lastInferenceLatencyMs?: number;
  lastWorkerLatencyMs?: number;
  cachedItemsCount?: number;
  timestamp?: number;
  message?: string;
  detail?: string;
  text?: string;
  from?: string;
  activeUsers?: ActiveUser[];
  users?: ActiveUser[];
  typing?: boolean;
  isBot?: boolean;
  name?: string;
  [key: string]: unknown;
}
