import { useEffect, useRef, useState } from 'react';
import { Bold, Code, Italic, Link2, Loader2, Quote } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { extractApiError } from '../../api/client.js';

/**
 * Shreddit comment composer: 42px collapsed "Join the conversation" bordered pill
 * that expands into a rounded editor with an `Aa` Markdown formatting toolbar,
 * Cancel pill, and Reddit-authentic blue Comment submit pill.
 */
export default function CommentComposer({
  onSubmit,
  onCancel,
  placeholder = 'Join the conversation',
  submitLabel = 'Comment',
  defaultExpanded = false,
  autoFocus = false,
  minRows = 3,
  className = '',
}) {
  const { isAuthenticated, openAuthModal } = useAuth();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [showToolbar, setShowToolbar] = useState(false);
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const textareaRef = useRef(null);

  useEffect(() => {
    if (expanded && (autoFocus || !defaultExpanded)) {
      textareaRef.current?.focus();
    }
  }, [expanded, autoFocus, defaultExpanded]);

  const applyWrap = (prefix, suffix = '', fallbackText = 'text') => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const selected = body.slice(start, end) || fallbackText;
    const next = `${body.slice(0, start)}${prefix}${selected}${suffix}${body.slice(end)}`;
    setBody(next);
    if (error) setError('');
    window.requestAnimationFrame(() => {
      el.focus();
      const cursorStart = start + prefix.length;
      el.setSelectionRange(cursorStart, cursorStart + selected.length);
    });
  };

  const handleOpenComposer = () => {
    if (!isAuthenticated) {
      openAuthModal('login');
      return;
    }
    setExpanded(true);
  };

  const handleCancel = () => {
    setBody('');
    setError('');
    setShowToolbar(false);
    if (!defaultExpanded) {
      setExpanded(false);
    }
    onCancel?.();
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    if (!isAuthenticated) {
      openAuthModal('login');
      return;
    }
    const trimmed = body.trim();
    if (!trimmed) {
      setError('Please write something before posting.');
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      await onSubmit?.(trimmed);
      setBody('');
      setShowToolbar(false);
      if (!defaultExpanded) {
        setExpanded(false);
      }
    } catch (err) {
      setError(extractApiError(err, 'Could not post comment.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleKeyDown = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      handleSubmit(e);
    }
  };

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={handleOpenComposer}
        className={`flex h-[42px] w-full items-center rounded-full px-4 text-left text-[14px] transition-colors hover:bg-bg-weak ${className}`}
        style={{
          backgroundColor: 'var(--bg-page)',
          border: '1px solid var(--border-default)',
          color: 'var(--text-weak)',
        }}
      >
        <span>{placeholder}</span>
      </button>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={`overflow-hidden rounded-2xl transition-colors ${className}`}
      style={{
        backgroundColor: 'var(--bg-page)',
        border: '1px solid var(--border-default)',
      }}
    >
      {showToolbar && (
        <div
          className="flex flex-wrap items-center gap-0.5 px-2.5 py-1.5"
          style={{
            backgroundColor: 'var(--bg-weak)',
            borderBottom: '1px solid var(--border-weak)',
          }}
        >
          {[
            { icon: Bold, label: 'Bold', fn: () => applyWrap('**', '**', 'bold') },
            { icon: Italic, label: 'Italic', fn: () => applyWrap('*', '*', 'italic') },
            { icon: Code, label: 'Inline code', fn: () => applyWrap('`', '`', 'code') },
            { icon: Quote, label: 'Quote', fn: () => applyWrap('\n> ', '', 'quote') },
            { icon: Link2, label: 'Link', fn: () => applyWrap('[', '](https://example.com)', 'link text') },
          ].map(({ icon: Icon, label, fn }) => (
            <button
              key={label}
              type="button"
              onClick={fn}
              title={label}
              aria-label={label}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-text-weak transition-colors hover:bg-bg-hover hover:text-text-strong"
            >
              <Icon className="h-3.5 w-3.5" strokeWidth={2.2} />
            </button>
          ))}
        </div>
      )}

      <textarea
        ref={textareaRef}
        rows={minRows}
        value={body}
        onChange={(e) => {
          setBody(e.target.value);
          if (error) setError('');
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        disabled={submitting}
        className="w-full resize-y bg-transparent px-4 pt-3 pb-2 text-[14px] leading-relaxed text-text-default placeholder:text-text-weak focus:outline-none"
      />

      {error && (
        <div
          className="px-4 pb-2 text-[12px] font-medium"
          style={{ color: 'var(--danger)' }}
        >
          {error}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowToolbar((prev) => !prev)}
            aria-pressed={showToolbar}
            aria-label="Toggle formatting toolbar"
            title="Formatting options"
            className="inline-flex h-8 items-center justify-center rounded-full px-2.5 text-[12px] font-bold transition-colors hover:bg-bg-hover"
            style={{
              backgroundColor: showToolbar ? 'var(--bg-selected)' : 'transparent',
              color: showToolbar ? 'var(--text-strong)' : 'var(--text-weak)',
            }}
          >
            Aa
          </button>
          <span className="hidden text-[11px] text-text-weak sm:inline">
            Ctrl + Enter to submit
          </span>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={handleCancel}
            disabled={submitting}
            className="shreddit-pill h-8 px-3.5 text-[12px] hover:bg-bg-hover"
            style={{
              backgroundColor: 'var(--bg-pill)',
              color: 'var(--text-strong)',
            }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || !body.trim()}
            className="shreddit-pill h-8 px-4 text-[12px] text-white transition-colors hover:brightness-95 disabled:opacity-45"
            style={{
              backgroundColor: 'var(--comment-cta)',
            }}
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{submitLabel}</span>
          </button>
        </div>
      </div>
    </form>
  );
}
