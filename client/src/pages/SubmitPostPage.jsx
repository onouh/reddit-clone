import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Bold,
  Code,
  FileCode2,
  FileText,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  Quote,
  Strikethrough,
  UploadCloud,
  X,
  ChevronDown,
  Loader2,
  LogIn,
  Tag,
} from 'lucide-react';
import communityApi from '../api/communityApi.js';
import postApi from '../api/postApi.js';
import { extractApiError } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import AppShell from '../components/layout/AppShell.jsx';
import Avatar from '../components/common/Avatar.jsx';
import Markdown from '../components/common/Markdown.jsx';
import { useToast } from '../components/common/Toast.jsx';
import { ALLOWED_IMAGE_TYPES, validateImageFile } from '../components/common/formatUtils.js';
import CommunityInfoCard from '../components/community/CommunityInfoCard.jsx';
import PopularCommunitiesCard from '../components/community/PopularCommunitiesCard.jsx';

const MAX_TITLE_LENGTH = 300;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,6}$/;

function validateHttpUrl(rawUrl) {
  const str = String(rawUrl || '').trim();
  if (!str) return null;
  try {
    const parsed = new URL(str);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed;
  } catch {
    return null;
  }
}

function safeFlairColor(color) {
  const c = String(color || '').trim();
  return HEX_COLOR_RE.test(c) ? c : '';
}

/**
 * Post creation page handling both `/submit` and `/r/:name/submit`.
 * Supports community picker, Text / Images tabs, 300-char title counter,
 * and drag-and-drop image upload with client-side type/size validation.
 */
