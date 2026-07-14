import { Mic, Square } from 'lucide-react';
import { fmt } from '../../lib/utils';

interface VisualizerCanvasProps {
  isRecording: boolean;
  recordingTime: number;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
}

export function VisualizerCanvas({
  isRecording,
  recordingTime,
  canvasRef,
}: VisualizerCanvasProps) {
  return (
    <div className="visualizer-wrap">
      {!isRecording ? (
        <div className="visualizer-idle">
          <Mic size={28} />
          <span>Click record to start capture</span>
        </div>
      ) : (
        <canvas ref={canvasRef} width={400} height={130} />
      )}
      {isRecording && (
        <div className="visualizer-timer">
          <span className="rec-dot" />
          {fmt(recordingTime)}
        </div>
      )}
    </div>
  );
}