import { Activity } from 'lucide-react';
import type { TabKind } from '../../types';
import { ConnectionStatus } from '../shared/ConnectionStatus';

interface NavbarProps {
  activeTab: TabKind;
  onTabChange: (tab: TabKind) => void;
  connected: boolean;
  clientId: string;
}

export function Navbar({ activeTab, onTabChange, connected, clientId }: NavbarProps) {
  return (
    <header className="navbar">
      <div className="navbar-brand">
        <div className="navbar-brand-icon">
          <Activity size={18} />
        </div>
        <div className="navbar-brand-text">
          <h1>Comm-Link</h1>
          <p>Audio Pipeline & Cache Orchestrator</p>
        </div>
      </div>

      <div className="navbar-tabs">
        <button
          className={`navbar-tab${activeTab === 'client' ? ' active' : ''}`}
          onClick={() => onTabChange('client')}
        >
          Voice Notes
        </button>
        <button
          className={`navbar-tab${activeTab === 'admin' ? ' active' : ''}`}
          onClick={() => onTabChange('admin')}
        >
          Admin Monitor
        </button>
      </div>

      <ConnectionStatus connected={connected} clientId={clientId} />
    </header>
  );
}