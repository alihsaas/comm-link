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
  waveform?: number[];  
  audioDurationS?: number;   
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
  totalTranscriptions: number;
  activeTranscriptions: number;
  lastInferenceLatencyMs: number;
  lastWorkerLatencyMs: number;
  lastLlmLatencyMs: number;
  lastMirRoundTripLatencyMs: number;
  activeMirRequests: number;
  totalMirResponses: number;
  cachedItemsCount: number;
  decodeQueueDepth: number;
  dispatchQueueDepth: number;
  ioQueueDepth: number;
  delayedExecutorWork: number;
  failedWork: number;
  inFlightTranscriptions: number;
}

export const INITIAL_STATS: PipelineStats = {
  activeConnections: 0,
  totalVoiceNotes: 0,
  totalTranscriptions: 0,
  activeTranscriptions: 0,
  lastInferenceLatencyMs: 0,
  lastWorkerLatencyMs: 0,
  lastLlmLatencyMs: 0,
  lastMirRoundTripLatencyMs: 0,
  activeMirRequests: 0,
  totalMirResponses: 0,
  cachedItemsCount: 0,
  decodeQueueDepth: 0,
  dispatchQueueDepth: 0,
  ioQueueDepth: 0,
  delayedExecutorWork: 0,
  failedWork: 0,
  inFlightTranscriptions: 0,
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
  totalTranscriptions?: number;
  activeTranscriptions?: number;
  lastInferenceLatencyMs?: number;
  lastWorkerLatencyMs?: number;
  lastLlmLatencyMs?: number;
  lastMirRoundTripLatencyMs?: number;
  activeMirRequests?: number;
  totalMirResponses?: number;
  cachedItemsCount?: number;
  decodeQueueDepth?: number;
  dispatchQueueDepth?: number;
  ioQueueDepth?: number;
  delayedExecutorWork?: number;
  failedWork?: number;
  inFlightTranscriptions?: number;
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
