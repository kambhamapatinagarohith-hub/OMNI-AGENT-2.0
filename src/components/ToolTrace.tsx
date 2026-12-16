import { useState } from 'react';
import {
  Calculator,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Pencil,
  Trash2,
} from 'lucide-react';
import type { ToolCallRecord } from '../types/chat';

interface ToolTraceProps {
  toolCalls: ToolCallRecord[];
}

function getToolLabel(name: string): string {
  switch (name) {
    case 'calculate':
      return 'Calculator';
    case 'math_solve':
      return 'Math Solver';
    case 'get_current_datetime':
      return 'Date & Time';
    case 'save_note':
      return 'Save Note';
    case 'read_notes':
      return 'Read Notes';
    case 'delete_note':
      return 'Delete Note';
    case 'generate_document':
      return 'Document Studio';
    case 'edit_document':
      return 'Document Editor';
    case 'generate_image':
      return 'Image Studio';
    case 'edit_image':
      return 'Image Editor';
    case 'list_my_creations':
      return 'My Creations';
    default:
      return name;
  }
}

function getToolIcon(name: string) {
  switch (name) {
    case 'calculate':
    case 'math_solve':
      return <Calculator className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />;
    case 'get_current_datetime':
      return <CalendarClock className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />;
    case 'delete_note':
      return <Trash2 className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />;
    case 'generate_image':
    case 'edit_image':
      return <ImageIcon className="h-3.5 w-3.5 text-sky-500 shrink-0" aria-hidden="true" />;
    case 'edit_document':
      return <Pencil className="h-3.5 w-3.5 text-indigo-500 shrink-0" aria-hidden="true" />;
    case 'list_my_creations':
      return <FolderOpen className="h-3.5 w-3.5 text-sky-500 shrink-0" aria-hidden="true" />;
    default:
      return <FileText className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />;
  }
}

function summarizeToolCall(call: ToolCallRecord): string {
  if (!call.ok && typeof call.result?.error === 'string') {
    return call.result.error;
  }
  switch (call.name) {
    case 'calculate': {
      const expr = typeof call.args.expression === 'string' ? call.args.expression : '';
      const formatted = call.result.formatted ?? call.result.result;
      return `${expr} = ${formatted}`;
    }
    case 'get_current_datetime': {
      const dateStr = typeof call.result.dateFormatted === 'string' ? call.result.dateFormatted : '';
      const timeStr = typeof call.result.timeFormatted === 'string' ? call.result.timeFormatted : '';
      return `${dateStr} · ${timeStr}`;
    }
    case 'save_note': {
      const note = call.result.note as { title?: string } | undefined;
      const action = call.result.action === 'updated' ? 'Updated' : 'Saved';
      return `${action} "${note?.title ?? call.args.title ?? 'Note'}"`;
    }
    case 'read_notes': {
      const count = typeof call.result.count === 'number' ? call.result.count : 0;
      return `Found ${count} ${count === 1 ? 'note' : 'notes'}`;
    }
    case 'delete_note': {
      const removed = call.result.removedNote as { title?: string } | undefined;
      return `Deleted "${removed?.title ?? call.args.identifier ?? 'Note'}"`;
    }
    case 'generate_document': {
      const docs = Array.isArray(call.result.documents)
        ? (call.result.documents as Array<{ fileName?: string; format?: string }>)
        : [];
      const title = typeof call.result.title === 'string' ? call.result.title : 'Document';
      const formats = docs.map((d) => String(d.format || '').toUpperCase()).filter(Boolean).join(', ');
      return formats ? `Created "${title}" (${formats})` : `Created "${title}"`;
    }
    case 'edit_document': {
      const doc = call.result.document as { title?: string; format?: string } | undefined;
      const status = typeof call.result.status === 'string' ? call.result.status : 'updated';
      return `${status === 'converted' ? 'Converted' : 'Updated'} "${doc?.title ?? 'Document'}"`;
    }
    case 'generate_image':
    case 'edit_image': {
      const img = call.result.image as { title?: string; quality?: string; aspectRatio?: string } | undefined;
      return `${call.name === 'edit_image' ? 'Edited' : 'Generated'} "${img?.title ?? 'Visual'}" (${String(img?.quality ?? 'hd').toUpperCase()} · ${img?.aspectRatio ?? '1:1'})`;
    }
    case 'list_my_creations': {
      const counts = call.result.counts as { all?: number; documents?: number; images?: number } | undefined;
      return `Found ${counts?.all ?? 0} assets (${counts?.documents ?? 0} docs, ${counts?.images ?? 0} images)`;
    }
    default:
      return 'Executed';
  }
}

export function ToolTrace({ toolCalls }: ToolTraceProps) {
  const [expanded, setExpanded] = useState(false);

  if (!toolCalls || toolCalls.length === 0) return null;

  const summaryNames = Array.from(new Set(toolCalls.map((t) => getToolLabel(t.name)))).join(' · ');

  return (
    <div className="mb-3.5 rounded-xl border border-[#dce3f2] bg-[#f2f5fc]/75 dark:border-[#213362] dark:bg-[#0b1530]/90">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2 text-left text-xs text-[#3b4a69] transition-colors hover:bg-[#e9effb]/80 hover:text-[#141b3a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5] dark:text-slate-300 dark:hover:bg-[#12224a] dark:hover:text-slate-100"
      >
        <div className="flex min-w-0 items-center gap-2">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-[#4f46e5] shrink-0 dark:text-indigo-300" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-[#52607a] shrink-0 dark:text-slate-400" aria-hidden="true" />
          )}
          <span className="font-semibold text-[#1e295b] whitespace-nowrap dark:text-slate-100">
            Tools used ({toolCalls.length})
          </span>
          <span className="text-[#9aa7c2] dark:text-slate-600" aria-hidden="true">·</span>
          <span className="truncate text-[#52607a] dark:text-slate-400">{summaryNames}</span>
        </div>
        <span className="text-[11px] font-semibold text-[#2563eb] whitespace-nowrap shrink-0 dark:text-sky-300">
          {expanded ? 'Hide details' : 'View details'}
        </span>
      </button>

      {expanded && (
        <div className="divide-y divide-[#e1e7f4] border-t border-[#dce3f2] dark:divide-[#1f315e] dark:border-[#213362]">
          {toolCalls.map((call) => (
            <div key={call.id} className="px-3.5 py-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-medium text-[#141b3a] dark:text-slate-100">
                  {getToolIcon(call.name)}
                  <span>{getToolLabel(call.name)}</span>
                </div>
                <span
                  className={`font-semibold ${
                    call.ok
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {call.ok ? 'Succeeded' : 'Error'}
                </span>
              </div>
              <p className="mt-1 font-mono text-[12px] text-[#334155] tabular-nums break-words dark:text-slate-300">
                {summarizeToolCall(call)}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
