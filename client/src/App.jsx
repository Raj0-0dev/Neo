import { useState } from 'react';
import { ThumbsUp, ThumbsDown } from 'lucide-react';
import { useSSEChat } from './hooks/useSSEChat.js';
import Sidebar from './components/Sidebar.jsx';
import ChatWindow from './components/ChatWindow.jsx';
import CitationDrawer from './components/CitationDrawer.jsx';
import GroundingBadge from './components/GroundingBadge.jsx';
import FeedbackModal from './components/FeedbackModal.jsx';
import MonitorModal from './components/MonitorModal.jsx';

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
    updateMessageFeedback,
  } = useSSEChat();

  const [activeCitation, setActiveCitation] = useState(null);
  const [feedbackTarget, setFeedbackTarget] = useState(null);
  const [monitorOpen, setMonitorOpen] = useState(false);

  const handleThumbsUp = async (message) => {
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messageId: message._id,
          rating: 'up',
          category: 'accurate',
        }),
      });
      if (res.ok) {
        const data = await res.json();
        updateMessageFeedback(message._id, data.feedback);
      }
    } catch {
      // Ignore transient network errors
    }
  };

  const renderMessageFooter = (message) => {
    if (!message._id || String(message._id).startsWith('temp-')) return null;
    const rating = message.feedback?.rating;

    return (
      <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between gap-3">
        <GroundingBadge verification={message.verification} />

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            title="Helpful & accurate"
            onClick={() => handleThumbsUp(message)}
            className={`p-1.5 rounded-lg border text-xs transition cursor-pointer ${
              rating === 'up'
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-800 text-slate-400 hover:text-emerald-300 hover:border-slate-700'
            }`}
          >
            <ThumbsUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Report issue"
            onClick={() => setFeedbackTarget(message)}
            className={`p-1.5 rounded-lg border text-xs transition cursor-pointer ${
              rating === 'down'
                ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                : 'border-slate-800 text-slate-400 hover:text-rose-300 hover:border-slate-700'
            }`}
          >
            <ThumbsDown className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-screen overflow-hidden bg-slate-950 text-slate-100">
      <Sidebar
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelect={selectConversation}
        onNewChat={startNewChat}
        onDelete={deleteConversation}
        onOpenMonitor={() => setMonitorOpen(true)}
      />

      <ChatWindow
        messages={messages}
        isStreaming={isStreaming}
        statusText={statusText}
        error={error}
        onSend={sendMessage}
        onStop={stopStreaming}
        onSelectCitation={setActiveCitation}
        renderMessageFooter={renderMessageFooter}
      />

      <CitationDrawer
        citation={activeCitation}
        onClose={() => setActiveCitation(null)}
      />

      <FeedbackModal
        message={feedbackTarget}
        onClose={() => setFeedbackTarget(null)}
        onSubmitted={updateMessageFeedback}
      />

      <MonitorModal
        open={monitorOpen}
        onClose={() => setMonitorOpen(false)}
      />
    </div>
  );
}
