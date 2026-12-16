import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Info,
  Lightbulb,
  ShieldAlert,
} from 'lucide-react';
import { isSafeHref } from '../lib/validation';
import {
  getCodeTokenClass,
  normalizeCodeLanguage,
  tokenizeCode,
} from '../lib/codeHighlight';

interface CodeBlockProps {
  language?: string;
  code: string;
}

function CodeBlock({ language, code }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  const normalizedLang = normalizeCodeLanguage(language);
  const tokens = tokenizeCode(code, language);

  return (
    <div className="my-4 overflow-hidden rounded-xl border border-[#243263]/85 bg-[#0e1530] text-slate-100 shadow-[0_10px_28px_-18px_rgba(20,27,58,0.65)] dark:border-[#25386e] dark:bg-[#080f24]">
      <div className="flex items-center justify-between border-b border-[#223061] bg-[#151f44]/95 px-4 py-2 text-xs text-slate-300 dark:border-[#1f3266] dark:bg-[#0d1736]">
        <span className="font-mono font-medium uppercase tracking-wider text-[11px] text-[#c7d2fe]">
          {normalizedLang}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? 'Copied code' : 'Copy code'}
          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-200 transition-all duration-150 hover:bg-[#223061] hover:text-white active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#818cf8] whitespace-nowrap shrink-0"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              <span className="text-emerald-300">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 text-[13.5px] leading-[1.68] font-mono text-[#eef2ff]">
        <code>
          {tokens.map((token, idx) =>
            token.type === 'plain' ? (
              token.value
            ) : (
              <span key={idx} className={getCodeTokenClass(token.type)}>
                {token.value}
              </span>
            )
          )}
        </code>
      </pre>
    </div>
  );
}

function extractPlainText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractPlainText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractPlainText(node.props.children);
  }
  return '';
}

type CalloutKind = 'warning' | 'important' | 'verified' | 'tip' | 'note' | 'assumption' | null;

function detectCalloutKind(children: React.ReactNode): CalloutKind {
  const lead = extractPlainText(children).trim().slice(0, 48);
  if (/^(warning|caution|risk)\s*:/i.test(lead)) return 'warning';
  if (/^(important|critical|security)\s*:/i.test(lead)) return 'important';
  if (/^(verified|verified information|confirmed)\s*:/i.test(lead)) return 'verified';
  if (/^(tip|recommendation|best practice)\s*:/i.test(lead)) return 'tip';
  if (/^(assumption|assumptions|context-based)\s*:/i.test(lead)) return 'assumption';
  if (/^(note|info|summary)\s*:/i.test(lead)) return 'note';
  return null;
}

const CALLOUT_STYLES: Record<
  Exclude<CalloutKind, null>,
  { container: string; iconTile: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  warning: {
    container:
      'border-[#fde68a] bg-gradient-to-br from-[#fffdf4] to-[#fef7db] text-[#451a03] dark:border-amber-500/35 dark:from-[#221807] dark:to-[#1b1306] dark:text-amber-100',
    iconTile:
      'bg-[#fef3c7] text-[#b45309] ring-1 ring-[#fde68a] dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/25',
    Icon: AlertTriangle,
  },
  important: {
    container:
      'border-[#fecdd3] bg-gradient-to-br from-[#fff7f8] to-[#ffecef] text-[#4c1d2c] dark:border-rose-500/35 dark:from-[#26101a] dark:to-[#1d0b14] dark:text-rose-100',
    iconTile:
      'bg-[#ffe4e6] text-[#be123c] ring-1 ring-[#fecdd3] dark:bg-rose-500/18 dark:text-rose-300 dark:ring-rose-400/30',
    Icon: ShieldAlert,
  },
  verified: {
    container:
      'border-[#a7f3d0] bg-gradient-to-br from-[#f2fdf8] to-[#e6faef] text-[#064e3b] dark:border-emerald-500/35 dark:from-[#08221b] dark:to-[#061a15] dark:text-emerald-100',
    iconTile:
      'bg-[#d1fae5] text-[#047857] ring-1 ring-[#a7f3d0] dark:bg-emerald-500/18 dark:text-emerald-300 dark:ring-emerald-400/25',
    Icon: CheckCircle2,
  },
  tip: {
    container:
      'border-[#d5d0fe] bg-gradient-to-br from-[#f6f5ff] to-[#eef2ff] text-[#1e1b4b] dark:border-indigo-400/35 dark:from-[#121738] dark:to-[#0f1b3d] dark:text-indigo-100',
    iconTile:
      'bg-[#e6e3ff] text-[#4338ca] ring-1 ring-[#c7d2fe] dark:bg-indigo-500/20 dark:text-indigo-300 dark:ring-indigo-400/30',
    Icon: Lightbulb,
  },
  assumption: {
    container:
      'border-[#c7d2fe] bg-gradient-to-br from-[#f4f6ff] to-[#eef2ff] text-[#1e295b] dark:border-indigo-400/35 dark:from-[#111938] dark:to-[#0d1733] dark:text-indigo-100',
    iconTile:
      'bg-[#e0e7ff] text-[#3730a3] ring-1 ring-[#c7d2fe] dark:bg-indigo-500/20 dark:text-indigo-300 dark:ring-indigo-400/30',
    Icon: Info,
  },
  note: {
    container:
      'border-[#c7d9fc] bg-gradient-to-br from-[#f4f8ff] to-[#eef3ff] text-[#172554] dark:border-[#2a4a8a] dark:from-[#0d1b3a] dark:to-[#102046] dark:text-slate-100',
    iconTile:
      'bg-[#dbeafe] text-[#1d4ed8] ring-1 ring-[#bfdbfe] dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-400/25',
    Icon: Info,
  },
};

