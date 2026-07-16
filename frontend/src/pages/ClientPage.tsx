import { useWS } from '../context/WebSocketContext';
import { useAudioPlayback } from '../hooks/useAudioPlayback';
import { RecorderCard } from '../components/client/RecorderCard';
import { VoiceNotesList } from '../components/client/VoiceNotesList';

export function ClientPage() {
  const { connected, voiceNotes, chatMessages, typingUsers, activeUsers, transcribe, getAudio, sendAudioBinary, sendChatMessage, sendTyping } =
    useWS();
  const { playingNoteId, playbackProgress, audioPlayerRef, playPause, seek } =
    useAudioPlayback();

  return (
    <>
      {/* Hidden audio element for playback */}
      <audio ref={audioPlayerRef} style={{ display: 'none' }} />

      <div className="client-layout fade-in">
        <RecorderCard
          connected={connected}
          onAudioBlob={(blob) => sendAudioBinary(blob)}
        />

        <VoiceNotesList
          voiceNotes={voiceNotes}
          chatMessages={chatMessages}
          typingUsers={typingUsers}
          activeUsers={activeUsers}
          playingNoteId={playingNoteId}
          playbackProgress={playbackProgress}
          onPlayPause={(note) => playPause(note, getAudio)}
          onSeek={(note, fraction) => seek(note, fraction, getAudio)}
          onTranscribe={transcribe}
          onSendMessage={sendChatMessage}
          onTypingChange={sendTyping}
        />
      </div>
    </>
  );
}
