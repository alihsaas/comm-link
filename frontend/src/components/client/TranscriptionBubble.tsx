interface TranscriptionBubbleProps {
  transcription: string;
}

export function TranscriptionBubble({ transcription }: TranscriptionBubbleProps) {
  return (
    <div className="transcription-bubble">
      &ldquo;{transcription}&rdquo;
    </div>
  );
}