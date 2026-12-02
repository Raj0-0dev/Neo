import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Parse SSE text chunks into { event, data } frames.
 */
function parseSseFrames(buffer) {
  const frames = [];
  const parts = buffer.split('\n\n');
  const remainder = parts.pop() ?? '';

  for (const part of parts) {
    if (!part.trim()) continue;
    let eventName = 'message';
    let dataLines = [];
    for (const line of part.split('\n')) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length > 0) {
      try {
        frames.push({ event: eventName, data: JSON.parse(dataLines.join('\n')) });
      } catch {
        // Ignore malformed partial JSON frame
      }
    }
  }

  return { frames, remainder };
}

/**
 * Hook managing conversation list, message history, SSE streaming, and AbortController.
 */
export function useSSEChat() {
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [error, setError] = useState(null);
  const abortRef = useRef(null);

  const loadConversations = useCallback(async () => {
    try {
      const res = await fetch('/api/conversations');
      if (!res.ok) return;
      const data = await res.json();
      setConversations(data.conversations || []);
    } catch {
      // Non-fatal on initial load
    }
  }, []);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  const selectConversation = useCallback(async (id) => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setIsStreaming(false);
    }
    setError(null);
    setActiveConversationId(id);
    if (!id) {
      setMessages([]);
      return;
    }
    try {
      const res = await fetch(`/api/conversations/${id}`);
      if (!res.ok) throw new Error('Failed to load conversation');
      const data = await res.json();
      setMessages(data.messages || []);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  const startNewChat = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setIsStreaming(false);
    }
    setActiveConversationId(null);
    setMessages([]);
    setStatusText('');
    setError(null);
  }, []);

  const deleteConversation = useCallback(
    async (id) => {
      try {
        const res = await fetch(`/api/conversations/${id}`, { method: 'DELETE' });
        if (!res.ok) return;
        setConversations((prev) => prev.filter((c) => c._id !== id));
        if (activeConversationId === id) {
          setActiveConversationId(null);
          setMessages([]);
        }
      } catch (err) {
        setError(err.message);
      }
    },
    [activeConversationId],
  );

  const stopStreaming = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setIsStreaming(false);
      setStatusText('Stopped by user');
    }
  }, []);

  const sendMessage = useCallback(
    async (text) => {
      const trimmed = text.trim();
      if (!trimmed || isStreaming) return;

      setError(null);
      setIsStreaming(true);
      setStatusText('Connecting to Neo...');

      const tempUserId = `temp-user-${Date.now()}`;
      const tempAssistantId = `temp-assistant-${Date.now()}`;

      setMessages((prev) => [
        ...prev,
        { _id: tempUserId, role: 'user', content: trimmed },
        { _id: tempAssistantId, role: 'assistant', content: '', isStreaming: true },
      ]);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            conversationId: activeConversationId || undefined,
            message: trimmed,
          }),
          signal: controller.signal,
        });

        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || `HTTP ${res.status}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const { frames, remainder } = parseSseFrames(buffer);
          buffer = remainder;

          for (const frame of frames) {
            if (frame.event === 'meta') {
              const newConvId = frame.data.conversationId;
              setActiveConversationId(newConvId);
              loadConversations();
            } else if (frame.event === 'status') {
              setStatusText(frame.data.message || '');
            } else if (frame.event === 'token') {
              const delta = frame.data.delta || '';
              setMessages((prev) =>
                prev.map((m) =>
                  m._id === tempAssistantId ? { ...m, content: m.content + delta } : m,
                ),
              );
            } else if (frame.event === 'done') {
              setMessages((prev) =>
                prev.map((m) =>
                  m._id === tempAssistantId
                    ? {
                        ...m,
                        _id: frame.data.messageId,
                        content: frame.data.answer,
                        citations: frame.data.citations,
                        verification: frame.data.verification,
                        trace: frame.data.trace,
                        isStreaming: false,
                      }
                    : m,
                ),
              );
              setStatusText('');
              loadConversations();
            } else if (frame.event === 'error') {
              throw new Error(frame.data.error || 'Stream error');
            }
          }
        }
      } catch (err) {
        if (err.name !== 'AbortError') {
          setError(err.message);
          setMessages((prev) =>
            prev.map((m) =>
              m._id === tempAssistantId
                ? {
                    ...m,
                    content: m.content || `Error: ${err.message}`,
                    isStreaming: false,
                  }
                : m,
            ),
          );
        }
      } finally {
        abortRef.current = null;
        setIsStreaming(false);
        setStatusText('');
      }
    },
    [activeConversationId, isStreaming, loadConversations],
  );

  const updateMessageFeedback = useCallback((messageId, feedback) => {
    setMessages((prev) =>
      prev.map((m) => (m._id === messageId ? { ...m, feedback } : m)),
    );
  }, []);

  return {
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
  };
}
