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

  useEffect(() => {
    if (!connected) return;
    const kind: IdentityKind = activeTab === 'admin' ? 'ADMIN' : 'CLIENT';
    const adminToken = (import.meta.env.VITE_ADMIN_TOKEN as string | undefined) || 
                       localStorage.getItem('adminToken') ||
                       undefined;
    identify(kind, adminToken);
    getMessages();
    if (activeTab === 'admin') getStats();
  }, [activeTab, connected, identify, getMessages, getStats]);

  useEffect(() => {
    if (!connected || activeTab !== 'admin') return;

    const statsTimer = window.setInterval(getStats, 1000);
    return () => window.clearInterval(statsTimer);
  }, [activeTab, connected, getStats]);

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