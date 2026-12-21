import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  AlertCircle,
  RotateCcw,
  ChevronUp,
  X,
  MessageSquareText,
  FileText,
} from 'lucide-react';
import { ThinkingOrb } from 'thinking-orbs';
import postApi from '../../api/postApi.js';
import { extractApiError } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useTheme } from '../../context/ThemeContext.jsx';
import { formatRelativeTime } from '../common/formatUtils.js';

/**
 * Parses AI plain-text summary into safe plain-text bullet strings.
 * Rendered exclusively as React text nodes (never dangerouslySetInnerHTML).
 */
export function parseSummaryBullets(rawText) {
  if (!rawText || typeof rawText !== 'string') return [];
  const lines = rawText
    .split(/\r?\n+/)
    .map((line) =>
      line
        .trim()
        .replace(/^(?:[-*•]+|\d+[.)])\s+/, '')
        .replace(/\*\*/g, '')
        .trim(),
    )
    .filter(Boolean);

  if (lines.length > 0) return lines;
  const fallback = rawText.trim();
  return fallback ? [fallback] : [];
}

function formatProviderLabel(provider) {
  const key = String(provider || '').trim().toLowerCase();
  if (!key) return '';
  if (key.includes('gemini')) return 'Gemini';
  if (key.includes('openai') || key.includes('gpt')) return 'OpenAI';
  if (key.includes('extract') || key.includes('local') || key.includes('fallback')) {
    return 'Local Extractive';
  }
  return provider;
}

/**
 * Compact 32px Reddit-native sparkle trigger pill.
 */
