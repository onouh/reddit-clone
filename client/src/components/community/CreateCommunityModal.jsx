import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ImagePlus, X, Loader2 } from 'lucide-react';
import communityApi from '../../api/communityApi.js';
import { extractApiError } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import Modal from '../common/Modal.jsx';
import { useToast } from '../common/Toast.jsx';
import { ALLOWED_IMAGE_TYPES, validateImageFile } from '../common/formatUtils.js';

const NAME_REGEX = /^[a-zA-Z0-9_]{3,21}$/;
const MAX_DESC_LENGTH = 500;

/**
 * Modal for creating a new community (r/name, description, optional icon & banner uploads).
 * Reads open state from useAuth() by default, or from explicit open/onClose props.
 */
export default function CreateCommunityModal({ open: openProp, onClose: onCloseProp, onCreated }) {
  const navigate = useNavigate();
  const { createCommunityOpen, closeCreateCommunity, addJoinedCommunity, refreshUser } =
    useAuth();
  const { toast } = useToast();

  const open = typeof openProp === 'boolean' ? openProp : createCommunityOpen;
  const handleClose = () => {
    if (submitting) return;
    if (onCloseProp) onCloseProp();
    else closeCreateCommunity();
  };

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [iconFile, setIconFile] = useState(null);
  const [iconPreview, setIconPreview] = useState('');
  const [bannerFile, setBannerFile] = useState(null);
  const [bannerPreview, setBannerPreview] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const iconInputRef = useRef(null);
  const bannerInputRef = useRef(null);

  // Clean up object URLs
  useEffect(() => {
    return () => {
      if (iconPreview) URL.revokeObjectURL(iconPreview);
    };
  }, [iconPreview]);

  useEffect(() => {
    return () => {
      if (bannerPreview) URL.revokeObjectURL(bannerPreview);
    };
  }, [bannerPreview]);

  // Reset form when modal closes
  useEffect(() => {
    if (!open) {
      setName('');
      setDescription('');
      setIconFile(null);
      setBannerFile(null);
      setIconPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return '';
      });
      setBannerPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return '';
      });
      setError('');
    }
  }, [open]);

  const handleFileChange = (kind, event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const check = validateImageFile(file);
    if (!check.valid) {
      setError(check.error);
      return;
    }

    setError('');
    const previewUrl = URL.createObjectURL(file);
    if (kind === 'icon') {
      if (iconPreview) URL.revokeObjectURL(iconPreview);
      setIconFile(file);
      setIconPreview(previewUrl);
    } else {
      if (bannerPreview) URL.revokeObjectURL(bannerPreview);
      setBannerFile(file);
      setBannerPreview(previewUrl);
    }
  };

  const clearFile = (kind) => {
    if (kind === 'icon') {
      if (iconPreview) URL.revokeObjectURL(iconPreview);
      setIconFile(null);
      setIconPreview('');
    } else {
      if (bannerPreview) URL.revokeObjectURL(bannerPreview);
      setBannerFile(null);
      setBannerPreview('');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanedName = name.trim().replace(/^r\//i, '');
    if (!NAME_REGEX.test(cleanedName)) {
      setError('Community name must be 3–21 characters (letters, numbers, or underscores only).');
      return;
    }
    if (description.trim().length > MAX_DESC_LENGTH) {
      setError(`Description must be ${MAX_DESC_LENGTH} characters or fewer.`);
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('name', cleanedName);
      formData.append('description', description.trim());
      if (iconFile) formData.append('icon', iconFile);
      if (bannerFile) formData.append('banner', bannerFile);

      const data = await communityApi.create(formData);
      const created = data?.community || { name: cleanedName, isModerator: true };
      addJoinedCommunity({ ...created, isModerator: true });
      refreshUser().catch(() => {});
      toast.success(`Created r/${created.name}`);
      onCreated?.(created);
      if (onCloseProp) onCloseProp();
      else closeCreateCommunity();
      navigate(`/r/${encodeURIComponent(created.name)}`);
    } catch (err) {
      setError(extractApiError(err, 'Could not create community.'));
    } finally {
      setSubmitting(false);
    }
  };

  const cleanedPreviewName = name.trim().replace(/^r\//i, '') || 'community';

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Tell us about your community"
      maxWidth="560px"
    >
      <p className="text-[13px] text-text-weak">
        A name and description help people understand what your community is all about.
      </p>

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        {/* Live Banner + Icon Preview */}
        <div
          className="overflow-hidden rounded-2xl"
          style={{
            backgroundColor: 'var(--bg-weak)',
            border: '1px solid var(--border-weak)',
          }}
        >
          <div className="relative h-24 w-full bg-bg-pill overflow-hidden">
            {bannerPreview ? (
              <img
                src={bannerPreview}
                alt="Banner preview"
                className="h-full w-full object-cover"
              />
            ) : (
              <div
                className="flex h-full w-full items-center justify-center text-[12px] font-medium text-text-weak"
                style={{
                  background:
                    'linear-gradient(135deg, var(--bg-pill) 0%, var(--bg-hover) 100%)',
                }}
              >
                Banner preview
              </div>
            )}
            <div className="absolute right-2 top-2 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => bannerInputRef.current?.click()}
                className="shreddit-pill h-7 px-2.5 text-[11px] bg-bg-modal text-text-strong hover:bg-bg-hover"
                style={{ border: '1px solid var(--border-default)' }}
              >
                <ImagePlus className="h-3.5 w-3.5" />
                {bannerFile ? 'Change' : 'Banner'}
              </button>
              {bannerFile && (
                <button
                  type="button"
                  onClick={() => clearFile('banner')}
                  aria-label="Remove banner"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-bg-modal text-text-strong hover:bg-bg-hover"
                  style={{ border: '1px solid var(--border-default)' }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <input
              ref={bannerInputRef}
              type="file"
              accept={ALLOWED_IMAGE_TYPES.join(',')}
              className="hidden"
              onChange={(e) => handleFileChange('banner', e)}
            />
          </div>

          <div className="flex items-end gap-3 px-4 pb-3 -mt-6 relative">
            <div className="relative">
              <button
                type="button"
                onClick={() => iconInputRef.current?.click()}
                aria-label="Upload community icon"
                className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-full text-[16px] font-bold transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: iconPreview ? 'var(--bg-pill)' : 'var(--brand-orange)',
                  color: '#FFFFFF',
                  border: '3px solid var(--bg-weak)',
                }}
              >
                {iconPreview ? (
                  <img
                    src={iconPreview}
                    alt="Community icon preview"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  'r/'
                )}
              </button>
              {iconFile && (
                <button
                  type="button"
                  onClick={() => clearFile('icon')}
                  aria-label="Remove icon"
                  className="absolute -right-1 -top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-bg-modal text-text-strong"
                  style={{ border: '1px solid var(--border-default)' }}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
              <input
                ref={iconInputRef}
                type="file"
                accept={ALLOWED_IMAGE_TYPES.join(',')}
                className="hidden"
                onChange={(e) => handleFileChange('icon', e)}
              />
            </div>

            <div className="min-w-0 pb-1">
              <div className="text-[15px] font-bold text-text-strong truncate">
                r/{cleanedPreviewName}
              </div>
              <button
                type="button"
                onClick={() => iconInputRef.current?.click()}
                className="text-[11px] font-semibold text-link-blue hover:underline"
              >
                {iconFile ? 'Change icon' : 'Upload icon'}
              </button>
            </div>
          </div>
        </div>

        {/* Community Name */}
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label
              htmlFor="community-name-input"
              className="text-[13px] font-semibold text-text-strong"
            >
              Community name <span style={{ color: 'var(--brand-orange)' }}>*</span>
            </label>
            <span className="text-[11px] text-text-weak tabular-nums">
              {name.replace(/^r\//i, '').length}/21
            </span>
          </div>
          <div
            className="flex items-center rounded-2xl px-3.5 h-11 transition-colors"
            style={{
              backgroundColor: 'var(--bg-pill)',
              border: '1px solid var(--border-weak)',
            }}
          >
            <span className="text-[14px] font-semibold text-text-weak select-none">r/</span>
            <input
              id="community-name-input"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              maxLength={21}
              placeholder="webdev"
              autoComplete="off"
              className="ml-0.5 flex-1 bg-transparent text-[14px] text-text-strong placeholder:text-text-weak focus:outline-none"
            />
          </div>
          <p className="mt-1 text-[11px] text-text-weak">
            3–21 characters. Letters, numbers, and underscores only.
          </p>
        </div>

        {/* Description */}
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label
              htmlFor="community-desc-input"
              className="text-[13px] font-semibold text-text-strong"
            >
              Description
            </label>
            <span className="text-[11px] text-text-weak tabular-nums">
              {description.length}/{MAX_DESC_LENGTH}
            </span>
          </div>
          <textarea
            id="community-desc-input"
            rows={3}
            value={description}
            maxLength={MAX_DESC_LENGTH}
            onChange={(e) => {
              setDescription(e.target.value);
              if (error) setError('');
            }}
            placeholder="Describe what members discuss and share here..."
            className="w-full resize-y rounded-2xl px-3.5 py-2.5 text-[14px] text-text-strong placeholder:text-text-weak focus:outline-none"
            style={{
              backgroundColor: 'var(--bg-pill)',
              border: '1px solid var(--border-weak)',
            }}
          />
        </div>

        <p className="text-[11px] text-text-weak">
          Optional icon &amp; banner images: JPEG, PNG, WEBP, or GIF up to 5MB each.
        </p>

        {error && (
          <div
            role="alert"
            className="rounded-xl px-3.5 py-2.5 text-[13px] font-medium"
            style={{
              backgroundColor: 'var(--danger-bg)',
              color: 'var(--danger)',
            }}
          >
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={handleClose}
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
            disabled={submitting || !name.trim()}
            className="shreddit-pill h-10 px-5 text-[14px] text-white transition-colors disabled:opacity-50"
            style={{ backgroundColor: 'var(--brand-cta)' }}
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Create Community
          </button>
        </div>
      </form>
    </Modal>
  );
}
