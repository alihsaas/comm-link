import { useState, useRef, useCallback, useEffect } from 'react';
import { fmt } from '../lib/utils';

export interface UseRecorderReturn {
  isRecording: boolean;
  recordingTime: number;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  startRecording: () => Promise<void>;
  stopRecording: () => void;
}

export function useRecorder(
  onAudioBlob: (blob: Blob) => void
): UseRecorderReturn {
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(
    null
  );
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  // Setup visualizer when stream is available and we're recording
  useEffect(() => {
    if (isRecording && streamRef.current) {
      setupVisualizer(streamRef.current);
    }
  }, [isRecording]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (recordingIntervalRef.current) {
        clearInterval(recordingIntervalRef.current);
      }
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      if (audioContextRef.current) {
        audioContextRef.current.close();
      }
    };
  }, []);

  const setupVisualizer = useCallback((stream: MediaStream) => {
    if (!canvasRef.current) {
      console.warn('Canvas not ready for visualizer');
      return;
    }
    const ctx = new (window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext)();
    audioContextRef.current = ctx;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    ctx.createMediaStreamSource(stream).connect(analyser);

    const canvas = canvasRef.current;
    const c = canvas.getContext('2d')!;
    const bufLen = analyser.frequencyBinCount;
    const data = new Uint8Array(bufLen);

    const draw = () => {
      animationFrameRef.current = requestAnimationFrame(draw);
      analyser.getByteFrequencyData(data);
      const { width: W, height: H } = canvas;
      c.clearRect(0, 0, W, H);

      const barW = (W / bufLen) * 2.2;
      const grad = c.createLinearGradient(0, H, 0, 0);
      grad.addColorStop(0, '#7c3aed');
      grad.addColorStop(0.5, '#8b5cf6');
      grad.addColorStop(1, '#22d3ee');

      let x = 0;
      for (let i = 0; i < bufLen; i++) {
        const h = (data[i] / 255) * H * 0.9;
        c.fillStyle = grad;
        if (c.roundRect) {
          c.beginPath();
          c.roundRect(x, H - h, Math.max(1, barW - 2), h, Math.min(3, barW / 2));
          c.fill();
        } else {
          // Fallback for browsers without roundRect support
          const radius = Math.min(3, barW / 2);
          const y = H - h;
          const width = Math.max(1, barW - 2);
          c.beginPath();
          c.moveTo(x + radius, y);
          c.lineTo(x + width - radius, y);
          c.quadraticCurveTo(x + width, y, x + width, y + radius);
          c.lineTo(x + width, y + h - radius);
          c.quadraticCurveTo(x + width, y + h, x + width - radius, y + h);
          c.lineTo(x + radius, y + h);
          c.quadraticCurveTo(x, y + h, x, y + h - radius);
          c.lineTo(x, y + radius);
          c.quadraticCurveTo(x, y, x + radius, y);
          c.closePath();
          c.fill();
        }
        x += barW;
      }
    };
    draw();
  }, []);

  const startRecording = useCallback(async () => {
    audioChunksRef.current = [];
    setRecordingTime(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: 48000,
          sampleSize: 16,
          channelCount: 1,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });

      streamRef.current = stream;

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        '',
      ];
      const mimeType =
        preferredTypes.find(
          (t) => !t || MediaRecorder.isTypeSupported(t)
        ) ?? '';

      let mr: MediaRecorder;
      try {
        mr = new MediaRecorder(stream, {
          mimeType: mimeType || undefined,
          audioBitsPerSecond: 128_000,
        });
      } catch {
        mr = new MediaRecorder(stream);
      }

      mediaRecorderRef.current = mr;

      mr.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        const blob = new Blob(audioChunksRef.current, {
          type: 'audio/webm',
        });
        onAudioBlob(blob);
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        audioContextRef.current?.close();
        audioContextRef.current = null;
        if (animationFrameRef.current) {
          cancelAnimationFrame(animationFrameRef.current);
        }
      };

      mr.start();
      setIsRecording(true);
      recordingIntervalRef.current = setInterval(
        () => setRecordingTime((t) => t + 1),
        1000
      );
    } catch {
      alert('Microphone access is required to record voice notes.');
    }
  }, [onAudioBlob]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (recordingIntervalRef.current) {
        clearInterval(recordingIntervalRef.current);
        recordingIntervalRef.current = null;
      }
    }
  }, [isRecording]);

  return {
    isRecording,
    recordingTime,
    canvasRef,
    startRecording,
    stopRecording,
  };
}