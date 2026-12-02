import { Plus, MessageSquare, Trash2, ShieldCheck, Activity } from 'lucide-react';

export default function Sidebar({
  conversations,
  activeConversationId,
  onSelect,
  onNewChat,
  onDelete,
  onOpenMonitor,
}) {
  return (
    <aside className="w-72 shrink-0 border-r border-slate-800 bg-slate-900/70 flex flex-col h-screen">
      <div className="p-4 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
          </div>
          <div>
            <h1 className="font-semibold text-slate-100 leading-tight">Neo</h1>
            <p className="text-xs text-slate-400">MWI Investigation Assistant</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onNewChat}
          className="mt-4 w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium py-2.5 px-3 transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New Investigation
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {conversations.length === 0 ? (
          <p className="text-xs text-slate-500 px-3 py-4 text-center">
            No investigations yet. Ask Neo a question to start.
          </p>
        ) : (
          conversations.map((conv) => {
            const isActive = conv._id === activeConversationId;
            return (
              <div
                key={conv._id}
                className={`group flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm cursor-pointer transition ${
                  isActive
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
                }`}
                onClick={() => onSelect(conv._id)}
              >
                <MessageSquare className="w-4 h-4 shrink-0 text-slate-500" />
                <span className="truncate flex-1">{conv.title}</span>
                <button
                  type="button"
                  title="Delete conversation"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(conv._id);
                  }}
                  className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-400 p-1 rounded transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {onOpenMonitor && (
        <div className="p-3 border-t border-slate-800">
          <button
            type="button"
            onClick={onOpenMonitor}
            className="w-full flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800/60 hover:bg-slate-800 text-slate-200 text-xs font-medium py-2 px-3 transition cursor-pointer"
          >
            <Activity className="w-4 h-4 text-sky-400" />
            RAG Monitor
          </button>
        </div>
      )}
    </aside>
  );
}
