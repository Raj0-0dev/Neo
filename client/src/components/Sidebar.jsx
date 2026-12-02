import { Plus, MessageSquare, Trash2, Compass, Activity, Sun, Moon } from 'lucide-react';

export default function Sidebar({
  conversations,
  activeConversationId,
  onSelect,
  onNewChat,
  onDelete,
  onOpenMonitor,
  theme = 'light',
  onToggleTheme,
}) {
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

          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              className="p-2 rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-[#171A1F] text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white hover:border-zinc-400 dark:hover:border-zinc-700 shadow-2xs transition cursor-pointer"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4 text-amber-400" />}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onNewChat}
          className="mt-4 w-full flex items-center justify-center gap-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-sm font-medium py-2.5 px-3 transition cursor-pointer shadow-sm"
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

      {onOpenMonitor && (
        <div className="p-3 border-t border-zinc-300/80 dark:border-zinc-800/80">
          <button
            type="button"
            onClick={onOpenMonitor}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-[#171A1F] hover:bg-zinc-50 dark:hover:bg-zinc-800/80 hover:border-zinc-400 dark:hover:border-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs font-medium py-2.5 px-3 shadow-2xs transition cursor-pointer"
          >
            <Activity className="w-4 h-4 text-amber-700 dark:text-amber-400" />
            RAG Monitor
          </button>
        </div>
      )}
    </aside>
  );
}
