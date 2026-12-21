import { useMemo } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

const FORBID_TAGS = [
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'svg',
  'math',
];

const FORBID_ATTR = ['style', 'onerror', 'onload', 'onclick', 'onmouseover'];

function isSafeHref(rawHref) {
  const href = String(rawHref || '').trim();
  if (!href) return false;
  // Allow single-leading-slash relative paths (block protocol-relative //evil.com and /\evil.com)
  if (href.startsWith('/') && !href.startsWith('//') && !href.startsWith('/\\')) return true;
  if (href.startsWith('#')) return true;
  try {
    const parsed = new URL(href);
    return (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'mailto:'
    );
  } catch {
    return false;
  }
}

let sanitizerInitialized = false;

function ensureSanitizerConfigured() {
  if (sanitizerInitialized) return;
  sanitizerInitialized = true;

  marked.setOptions({
    gfm: true,
    breaks: true,
  });

  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') {
      const href = node.getAttribute('href') || '';
      if (!isSafeHref(href)) {
        node.removeAttribute('href');
        node.removeAttribute('target');
        node.removeAttribute('rel');
        return;
      }
      const isInternal = href.startsWith('/') || href.startsWith('#');
      if (!isInternal) {
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
      }
    }
    if (node.tagName === 'IMG') {
      const src = node.getAttribute('src') || '';
      if (!isSafeHref(src) || src.startsWith('mailto:')) {
        node.removeAttribute('src');
      } else {
        node.setAttribute('loading', 'lazy');
      }
    }
  });
}

export function renderSafeMarkdown(content) {
  if (typeof content !== 'string' || !content.trim()) return '';
  ensureSanitizerConfigured();
  const rawHtml = marked.parse(content, { async: false });
  return DOMPurify.sanitize(rawHtml, {
    FORBID_TAGS,
    FORBID_ATTR,
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|\/(?![/\\])|#)/i,
  });
}

/**
 * Safely renders user-authored Markdown (GFM) sanitized via DOMPurify.
 * Disallows dangerous tags/attributes/protocols and opens external links with noopener noreferrer.
 */
export function Markdown({ content, className = '', compact = false }) {
  const safeHtml = useMemo(() => renderSafeMarkdown(content), [content]);

  if (!safeHtml) return null;

  return (
    <div
      className={`shreddit-markdown ${compact ? 'shreddit-markdown-compact' : ''} ${className}`}
      dangerouslySetInnerHTML={{ __html: safeHtml }}
    />
  );
}

export default Markdown;
