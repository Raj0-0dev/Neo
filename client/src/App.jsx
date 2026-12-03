import { useState } from 'react';
import { useSSEChat } from './hooks/useSSEChat.js';
import Sidebar from './components/Sidebar.jsx';
import ChatWindow from './components/ChatWindow.jsx';
import CitationDrawer from './components/CitationDrawer.jsx';
import ProjectFilesModal from './components/ProjectFilesModal.jsx';

export default function App() {
  const {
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
  } = useSSEChat();

  const [activeCitation, setActiveCitation] = useState(null);
  const [filesModalOpen, setFilesModalOpen] = useState(false);

  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0];

  return (
    <div className="flex h-screen overflow-hidden bg-[#F2F1ED] dark:bg-[#131210] text-zinc-900 dark:text-[#F3EFEA] transition-colors">
      <Sidebar
        projects={projects}
        activeProjectId={activeProjectId}
        projectFilesCount={projectFiles.length}
        onSelectProject={selectProject}
        onCreateProject={createProject}
        onOpenFiles={() => setFilesModalOpen(true)}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelect={selectConversation}
        onNewChat={startNewChat}
        onDelete={deleteConversation}
      />

      <ChatWindow
        activeProject={activeProject}
        projectFilesCount={projectFiles.length}
        onOpenFiles={() => setFilesModalOpen(true)}
        messages={messages}
        isStreaming={isStreaming}
        statusText={statusText}
        error={error}
        onSend={sendMessage}
        onRetry={retryLastQuery}
        onStop={stopStreaming}
        onSelectCitation={setActiveCitation}
      />

      <CitationDrawer
        citation={activeCitation}
        onClose={() => setActiveCitation(null)}
      />

      <ProjectFilesModal
        open={filesModalOpen}
        project={activeProject}
        files={projectFiles}
        onClose={() => setFilesModalOpen(false)}
        onUploadFiles={uploadProjectFiles}
        onDeleteFile={deleteProjectFile}
        onDeleteProject={deleteProject}
      />
    </div>
  );
}
