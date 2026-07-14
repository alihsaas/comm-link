import { useState, useEffect } from 'react';
import type { TabKind, IdentityKind } from './types';
import { WebSocketProvider, useWS } from './context/WebSocketContext';
import { Navbar } from './components/layout/Navbar';
import { Footer } from './components/layout/Footer';
import { ClientPage } from './pages/ClientPage';
import { AdminPage } from './pages/AdminPage';
import './App.css';

function AppContent() {
  const [activeTab, setActiveTab] = useState<TabKind>('client');
  const { connected, clientId, identify, getMessages, getStats } = useWS();

  // Re-identify + refetch when tab changes
  useEffect(() => {
    if (!connected) return;
    const kind: IdentityKind = activeTab === 'admin' ? 'ADMIN' : 'CLIENT';
    identify(kind);
    getMessages();
    if (activeTab === 'admin') getStats();
  }, [activeTab, connected, identify, getMessages, getStats]);

  return (
    <>
      <Navbar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        connected={connected}
        clientId={clientId}
      />

      <main className="main">
        {activeTab === 'client' ? <ClientPage /> : <AdminPage />}
      </main>

      <Footer />
    </>
  );
}

export default function App() {
  return (
    <WebSocketProvider>
      <AppContent />
    </WebSocketProvider>
  );
}