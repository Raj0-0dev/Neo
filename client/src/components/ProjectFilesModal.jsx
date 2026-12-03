import { useRef, useState } from 'react';
import {
  X,
  Upload,
  FileText,
  Trash2,
  Database,
  ShieldCheck,
  Loader2,
  AlertTriangle,
} from 'lucide-react';

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export default function ProjectFilesModal({
  open,
  project,
  files = [],
  onClose,
  onUploadFiles,
  onDeleteFile,
  onDeleteProject,
}) {
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState('');
  const [uploadMsg, setUploadMsg] = useState('');
  const [deletingFileId, setDeletingFileId] = useState(null);
  const [confirmDeleteProj, setConfirmDeleteProj] = useState(false);

  if (!open || !project) return null;

  const isDefaultMwi = project.id === 'mwi' || project.is_default;

  const handleSelectedFiles = async (fileList) => {
    const selected = Array.from(fileList || []);
    if (selected.length === 0) return;

    setUploading(true);
    setUploadErr('');
    setUploadMsg('');
    try {
      const payload = await Promise.all(
        selected.map(async (f) => ({
          filename: f.name,
          contentBase64: await fileToBase64(f),
        })),
      );
      const res = await onUploadFiles(payload);
      const counts = (res?.results || []).reduce(
        (acc, r) => {
          acc[r.status] = (acc[r.status] || 0) + 1;
          return acc;
        },
        {},
      );
      const parts = [];
      if (counts.indexed) parts.push(`${counts.indexed} indexed`);
      if (counts.updated) parts.push(`${counts.updated} updated`);
      if (counts.skipped_unchanged) parts.push(`${counts.skipped_unchanged} unchanged`);
      setUploadMsg(parts.join(', ') || 'Files processed');
    } catch (err) {
      setUploadErr(err.message || 'Upload failed');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-xl rounded-2xl border border-zinc-200 dark:border-[#302C26] bg-white dark:bg-[#1A1815] shadow-2xl overflow-hidden flex flex-col max-h-[86vh]">
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-[#2D2924] flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-950 dark:text-zinc-100">
              {project.name} — Knowledge Files
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Upload PDF, DOCX, MD, TXT, LOG, JSON, or CSV (auto-indexed for hybrid RAG &amp; dynamic SQL)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {isDefaultMwi && (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 text-xs text-emerald-900 dark:text-emerald-200">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              <div>
                <strong>Built-in MWI Enterprise Dataset Protected:</strong> All 30+ MWI PDFs, Slack threads, emails, logs, and SQLite tables remain active and cannot be deleted individually. Any files you upload below are added alongside MWI and can be deleted anytime.
              </div>
            </div>
          )}

          {/* Upload Dropzone */}
          <div
            onClick={() => !uploading && inputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (!uploading) handleSelectedFiles(e.dataTransfer.files);
            }}
            className={`rounded-xl border-2 border-dashed p-5 text-center transition cursor-pointer ${
              uploading
                ? 'border-amber-400/60 bg-amber-50/50 dark:bg-amber-950/20 cursor-wait'
                : 'border-zinc-300 dark:border-[#302C26] hover:border-amber-500 dark:hover:border-amber-500/60 bg-[#FAF9F6] dark:bg-[#131210]'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.md,.txt,.log,.json,.csv"
              className="hidden"
              onChange={(e) => handleSelectedFiles(e.target.files)}
            />
            {uploading ? (
              <div className="flex flex-col items-center gap-2 text-xs text-amber-800 dark:text-amber-300">
                <Loader2 className="w-6 h-6 animate-spin" />
                <span>Chunking, embedding &amp; indexing files...</span>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                <Upload className="w-6 h-6 text-amber-600 dark:text-amber-400" />
                <span className="font-medium text-zinc-800 dark:text-zinc-200">
                  Click or drag &amp; drop files to upload
                </span>
                <span>Supports .pdf, .docx, .md, .txt, .log, .json, .csv</span>
              </div>
            )}
          </div>

          {uploadErr && (
            <div className="rounded-xl border border-rose-300 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
              {uploadErr}
            </div>
          )}
          {uploadMsg && (
            <div className="rounded-xl border border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
              {uploadMsg}
            </div>
          )}

          {/* Uploaded Files List */}
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-2">
              Uploaded Files ({files.length})
            </div>
            {files.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400 py-4 text-center border border-zinc-200 dark:border-[#2D2924] rounded-xl">
                No uploaded files in this project yet.
              </p>
            ) : (
              <div className="space-y-1.5">
                {files.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-[#2D2924] bg-[#FAF9F6] dark:bg-[#131210] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                          {f.filename}
                        </div>
                        <div className="text-[11px] text-zinc-500 flex items-center gap-2">
                          <span>{formatBytes(f.size_bytes)}</span>
                          <span>• {f.chunk_count} chunks</span>
                          {f.table_name && (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-mono">
                              <Database className="w-3 h-3" /> SQL: {f.table_name}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      title="Delete uploaded file"
                      disabled={deletingFileId === f.id}
                      onClick={async () => {
                        setDeletingFileId(f.id);
                        setUploadErr('');
                        try {
                          await onDeleteFile(f.id);
                        } catch (err) {
                          setUploadErr(err.message || 'Failed to delete file');
                        } finally {
                          setDeletingFileId(null);
                        }
                      }}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50 transition cursor-pointer"
                    >
                      {deletingFileId === f.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {!isDefaultMwi && (
          <div className="px-5 py-3 border-t border-zinc-200 dark:border-[#2D2924] bg-zinc-50 dark:bg-[#131210] flex items-center justify-between gap-3">
            {!confirmDeleteProj ? (
              <button
                type="button"
                onClick={() => setConfirmDeleteProj(true)}
                className="text-xs text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
              >
                Delete this project...
              </button>
            ) : (
              <div className="flex items-center gap-2 text-xs">
                <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                <span className="text-rose-700 dark:text-rose-300">
                  Delete project &amp; all its chats/files?
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await onDeleteProject(project.id);
                    onClose();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-medium hover:bg-rose-700 cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteProj(false)}
                  className="px-2 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium cursor-pointer ml-auto"
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
