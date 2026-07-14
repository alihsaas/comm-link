import { Wifi, WifiOff } from 'lucide-react';

interface ConnectionStatusProps {
  connected: boolean;
  clientId: string;
}

export function ConnectionStatus({ connected, clientId }: ConnectionStatusProps) {
  return (
    <div className={`navbar-status${connected ? ' connected' : ' disconnected'}`}>
      <span className="dot" />
      {connected ? (
        <>
          <Wifi size={12} />
          {clientId || 'CONNECTED'}
        </>
      ) : (
        <>
          <WifiOff size={12} />
          DISCONNECTED
        </>
      )}
    </div>
  );
}