export function AiSummaryTrigger({
  onClick,
  loading = false,
  active = false,
  label = 'Summarize with AI',
  className = '',
}) {
  const { isDark } = useTheme();
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      aria-expanded={active}
      className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold transition-colors disabled:opacity-60 ${className}`}
      style={{
        backgroundColor: active ? 'var(--bg-selected)' : 'var(--bg-pill)',
        color: 'var(--text-strong)',
      }}
    >
      {loading ? (
        <ThinkingOrb
          state="weaving"
          size={20}
          theme={isDark ? 'dark' : 'light'}
          aria-label="Generating summary"
        />
      ) : (
        <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--link-blue)' }} />
      )}
      <span>{active ? 'Hide summary' : label}</span>
    </button>
  );
}

/**
 * Collapsible AI TL;DR summary box supporting both Post Summary and Thread Digest tabs,
 * provider badge (Gemini / OpenAI / Local Extractive), shimmer loading, cached badge, and retry.
 */
export default function AiSummaryBox({
  postId,
  initialSummary = null,
  initialGeneratedAt = null,
  initialProvider = null,
  initialThreadSummary = null,
  initialThreadGeneratedAt = null,
  initialThreadProvider = null,
  editedAt = null,
  open: controlledOpen,
  onOpenChange,
  onSummaryLoaded,
  showTrigger = true,
  defaultTab = 'post', // 'post' | 'thread'
  className = '',
}) {
  const { isAuthenticated, openAuthModal } = useAuth();
  const { isDark } = useTheme();
  const isControlled = typeof controlledOpen === 'boolean';
  const [internalOpen, setInternalOpen] = useState(Boolean(initialSummary && showTrigger));
  const open = isControlled ? controlledOpen : internalOpen;
  const [activeTab, setActiveTab] = useState(defaultTab);

  const isPostCacheFresh = useMemo(() => {
    if (!initialSummary) return false;
    if (!editedAt || !initialGeneratedAt) return true;
    return new Date(initialGeneratedAt).getTime() >= new Date(editedAt).getTime();
  }, [initialSummary, editedAt, initialGeneratedAt]);

  const [postState, setPostState] = useState({
    summary: isPostCacheFresh ? initialSummary : null,
    generatedAt: isPostCacheFresh ? initialGeneratedAt : null,
    provider: isPostCacheFresh ? initialProvider : null,
    cached: Boolean(isPostCacheFresh && initialSummary),
    loading: false,
    error: '',
  });

  const [threadState, setThreadState] = useState({
    summary: initialThreadSummary || null,
    generatedAt: initialThreadGeneratedAt || null,
    provider: initialThreadProvider || null,
    cached: Boolean(initialThreadSummary),
    loading: false,
    error: '',
  });

  useEffect(() => {
    if (isPostCacheFresh && initialSummary) {
      setPostState((prev) => ({
        ...prev,
        summary: initialSummary,
        generatedAt: initialGeneratedAt,
        provider: initialProvider || prev.provider,
        cached: true,
      }));
    } else if (!initialSummary) {
      setPostState((prev) => ({
        ...prev,
        summary: null,
        generatedAt: null,
        provider: null,
        cached: false,
      }));
    }
  }, [postId, initialSummary, initialGeneratedAt, initialProvider, isPostCacheFresh]);

  useEffect(() => {
    if (initialThreadSummary) {
      setThreadState((prev) => ({
        ...prev,
        summary: initialThreadSummary,
        generatedAt: initialThreadGeneratedAt,
        provider: initialThreadProvider || prev.provider,
        cached: true,
      }));
    }
  }, [postId, initialThreadSummary, initialThreadGeneratedAt, initialThreadProvider]);

  const setOpen = useCallback(
    (next) => {
      if (!isControlled) setInternalOpen(next);
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  const fetchTabSummary = useCallback(
    async (tabKey) => {
      if (!postId) return;
      const isThread = tabKey === 'thread';
      const setState = isThread ? setThreadState : setPostState;

      if (!isAuthenticated) {
        setOpen(false);
        openAuthModal('login');
        return;
      }

      setState((prev) => ({ ...prev, loading: true, error: '' }));
      try {
        const data = isThread
          ? await postApi.summarizeThread(postId)
          : await postApi.summarize(postId);

        const text =
          typeof data?.summary === 'string'
            ? data.summary
            : typeof (isThread ? data?.aiThreadSummary : data?.aiSummary) === 'string'
              ? isThread
                ? data.aiThreadSummary
                : data.aiSummary
              : '';
        const ts =
          data?.generatedAt ||
          (isThread ? data?.aiThreadSummaryGeneratedAt : data?.aiSummaryGeneratedAt) ||
          new Date().toISOString();
        const provider = data?.provider || data?.model || null;
        const wasCached = Boolean(data?.cached);

        setState({
          summary: text,
          generatedAt: ts,
          provider,
          cached: wasCached,
          loading: false,
          error: '',
        });

        onSummaryLoaded?.({
          tab: tabKey,
          summary: text,
          generatedAt: ts,
          provider,
          cached: wasCached,
        });
      } catch (err) {
        const status = err?.response?.status;
        const message =
          status === 503
            ? extractApiError(err, 'AI summarization is temporarily unavailable.')
            : extractApiError(err, 'Could not generate AI summary right now.');
        setState((prev) => ({ ...prev, loading: false, error: message }));
      }
    },
    [postId, isAuthenticated, openAuthModal, setOpen, onSummaryLoaded],
  );

  const activeState = activeTab === 'thread' ? threadState : postState;

  useEffect(() => {
    if (open && !activeState.summary && !activeState.loading && !activeState.error) {
      fetchTabSummary(activeTab);
    }
  }, [open, activeTab, activeState.summary, activeState.loading, activeState.error, fetchTabSummary]);

  const handleToggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
  };

  const handleTabSwitch = (nextTab) => {
    setActiveTab(nextTab);
    if (!open) setOpen(true);
  };

  const bullets = useMemo(
    () => parseSummaryBullets(activeState.summary),
    [activeState.summary],
  );
  const providerLabel = formatProviderLabel(activeState.provider);

  return (
    <div className={className}>
      {showTrigger && (
        <div className="flex items-center gap-2">
          <AiSummaryTrigger
            onClick={handleToggle}
            loading={activeState.loading}
            active={open}
          />
        </div>
      )}

      {open && (
        <section
          aria-label="AI summary"
          className={`${showTrigger ? 'mt-3' : ''} rounded-2xl p-4`}
          style={{
            backgroundColor: 'var(--bg-weak)',
            border: '1px solid var(--border-default)',
          }}
        >
          {/* Header with Tabs + Badges */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-border-weak">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                style={{
                  backgroundColor: 'var(--bg-pill)',
                  color: 'var(--link-blue)',
                }}
              >
                <Sparkles className="h-3.5 w-3.5" />
              </span>

              <div className="inline-flex items-center gap-1 rounded-full p-0.5 bg-bg-pill" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'post'}
                  onClick={() => handleTabSwitch('post')}
                  className="inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition-colors"
                  style={{
                    backgroundColor: activeTab === 'post' ? 'var(--bg-page)' : 'transparent',
                    color: activeTab === 'post' ? 'var(--text-strong)' : 'var(--text-weak)',
                  }}
                >
                  <FileText className="h-3 w-3" />
                  Post Summary
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'thread'}
                  onClick={() => handleTabSwitch('thread')}
                  className="inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition-colors"
                  style={{
                    backgroundColor: activeTab === 'thread' ? 'var(--bg-page)' : 'transparent',
                    color: activeTab === 'thread' ? 'var(--text-strong)' : 'var(--text-weak)',
                  }}
                >
                  <MessageSquareText className="h-3 w-3" />
                  Thread Digest
                </button>
              </div>

              {providerLabel && activeState.summary && !activeState.loading && (
                <span
                  className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    color: 'var(--link-blue)',
                  }}
                >
                  {providerLabel}
                </span>
              )}

              {activeState.cached && activeState.summary && !activeState.loading && (
                <span
                  className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    color: 'var(--text-weak)',
                  }}
                >
                  Cached
                </span>
              )}

              {activeState.generatedAt && activeState.summary && !activeState.loading && (
                <span className="text-[11px] text-text-weak">
                  · {formatRelativeTime(activeState.generatedAt)}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Collapse AI summary"
              className="shreddit-icon-btn h-7 w-7 text-text-weak"
            >
              {showTrigger ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <X className="h-4 w-4" />
              )}
            </button>
          </div>

          {activeState.loading && (
            <div
              className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center"
              aria-busy="true"
              aria-label="Generating summary"
            >
              <div className="flex shrink-0 items-center justify-center">
                <ThinkingOrb
                  state={activeTab === 'thread' ? 'connecting' : 'weaving'}
                  size={64}
                  theme={isDark ? 'dark' : 'light'}
                  aria-label={
                    activeTab === 'thread'
                      ? 'Synthesizing thread digest'
                      : 'Weaving post summary'
                  }
                />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-[12.5px] font-semibold text-text-strong">
                  {activeTab === 'thread'
                    ? 'Synthesizing Thread Digest...'
                    : 'Weaving Post Summary...'}
                </p>
                <div className="shreddit-shimmer h-3 w-[92%] rounded-full" />
                <div className="shreddit-shimmer h-3 w-[78%] rounded-full" />
                <div className="shreddit-shimmer h-3 w-[60%] rounded-full" />
              </div>
            </div>
          )}

          {!activeState.loading && activeState.error && (
            <div
              role="alert"
              className="mt-3 flex flex-wrap items-start justify-between gap-3 rounded-xl p-3 text-[13px]"
              style={{
                backgroundColor: 'var(--danger-bg)',
                color: 'var(--danger)',
              }}
            >
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="break-words">{activeState.error}</span>
              </div>
              <button
                type="button"
                onClick={() => fetchTabSummary(activeTab)}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-3 text-[12px] font-semibold transition-colors"
                style={{
                  backgroundColor: 'var(--bg-page)',
                  color: 'var(--text-strong)',
                  border: '1px solid var(--border-default)',
                }}
              >
                <RotateCcw className="h-3 w-3" />
                Retry
              </button>
            </div>
          )}

          {!activeState.loading && !activeState.error && bullets.length > 0 && (
            <ul className="mt-3 space-y-2 pl-4 text-[13.5px] leading-relaxed text-text-default list-disc">
              {bullets.map((line, index) => (
                <li key={index} className="break-words">
                  {line}
                </li>
              ))}
            </ul>
          )}

          {!activeState.loading && !activeState.error && bullets.length === 0 && (
            <p className="mt-3 text-[13px] text-text-weak">
              {activeTab === 'thread'
                ? 'No comment thread digest available yet.'
                : 'No summary content available for this post yet.'}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
