import { useEffect, useRef, useState } from 'react';
import {
  Plus,
  MessageSquare,
  Trash2,
  Compass,
  FolderKanban,
  Upload,
  FolderPlus,
  ChevronDown,
  Check,
} from 'lucide-react';

export default function Sidebar({
  projects = [],
  activeProjectId = 'mwi',
  projectFilesCount = 0,
  onSelectProject,
  onCreateProject,
  onOpenFiles,
  conversations,
  activeConversationId,
  onSelect,
  onNewChat,
  onDelete,
}) {
  const [creatingProj, setCreatingProj] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [projBusy, setProjBusy] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0];

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (!newProjName.trim() || projBusy) return;
    setProjBusy(true);
    try {
      await onCreateProject({ name: newProjName.trim() });
      setNewProjName('');
      setCreatingProj(false);
    } finally {
      setProjBusy(false);
    }
  };
  return (
    <aside className="w-60 shrink-0 border-r border-zinc-300/90 dark:border-[#2D2924] bg-[#E8E6E0] dark:bg-[#1A1815] flex flex-col h-screen transition-colors">
      <div className="p-4 border-b border-zinc-300/80 dark:border-[#2D2924]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-600/15 dark:bg-amber-500/10 border border-amber-600/35 dark:border-amber-500/25 flex items-center justify-center">
              <Compass className="w-5 h-5 text-amber-700 dark:text-amber-400" />
            </div>
            <div>
              <h1 className="font-semibold text-zinc-950 dark:text-zinc-100 tracking-tight leading-tight">
                Neo
              </h1>
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                MWI Investigation Workspace
              </p>
            </div>
          </div>
        </div>

        {/* Project Workspace Switcher */}
        <div className="mt-4 pt-3 border-t border-zinc-300/70 dark:border-[#2D2924] space-y-2">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            <span className="flex items-center gap-1">
              <FolderKanban className="w-3.5 h-3.5" />
              Project
            </span>
            <button
              type="button"
              onClick={() => setCreatingProj((v) => !v)}
              title="Create new RAG project"
              className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 hover:underline normal-case font-medium cursor-pointer"
            >
              <FolderPlus className="w-3 h-3" />
              New
            </button>
          </div>

          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setDropdownOpen((v) => !v)}
              className={`w-full flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition cursor-pointer ${
                dropdownOpen
                  ? 'border-amber-500/70 bg-[#131210] text-zinc-100 shadow-sm'
                  : 'border-[#302C26] bg-[#131210] hover:border-[#4A433A] text-zinc-100'
              }`}
            >
              <span className="truncate">{activeProject?.name || 'Select project'}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 shrink-0 text-zinc-400 transition-transform ${
                  dropdownOpen ? 'rotate-180 text-amber-400' : ''
                }`}
              />
            </button>

            {dropdownOpen && (
              <div className="absolute left-0 right-0 mt-1.5 z-40 rounded-xl border border-[#3D3730] bg-[#1F1D19] shadow-2xl py-1 max-h-56 overflow-y-auto">
                {projects.map((p) => {
                  const isSelected = p.id === activeProjectId;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onSelectProject?.(p.id);
                        setDropdownOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs text-left transition cursor-pointer ${
                        isSelected
                          ? 'bg-amber-500/15 text-amber-300 font-medium'
                          : 'text-zinc-300 hover:bg-[#2A2621] hover:text-zinc-100'
                      }`}
                    >
                      <span className="truncate">{p.name}</span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {p.is_default && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#2A2621] text-zinc-400 border border-[#3D3730]">
                            Default
                          </span>
                        )}
                        {isSelected && <Check className="w-3.5 h-3.5 text-amber-400" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {creatingProj && (
            <form onSubmit={handleCreateSubmit} className="flex items-center gap-1.5">
              <input
                type="text"
                value={newProjName}
                onChange={(e) => setNewProjName(e.target.value)}
                placeholder="Project name..."
                className="flex-1 min-w-0 rounded-lg border border-zinc-300 dark:border-[#302C26] bg-white dark:bg-[#131210] px-2 py-1 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
              />
              <button
                type="submit"
                disabled={projBusy || !newProjName.trim()}
                className="px-2 py-1 rounded-lg bg-amber-600 text-white text-xs font-medium hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
              >
                Add
              </button>
            </form>
          )}

          <button
            type="button"
            onClick={onOpenFiles}
            className="w-full flex items-center justify-between rounded-lg border border-zinc-300/80 dark:border-[#302C26] bg-white/80 dark:bg-[#131210] hover:bg-white dark:hover:bg-[#1F1D19] px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 transition cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              Project Files
            </span>
            <span className="font-mono text-[11px] px-1.5 py-0.2 rounded bg-zinc-200/80 dark:bg-[#27241F] text-zinc-700 dark:text-zinc-300">
              {projectFilesCount}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={onNewChat}
          className="mt-3.5 w-full flex items-center justify-center gap-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-sm font-medium py-2.5 px-3 transition cursor-pointer shadow-sm"
        >
          <Plus className="w-4 h-4" />
          New Investigation
        </button>
      </div>

      <div className="px-3 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
        History
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-0.5">
        {conversations.length === 0 ? (
          <p className="text-xs text-zinc-500 px-3 py-6 text-center">
            No investigations yet.
          </p>
        ) : (
          conversations.map((conv) => {
            const isActive = conv._id === activeConversationId;
            return (
              <div
                key={conv._id}
                className={`group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm cursor-pointer transition ${
                  isActive
                    ? 'bg-white dark:bg-zinc-800/90 text-zinc-950 dark:text-zinc-100 border border-zinc-300 dark:border-zinc-700/60 shadow-xs font-medium'
                    : 'text-zinc-700 dark:text-zinc-400 hover:bg-white/60 dark:hover:bg-zinc-800/40 hover:text-zinc-950 dark:hover:text-zinc-200 border border-transparent'
                }`}
                onClick={() => onSelect(conv._id)}
              >
                <MessageSquare
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive ? 'text-amber-700 dark:text-amber-400' : 'text-zinc-500'
                  }`}
                />
                <span className="truncate flex-1">{conv.title}</span>
                <button
                  type="button"
                  title="Delete conversation"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(conv._id);
                  }}
                  className="opacity-0 group-hover:opacity-100 text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 p-1 rounded transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>

      <div className="px-4 py-3 border-t border-[#2D2924] text-center text-[11px] text-zinc-400">
        Built with ❤️ by <span className="font-medium text-zinc-200">Harsh Rajput</span>
      </div>
    </aside>
  );
}
