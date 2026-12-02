import { useEffect, useState } from 'react';
import { ThumbsUp, ThumbsDown } from 'lucide-react';
import { useSSEChat } from './hooks/useSSEChat.js';
import Sidebar from './components/Sidebar.jsx';
import ChatWindow from './components/ChatWindow.jsx';
import CitationDrawer from './components/CitationDrawer.jsx';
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

  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('neo-theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('neo-theme', theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));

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
      <div className="flex items-center gap-1.5 ml-auto">
        <button
          type="button"
          title="Helpful & accurate"
          onClick={() => handleThumbsUp(message)}
          className={`p-1.5 rounded-lg border text-xs transition cursor-pointer ${
            rating === 'up'
              ? 'border-emerald-500/50 bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
              : 'border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 hover:text-emerald-700 dark:hover:text-emerald-300 hover:border-zinc-300 dark:hover:border-zinc-700'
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
              ? 'border-rose-500/50 bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300'
              : 'border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 hover:text-rose-700 dark:hover:text-rose-300 hover:border-zinc-300 dark:hover:border-zinc-700'
          }`}
        >
          <ThumbsDown className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  };

  return (
    <div className="flex h-screen overflow-hidden bg-[#F2F1ED] dark:bg-[#131210] text-zinc-900 dark:text-[#F3EFEA] transition-colors">
      <Sidebar
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelect={selectConversation}
        onNewChat={startNewChat}
        onDelete={deleteConversation}
        onOpenMonitor={() => setMonitorOpen(true)}
        theme={theme}
        onToggleTheme={toggleTheme}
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
        theme={theme}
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
