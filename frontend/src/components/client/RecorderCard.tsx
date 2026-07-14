import { Mic, Square, Volume2, ShieldAlert } from 'lucide-react';
import { VisualizerCanvas } from './VisualizerCanvas';
import { useRecorder } from '../../hooks/useRecorder';

interface RecorderCardProps {
  connected: boolean;
  onAudioBlob: (blob: Blob) => void;
}

export function RecorderCard({ connected, onAudioBlob }: RecorderCardProps) {
  const { isRecording, recordingTime, canvasRef, startRecording, stopRecording } =
    useRecorder(onAudioBlob);

  return (
    <div className={`card recorder-card${isRecording ? ' recording' : ''}`}>
      <div className="recorder-header">
        <h3>New Voice Note</h3>
        <Volume2 size={16} className="icon-muted" />
      </div>

      <VisualizerCanvas
        isRecording={isRecording}
        recordingTime={recordingTime}
        canvasRef={canvasRef}
      />

      {!isRecording ? (
        <button
          className="btn-record"
          onClick={startRecording}
          disabled={!connected}
        >
          <Mic size={18} />
          Start Recording
        </button>
      ) : (
        <button className="btn-stop" onClick={stopRecording}>
          <Square size={18} />
          Stop & Save
        </button>
      )}

      {!connected && (
        <div className="offline-notice">
          <ShieldAlert size={12} />
          Server offline — reconnecting…
        </div>
      )}
    </div>
  );
}