interface MarkdownRendererProps {
  content: string;
}

export function MarkdownRenderer({ content }: MarkdownRendererProps) {
  return (
    <div className="omni-prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre({ children }) {
            return <>{children}</>;
          },
          code({ className, children, ...props }) {
            const match = /language-([\w-]+)/.exec(className || '');
            const text = String(children).replace(/\n$/, '');
            const isBlock = Boolean(match) || text.includes('\n');

            if (isBlock) {
              return <CodeBlock language={match?.[1]} code={text} />;
            }

            return (
              <code className={className} {...props}>
                {children}
              </code>
            );
          },
          table({ children }) {
            return (
              <div className="my-4 overflow-x-auto rounded-xl border border-[#dce3f2] bg-white shadow-[0_2px_10px_-6px_rgba(20,27,58,0.08)] dark:border-[#223564] dark:bg-[#0b1530]">
                <table>{children}</table>
              </div>
            );
          },
          blockquote({ children }) {
            const kind = detectCalloutKind(children);
            if (!kind) {
              return (
                <blockquote className="my-4 rounded-xl border border-[#dbe3f4] bg-[#f2f5fc]/90 px-4 py-3 text-[#2f3b57] dark:border-[#223564] dark:bg-[#0b1634] dark:text-slate-200">
                  {children}
                </blockquote>
              );
            }
            const { container, iconTile, Icon } = CALLOUT_STYLES[kind];
            return (
              <div
                role="note"
                className={`my-4 flex items-start gap-3 rounded-xl border px-4 py-3 text-[0.9375rem] leading-relaxed ${container}`}
              >
                <span
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${iconTile}`}
                  aria-hidden="true"
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1 [&>p:first-child]:mt-0 [&>p:last-child]:mb-0">
                  {children}
                </div>
              </div>
            );
          },
          a({ href, children }) {
            if (!isSafeHref(href)) {
              return <span className="font-medium text-slate-700 dark:text-slate-200">{children}</span>;
            }
            const isInternalAnchor = href?.startsWith('#');
            return (
              <a
                href={href}
                target={isInternalAnchor ? undefined : '_blank'}
                rel={isInternalAnchor ? undefined : 'noopener noreferrer'}
              >
                {children}
              </a>
            );
          },
          img({ src, alt }) {
            if (!src || !isSafeHref(src)) {
              return (
                <span className="text-xs italic text-slate-500 dark:text-slate-400">
                  [{alt || 'Image reference'}]
                </span>
              );
            }
            return (
              <img
                src={src}
                alt={alt || 'Embedded image'}
                loading="lazy"
                className="my-3 max-h-80 rounded-xl border border-[#dce3f2] object-contain dark:border-[#223564]"
              />
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
