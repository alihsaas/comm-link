import { useRef, useCallback } from 'react';
import type { VoiceNote } from '../types';
import { computeWaveform } from '../lib/utils';

/**
 * Decode audio from an ArrayBuffer, compute waveform and duration,
 * then store the results in the voiceNotes state via setter callback.
 */
export const decodeAndCacheAudio = async (
  msgId: string,
  arrayBuffer: ArrayBuffer,
  setVoiceNotes: React.Dispatch<React.SetStateAction<VoiceNote[]>>
): Promise<void> => {
  try {
    const tmpCtx = new (window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext)();
    const audioBuffer = await tmpCtx.decodeAudioData(arrayBuffer.slice(0));
    tmpCtx.close();

    const waveform = computeWaveform(audioBuffer, 80);

    setVoiceNotes((prev) =>
      prev.map((n) =>
        n.msgId === msgId
          ? { ...n, waveform, audioDurationS: audioBuffer.duration }
          : n
      )
    );
  } catch (e) {
    console.error(`[${msgId}] Failed to decode audio for waveform:`, e);
  }
};

/**
 * Hook that provides a memoized decodeAndCacheAudio bound to a specific setter.
 */
export function useWaveform(
  setVoiceNotes: React.Dispatch<React.SetStateAction<VoiceNote[]>>
) {
  const setterRef = useRef(setVoiceNotes);
  setterRef.current = setVoiceNotes;

  const decode = useCallback(
    (msgId: string, arrayBuffer: ArrayBuffer) =>
      decodeAndCacheAudio(msgId, arrayBuffer, setterRef.current),
    []
  );

  return { decodeAudio: decode };
}