export default function SubmitPostPage() {
  const { name: routeCommunityName } = useParams();
  const navigate = useNavigate();
  const { isAuthenticated, joinedCommunityList, openAuthModal } = useAuth();
  const { toast } = useToast();

  const [communities, setCommunities] = useState([]);
  const [selectedCommunityName, setSelectedCommunityName] = useState(routeCommunityName || '');
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [tab, setTab] = useState('text'); // 'text' | 'image' | 'link'
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [selectedFlair, setSelectedFlair] = useState(null);
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const [dragActive, setDragActive] = useState(false);

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);

  const dropdownRef = useRef(null);
  const fileInputRef = useRef(null);
  const bodyRef = useRef(null);

  const applyBodyFormat = (prefix, suffix = '', fallbackText = 'text') => {
    const el = bodyRef.current;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    const selected = body.slice(start, end) || fallbackText;
    const next = `${body.slice(0, start)}${prefix}${selected}${suffix}${body.slice(end)}`;
    setBody(next);
    setPreviewMode(false);
    window.requestAnimationFrame(() => {
      bodyRef.current?.focus();
      const cursorStart = start + prefix.length;
      bodyRef.current?.setSelectionRange(cursorStart, cursorStart + selected.length);
    });
  };

  useEffect(() => {
    if (routeCommunityName) {
      setSelectedCommunityName(routeCommunityName);
    }
  }, [routeCommunityName]);

  useEffect(() => {
    let cancelled = false;
    communityApi
      .list({ sort: 'popular', limit: 50 })
      .then((data) => {
        if (cancelled) return;
        const items = Array.isArray(data?.items) ? data.items : [];
        setCommunities(items);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Merge joined communities first, then popular communities (deduplicated)
  const communityOptions = useMemo(() => {
    const map = new Map();
    for (const c of joinedCommunityList) {
      if (c?.name) map.set(c.name.toLowerCase(), c);
    }
    for (const c of communities) {
      if (c?.name && !map.has(c.name.toLowerCase())) {
        map.set(c.name.toLowerCase(), c);
      }
    }
    if (routeCommunityName && !map.has(routeCommunityName.toLowerCase())) {
      map.set(routeCommunityName.toLowerCase(), { name: routeCommunityName });
    }
    return Array.from(map.values());
  }, [joinedCommunityList, communities, routeCommunityName]);

  const selectedCommunity = useMemo(() => {
    if (!selectedCommunityName) return null;
    return (
      communityOptions.find(
        (c) => c.name.toLowerCase() === selectedCommunityName.toLowerCase(),
      ) || { name: selectedCommunityName }
    );
  }, [communityOptions, selectedCommunityName]);

  const availableFlairs = Array.isArray(selectedCommunity?.flairs)
    ? selectedCommunity.flairs
    : [];

  useEffect(() => {
    setSelectedFlair(null);
  }, [selectedCommunityName]);

  useEffect(() => {
    if (!dropdownOpen) return undefined;
    const onPointerDown = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setDropdownOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [dropdownOpen]);

  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  const acceptImageFile = (file) => {
    if (!file) return;
    const check = validateImageFile(file);
    if (!check.valid) {
      setError(check.error);
      return;
    }
    setError('');
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  };

  const handleFileInputChange = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    acceptImageFile(file);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    acceptImageFile(file);
  };

  const clearImage = () => {
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImageFile(null);
    setImagePreview('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      openAuthModal('login');
      return;
    }
    if (!selectedCommunityName) {
      setError('Please choose a community first.');
      return;
    }
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Please add a title for your post.');
      return;
    }
    if (trimmedTitle.length > MAX_TITLE_LENGTH) {
      setError(`Title must be ${MAX_TITLE_LENGTH} characters or fewer.`);
      return;
    }
    if (tab === 'image' && !imageFile) {
      setError('Please upload an image for an image post.');
      return;
    }
    if (tab === 'link') {
      if (!validateHttpUrl(linkUrl)) {
        setError('Please enter a valid http:// or https:// URL.');
        return;
      }
    }

    setSubmitting(true);
    setError('');
    try {
      let data;
      if (tab === 'image' && imageFile) {
        const formData = new FormData();
        formData.append('communityName', selectedCommunityName);
        formData.append('title', trimmedTitle);
        formData.append('type', 'image');
        if (body.trim()) formData.append('body', body.trim());
        if (selectedFlair?.text) {
          formData.append('flair', JSON.stringify(selectedFlair));
        }
        formData.append('image', imageFile);
        data = await postApi.create(formData);
      } else if (tab === 'link') {
        const payload = {
          communityName: selectedCommunityName,
          title: trimmedTitle,
          type: 'link',
          linkUrl: linkUrl.trim(),
          body: body.trim(),
        };
        if (selectedFlair?.text) payload.flair = selectedFlair;
        data = await postApi.create(payload);
      } else {
        const payload = {
          communityName: selectedCommunityName,
          title: trimmedTitle,
          type: 'text',
          body: body.trim(),
        };
        if (selectedFlair?.text) payload.flair = selectedFlair;
        data = await postApi.create(payload);
      }

      const created = data?.post;
      const newPostId = created?._id || created?.id;
      const targetCommunity =
        (typeof created?.community === 'object' ? created.community?.name : created?.community) ||
        selectedCommunityName;

      toast.success('Post published!');
      if (newPostId) {
        navigate(`/r/${encodeURIComponent(targetCommunity)}/posts/${encodeURIComponent(newPostId)}`);
      } else {
        navigate(`/r/${encodeURIComponent(targetCommunity)}`);
      }
    } catch (err) {
      setError(extractApiError(err, 'Could not create post.'));
    } finally {
      setSubmitting(false);
    }
  };

  const rightRailContent =
    selectedCommunity && selectedCommunity.createdAt ? (
      <CommunityInfoCard community={selectedCommunity} />
    ) : (
      <PopularCommunitiesCard limit={6} />
    );

  if (!isAuthenticated) {
    return (
      <AppShell rightRail={<PopularCommunitiesCard limit={6} />}>
        <div
          className="my-8 flex flex-col items-center gap-4 rounded-2xl p-10 text-center"
          style={{
            backgroundColor: 'var(--bg-weak)',
            border: '1px solid var(--border-weak)',
          }}
        >
          <LogIn className="h-10 w-10 text-brand-orange" />
          <h1 className="text-[22px] font-bold text-text-strong">Log in to create a post</h1>
          <p className="max-w-md text-[14px] text-text-weak">
            Join the conversation by signing in or creating an account to post text and images in any community.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal('login')}
            className="shreddit-pill h-10 px-6 text-[14px] text-white"
            style={{ backgroundColor: 'var(--brand-cta)' }}
          >
            Log In
          </button>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell rightRail={rightRailContent}>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-[22px] font-bold text-text-strong">Create post</h1>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Community Picker Dropdown */}
        <div ref={dropdownRef} className="relative inline-block w-full max-w-[300px]">
          <button
            type="button"
            onClick={() => setDropdownOpen((prev) => !prev)}
            aria-haspopup="listbox"
            aria-expanded={dropdownOpen}
            className="flex h-10 w-full items-center justify-between gap-2 rounded-full px-3.5 text-[14px] font-semibold transition-colors hover:bg-bg-hover"
            style={{
              backgroundColor: 'var(--bg-pill)',
              color: 'var(--text-strong)',
            }}
          >
            <span className="flex min-w-0 items-center gap-2">
              {selectedCommunity ? (
                <>
                  <Avatar
                    fileId={selectedCommunity.iconFileId}
                    name={selectedCommunity.name}
                    size={22}
                    kind="community"
                  />
                  <span className="truncate">r/{selectedCommunity.name}</span>
                </>
              ) : (
                <span className="text-text-weak">Select a community</span>
              )}
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-text-weak transition-transform ${
                dropdownOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {dropdownOpen && (
            <div
              role="listbox"
              aria-label="Choose community"
              className="absolute left-0 top-12 z-30 max-h-[300px] w-full overflow-y-auto rounded-2xl py-1.5"
              style={{
                backgroundColor: 'var(--bg-modal)',
                border: '1px solid var(--border-default)',
                boxShadow: 'var(--shadow-popover)',
              }}
            >
              {communityOptions.length === 0 ? (
                <div className="px-4 py-3 text-[13px] text-text-weak">
                  No communities available yet.
                </div>
              ) : (
                communityOptions.map((c) => {
                  const isSelected =
                    selectedCommunityName.toLowerCase() === c.name.toLowerCase();
                  return (
                    <button
                      key={c._id || c.id || c.name}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        setSelectedCommunityName(c.name);
                        setDropdownOpen(false);
                        if (error) setError('');
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[13px] font-medium transition-colors hover:bg-bg-hover"
                      style={{
                        backgroundColor: isSelected ? 'var(--bg-weak)' : 'transparent',
                        color: 'var(--text-strong)',
                      }}
                    >
                      <Avatar
                        fileId={c.iconFileId}
                        name={c.name}
                        size={24}
                        kind="community"
                      />
                      <span className="truncate">r/{c.name}</span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Text / Images Tabs */}
        <div
          className="flex items-center gap-6 border-b border-border-weak"
          role="tablist"
          aria-label="Post type"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'text'}
            onClick={() => {
              setTab('text');
              setError('');
            }}
            className="relative flex items-center gap-2 pb-2.5 text-[14px] font-semibold transition-colors"
            style={{
              color: tab === 'text' ? 'var(--text-strong)' : 'var(--text-weak)',
            }}
          >
            <FileText className="h-4 w-4" />
            <span>Text</span>
            {tab === 'text' && (
              <span
                className="absolute bottom-0 left-0 right-0 h-[3px] rounded-full"
                style={{ backgroundColor: 'var(--link-blue)' }}
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'image'}
            onClick={() => {
              setTab('image');
              setError('');
            }}
            className="relative flex items-center gap-2 pb-2.5 text-[14px] font-semibold transition-colors"
            style={{
              color: tab === 'image' ? 'var(--text-strong)' : 'var(--text-weak)',
            }}
          >
            <ImageIcon className="h-4 w-4" />
            <span>Images</span>
            {tab === 'image' && (
              <span
                className="absolute bottom-0 left-0 right-0 h-[3px] rounded-full"
                style={{ backgroundColor: 'var(--link-blue)' }}
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'link'}
            onClick={() => {
              setTab('link');
              setError('');
            }}
            className="relative flex items-center gap-2 pb-2.5 text-[14px] font-semibold transition-colors"
            style={{
              color: tab === 'link' ? 'var(--text-strong)' : 'var(--text-weak)',
            }}
          >
            <Link2 className="h-4 w-4" />
            <span>Link</span>
            {tab === 'link' && (
              <span
                className="absolute bottom-0 left-0 right-0 h-[3px] rounded-full"
                style={{ backgroundColor: 'var(--link-blue)' }}
              />
            )}
          </button>
        </div>

        {/* Title with 300-char counter */}
        <div>
          <div className="relative">
            <input
              type="text"
              value={title}
              maxLength={MAX_TITLE_LENGTH}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError('');
              }}
              placeholder="Title *"
              aria-label="Post title"
              className="h-12 w-full rounded-2xl px-4 pr-16 text-[15px] font-medium text-text-strong placeholder:text-text-weak focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-page)',
                border: '1px solid var(--border-default)',
              }}
            />
            <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[11px] font-medium text-text-weak tabular-nums">
              {title.length}/{MAX_TITLE_LENGTH}
            </span>
          </div>
        </div>

        {/* Flair Picker (positioned beneath Title matching live Shreddit composer) */}
        {availableFlairs.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-text-weak">
              <Tag className="h-3.5 w-3.5" />
              <span>Add flair (optional)</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {availableFlairs.map((flair, idx) => {
                if (!flair?.text) return null;
                const color = safeFlairColor(flair.color);
                const isSelected = selectedFlair?.text === flair.text;
                return (
                  <button
                    key={`${flair.text}-${idx}`}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() =>
                      setSelectedFlair(
                        isSelected ? null : { text: flair.text, color: color || '#0045ac' },
                      )
                    }
                    className="shreddit-pill h-8 px-3 text-[12px] transition-all"
                    style={{
                      backgroundColor: isSelected
                        ? color || 'var(--btn-primary-bg)'
                        : 'var(--bg-pill)',
                      color: isSelected
                        ? color
                          ? '#FFFFFF'
                          : 'var(--btn-primary-text)'
                        : 'var(--text-strong)',
                      boxShadow: isSelected ? '0 0 0 2px var(--link-blue)' : 'none',
                    }}
                  >
                    {flair.text}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Image Upload Dropzone */}
        {tab === 'image' && (
          <div>
            {imagePreview ? (
              <div
                className="relative overflow-hidden rounded-2xl p-3"
                style={{
                  backgroundColor: 'var(--bg-weak)',
                  border: '1px solid var(--border-default)',
                }}
              >
                <img
                  src={imagePreview}
                  alt="Upload preview"
                  className="mx-auto max-h-[420px] rounded-xl object-contain"
                />
                <div className="mt-2.5 flex items-center justify-between gap-2 px-1">
                  <span className="text-[12px] text-text-weak truncate">
                    {imageFile?.name} ({Math.round((imageFile?.size || 0) / 1024)} KB)
                  </span>
                  <button
                    type="button"
                    onClick={clearImage}
                    className="shreddit-pill h-7 px-3 text-[12px] hover:bg-bg-hover"
                    style={{
                      backgroundColor: 'var(--bg-pill)',
                      color: 'var(--text-strong)',
                    }}
                  >
                    <X className="h-3.5 w-3.5" />
                    Remove
                  </button>
                </div>
              </div>
            ) : (
              <div
                onDragEnter={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className="flex min-h-[200px] cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl p-6 text-center transition-colors"
                style={{
                  backgroundColor: dragActive ? 'var(--bg-hover)' : 'var(--bg-weak)',
                  border: `2px dashed ${dragActive ? 'var(--link-blue)' : 'var(--border-default)'}`,
                }}
              >
                <UploadCloud className="h-9 w-9 text-text-weak" />
                <div>
                  <p className="text-[14px] font-semibold text-text-strong">
                    Drag and drop an image, or click to upload
                  </p>
                  <p className="mt-1 text-[12px] text-text-weak">
                    JPEG, PNG, WEBP, or GIF · Max 5MB
                  </p>
                </div>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept={ALLOWED_IMAGE_TYPES.join(',')}
              className="hidden"
              onChange={handleFileInputChange}
            />
          </div>
        )}

        {/* Link URL Input */}
        {tab === 'link' && (
          <div className="space-y-2">
            <input
              type="url"
              value={linkUrl}
              onChange={(e) => {
                setLinkUrl(e.target.value);
                if (error) setError('');
              }}
              placeholder="https://example.com/article"
              aria-label="Link URL"
              className="h-12 w-full rounded-2xl px-4 text-[14px] text-text-strong placeholder:text-text-weak focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-page)',
                border: '1px solid var(--border-default)',
              }}
            />
            {linkUrl.trim() && validateHttpUrl(linkUrl) && (
              <div
                className="flex items-center gap-2 rounded-xl px-3 py-2 text-[12px] text-text-weak"
                style={{
                  backgroundColor: 'var(--bg-weak)',
                  border: '1px solid var(--border-weak)',
                }}
              >
                <Link2 className="h-3.5 w-3.5 text-link-blue shrink-0" />
                <span className="truncate">
                  Domain:{' '}
                  <strong className="text-text-strong">
                    {validateHttpUrl(linkUrl).hostname}
                  </strong>
                </span>
              </div>
            )}
          </div>
        )}

        {/* Unified Body Editor w/ Markdown Toolbar & Preview (matches live Shreddit composer) */}
        <div
          className="overflow-hidden rounded-2xl"
          style={{
            backgroundColor: 'var(--bg-page)',
            border: '1px solid var(--border-default)',
          }}
        >
          <div
            className="flex h-12 flex-wrap items-center justify-between gap-2 px-3"
            style={{
              backgroundColor: 'var(--bg-weak)',
              borderBottom: '1px solid var(--border-weak)',
            }}
          >
            <div className="flex items-center gap-0.5 overflow-x-auto">
              {[
                { icon: Bold, label: 'Bold', fn: () => applyBodyFormat('**', '**', 'bold text') },
                { icon: Italic, label: 'Italic', fn: () => applyBodyFormat('*', '*', 'italic text') },
                { icon: Strikethrough, label: 'Strikethrough', fn: () => applyBodyFormat('~~', '~~', 'strikethrough') },
                { icon: Code, label: 'Inline code', fn: () => applyBodyFormat('`', '`', 'code') },
                { icon: FileCode2, label: 'Code block', fn: () => applyBodyFormat('\n```\n', '\n```\n', 'code block') },
                { icon: Quote, label: 'Quote', fn: () => applyBodyFormat('\n> ', '', 'quote') },
                { icon: List, label: 'Bullet list', fn: () => applyBodyFormat('\n- ', '', 'list item') },
                { icon: Link2, label: 'Insert link', fn: () => applyBodyFormat('[', '](https://example.com)', 'link text') },
              ].map(({ icon: Icon, label, fn }) => (
                <button
                  key={label}
                  type="button"
                  onClick={fn}
                  title={label}
                  aria-label={label}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-text-weak transition-colors hover:bg-bg-hover hover:text-text-strong"
                >
                  <Icon className="h-4 w-4" strokeWidth={2} />
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setPreviewMode((prev) => !prev)}
              aria-pressed={previewMode}
              className="shreddit-pill h-8 shrink-0 px-3 text-[12px] hover:bg-bg-hover"
              style={{
                backgroundColor: previewMode ? 'var(--bg-selected)' : 'var(--bg-pill)',
                color: 'var(--text-strong)',
              }}
            >
              {previewMode ? 'Edit Markdown' : 'Preview'}
            </button>
          </div>

          {previewMode ? (
            <div className="min-h-[140px] px-4 py-3">
              {body.trim() ? (
                <Markdown content={body} />
              ) : (
                <p className="text-[13px] italic text-text-weak">Nothing to preview yet.</p>
              )}
            </div>
          ) : (
            <textarea
              ref={bodyRef}
              rows={tab === 'text' ? 8 : 3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={
                tab === 'text'
                  ? 'Body text — Markdown supported (optional)'
                  : tab === 'link'
                    ? 'Add commentary — Markdown supported (optional)'
                    : 'Add a caption (optional)'
              }
              aria-label={tab === 'text' ? 'Post body' : 'Post commentary'}
              className="w-full resize-y bg-transparent px-4 py-3 text-[14px] leading-relaxed text-text-default placeholder:text-text-weak focus:outline-none"
            />
          )}
        </div>

        {/* Error Banner */}
        {error && (
          <div
            role="alert"
            className="rounded-xl px-4 py-2.5 text-[13px] font-medium"
            style={{
              backgroundColor: 'var(--danger-bg)',
              color: 'var(--danger)',
            }}
          >
            {error}
          </div>
        )}

        {/* Submit Actions */}
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => navigate(-1)}
            disabled={submitting}
            className="shreddit-pill h-10 px-5 text-[14px] hover:bg-bg-hover"
            style={{
              backgroundColor: 'var(--bg-pill)',
              color: 'var(--text-strong)',
            }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || !title.trim() || !selectedCommunityName}
            className="shreddit-pill h-10 px-6 text-[14px] text-white transition-colors disabled:opacity-45"
            style={{ backgroundColor: 'var(--brand-cta)' }}
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Post
          </button>
        </div>
      </form>
    </AppShell>
  );
}
