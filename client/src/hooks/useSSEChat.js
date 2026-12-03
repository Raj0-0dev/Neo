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
  const [projects, setProjects] = useState([
    { id: 'mwi', name: 'MWI Enterprise Investigation', is_default: true, uploaded_file_count: 0 },
  ]);
  const [activeProjectId, setActiveProjectId] = useState(() => {
    try {
      return localStorage.getItem('neo-project-id') || 'mwi';
    } catch {
      return 'mwi';
    }
  });
  const [projectFiles, setProjectFiles] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [error, setError] = useState(null);
  const abortRef = useRef(null);

  const loadProjects = useCallback(async () => {
    try {
      const res = await fetch('/api/projects');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.projects) && data.projects.length > 0) {
        setProjects(data.projects);
        setActiveProjectId((curr) =>
          data.projects.some((p) => p.id === curr) ? curr : 'mwi',
        );
      }
    } catch {
      // Non-fatal on initial load
    }
  }, []);

  const loadProjectFiles = useCallback(async (projectId) => {
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/files`);
      if (!res.ok) {
        setProjectFiles([]);
        return;
      }
      const data = await res.json();
      setProjectFiles(data.files || []);
    } catch {
      setProjectFiles([]);
    }
  }, []);

  const loadConversations = useCallback(async (projectId = activeProjectId) => {
    try {
      const res = await fetch(`/api/conversations?projectId=${encodeURIComponent(projectId)}`);
      if (!res.ok) return;
      const data = await res.json();
      setConversations(data.conversations || []);
    } catch {
      // Non-fatal on initial load
    }
  }, [activeProjectId]);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    try {
      localStorage.setItem('neo-project-id', activeProjectId);
    } catch {
      // Ignore storage errors
    }
    loadConversations(activeProjectId);
    loadProjectFiles(activeProjectId);
  }, [activeProjectId, loadConversations, loadProjectFiles]);

  const selectProject = useCallback((projectId) => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setIsStreaming(false);
    }
    setActiveProjectId(projectId);
    setActiveConversationId(null);
    setMessages([]);
    setError(null);
  }, []);

  const createProject = useCallback(
    async ({ name, description = '' }) => {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Failed to create project',
        );
      }
      await loadProjects();
      selectProject(data.project.id);
      return data.project;
    },
    [loadProjects, selectProject],
  );

  const deleteProject = useCallback(
    async (projectId) => {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) return;
      await loadProjects();
      if (activeProjectId === projectId) {
        selectProject('mwi');
      }
    },
    [activeProjectId, loadProjects, selectProject],
  );

  const uploadProjectFiles = useCallback(
    async (files) => {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(activeProjectId)}/files`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ files }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to upload files');
      }
      setProjectFiles(data.files || []);
      await loadProjects();
      return data;
    },
    [activeProjectId, loadProjects],
  );

  const deleteProjectFile = useCallback(
    async (fileId) => {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(activeProjectId)}/files/${encodeURIComponent(fileId)}`,
        { method: 'DELETE' },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        await loadProjectFiles(activeProjectId);
        await loadProjects();
        if (res.status === 404) return;
        throw new Error(data.error || 'Failed to delete file');
      }
      setProjectFiles(data.files || []);
      await loadProjects();
    },
    [activeProjectId, loadProjectFiles, loadProjects],
  );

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
            projectId: activeProjectId,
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
                    isError: true,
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
    [activeConversationId, activeProjectId, isStreaming, loadConversations],
  );

  const retryLastQuery = useCallback(() => {
    if (isStreaming) return;
    const lastUserIdx = [...messages].reverse().findIndex((m) => m.role === 'user');
    if (lastUserIdx === -1) return;
    const actualUserIdx = messages.length - 1 - lastUserIdx;
    const queryText = messages[actualUserIdx]?.content;
    if (!queryText) return;

    setError(null);
    setMessages((prev) => prev.slice(0, actualUserIdx));
    setTimeout(() => {
      sendMessage(queryText);
    }, 0);
  }, [isStreaming, messages, sendMessage]);

  const updateMessageFeedback = useCallback((messageId, feedback) => {
    setMessages((prev) =>
      prev.map((m) => (m._id === messageId ? { ...m, feedback } : m)),
    );
  }, []);

  return {
    projects,
    activeProjectId,
    projectFiles,
    selectProject,
    createProject,
    deleteProject,
    uploadProjectFiles,
    deleteProjectFile,
    conversations,
    activeConversationId,
    messages,
    isStreaming,
    statusText,
    error,
    sendMessage,
    retryLastQuery,
    stopStreaming,
    selectConversation,
    startNewChat,
    deleteConversation,
  };
}
