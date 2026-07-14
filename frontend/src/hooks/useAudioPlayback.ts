import { useState, useRef, useCallback, useEffect } from 'react';
import type { VoiceNote } from '../types';
import { registerAudioPlayer } from './useWebSocket';

export interface UseAudioPlaybackReturn {
  playingNoteId: string | null;
  playbackProgress: number; // 0-1
  audioPlayerRef: React.RefObject<HTMLAudioElement | null>;
  playPause: (note: VoiceNote, onGetAudio?: (msgId: string) => void) => void;
  seek: (note: VoiceNote, fraction: number, onGetAudio?: (msgId: string) => void) => void;
  stopPlayback: () => void;
}

export function useAudioPlayback(): UseAudioPlaybackReturn {
  const [playingNoteId, setPlayingNoteId] = useState<string | null>(null);
  const [playbackProgress, setPlaybackProgress] = useState(0);

  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const playingNoteIdRef = useRef<string | null>(null);
  const progressRafRef = useRef<number | null>(null);

  const stopProgressRaf = useCallback(() => {
    if (progressRafRef.current !== null) {
      cancelAnimationFrame(progressRafRef.current);
      progressRafRef.current = null;
    }
  }, []);

  const startProgressTracking = useCallback((msgId: string) => {
    const tick = () => {
      const audio = audioPlayerRef.current;
      if (!audio || playingNoteIdRef.current !== msgId) return;
      const dur = audio.duration;
      if (dur && dur > 0) {
        setPlaybackProgress(audio.currentTime / dur);
      }
      progressRafRef.current = requestAnimationFrame(tick);
    };
    progressRafRef.current = requestAnimationFrame(tick);
  }, []);

  const stopPlayback = useCallback(() => {
    stopProgressRaf();
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
    }
    playingNoteIdRef.current = null;
    setPlayingNoteId(null);
    setPlaybackProgress(0);
  }, [stopProgressRaf]);

  // Register with WebSocket for playback state sync
  useEffect(() => {
    registerAudioPlayer(
      audioPlayerRef.current,
      (msgId) => {
        // Called when playback ends (from WS handler)
        stopProgressRaf();
        playingNoteIdRef.current = null;
        setPlayingNoteId(null);
        setPlaybackProgress(0);
      },
      (msgId) => {
        // Called when playback starts externally (from GET_AUDIO response)
        playingNoteIdRef.current = msgId;
        setPlayingNoteId(msgId);
        startProgressTracking(msgId);
      }
    );
  }, [stopProgressRaf, startProgressTracking]);

  // Cleanup RAF on unmount
  useEffect(() => {
    return () => {
      if (progressRafRef.current !== null) {
        cancelAnimationFrame(progressRafRef.current);
      }
    };
  }, []);

  const playAudioURL = useCallback(
    (msgId: string, url: string) => {
      const audio = audioPlayerRef.current;
      if (!audio) return;
      stopPlayback();
      audio.src = url;
      audio.onended = () => {
        if (playingNoteIdRef.current === msgId) {
          stopProgressRaf();
          playingNoteIdRef.current = null;
          setPlayingNoteId(null);
          setPlaybackProgress(0);
        }
      };
      audio
        .play()
        .then(() => {
          playingNoteIdRef.current = msgId;
          setPlayingNoteId(msgId);
          startProgressTracking(msgId);
        })
        .catch((e) => console.error('Playback failed:', e));
    },
    [stopPlayback, stopProgressRaf, startProgressTracking]
  );

  const playPause = useCallback(
    (note: VoiceNote, onGetAudio?: (msgId: string) => void) => {
      if (playingNoteId === note.msgId) {
        stopPlayback();
      } else if (note.audioUrl) {
        playAudioURL(note.msgId, note.audioUrl);
      } else if (onGetAudio) {
        onGetAudio(note.msgId);
      }
    },
    [playingNoteId, stopPlayback, playAudioURL]
  );

  const seek = useCallback(
    (note: VoiceNote, fraction: number, onGetAudio?: (msgId: string) => void) => {
      const audio = audioPlayerRef.current;
      if (!audio) return;

      if (playingNoteId === note.msgId && audio.duration) {
        // Already playing this note — seek directly
        audio.currentTime = fraction * audio.duration;
        setPlaybackProgress(fraction);
      } else {
        // Not playing — load and start, then seek once metadata is available
        if (!note.audioUrl) {
          if (onGetAudio) onGetAudio(note.msgId);
          return;
        }
        stopPlayback();
        audio.src = note.audioUrl;
        audio.onended = () => {
          if (playingNoteIdRef.current === note.msgId) {
            stopProgressRaf();
            playingNoteIdRef.current = null;
            setPlayingNoteId(null);
            setPlaybackProgress(0);
          }
        };
        const onCanPlay = () => {
          audio.removeEventListener('canplay', onCanPlay);
          if (audio.duration) {
            audio.currentTime = fraction * audio.duration;
          }
        };
        audio.addEventListener('canplay', onCanPlay);
        audio
          .play()
          .then(() => {
            playingNoteIdRef.current = note.msgId;
            setPlayingNoteId(note.msgId);
            startProgressTracking(note.msgId);
          })
          .catch((e) => console.error('Playback failed:', e));
      }
    },
    [playingNoteId, stopPlayback, stopProgressRaf, startProgressTracking]
  );

  return {
    playingNoteId,
    playbackProgress,
    audioPlayerRef,
    playPause,
    seek,
    stopPlayback,
  };
}