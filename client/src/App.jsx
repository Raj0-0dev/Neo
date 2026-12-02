import { useState } from 'react';
import { useSSEChat } from './hooks/useSSEChat.js';
import Sidebar from './components/Sidebar.jsx';
import ChatWindow from './components/ChatWindow.jsx';
import CitationDrawer from './components/CitationDrawer.jsx';

export default function App() {
  const {
    conversations,
    activeConversationId,
    messages,
    isStreaming,
    statusText,
    error,
    sendMessage,
    stopStreaming,
    selectConversation,
    startNewChat,
    deleteConversation,
  } = useSSEChat();

  const [activeCitation, setActiveCitation] = useState(null);

  return (
    <div className="flex h-screen overflow-hidden bg-slate-950 text-slate-100">
      <Sidebar
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelect={selectConversation}
        onNewChat={startNewChat}
        onDelete={deleteConversation}
      />

      <ChatWindow
        messages={messages}
        isStreaming={isStreaming}
        statusText={statusText}
        error={error}
        onSend={sendMessage}
        onStop={stopStreaming}
        onSelectCitation={setActiveCitation}
      />

      <CitationDrawer
        citation={activeCitation}
        onClose={() => setActiveCitation(null)}
      />
    </div>
  );
}
