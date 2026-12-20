import { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, Trash2 } from 'lucide-react';
import Modal from '../common/Modal.jsx';
import Avatar from '../common/Avatar.jsx';
import { useToast } from '../common/Toast.jsx';
import userApi from '../../api/userApi.js';
import { extractApiError } from '../../api/client.js';
import {
  ALLOWED_IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  validateImageFile,
} from '../common/formatUtils.js';

const MAX_DISPLAY_NAME = 60;
const MAX_BIO = 300;
const ALLOWED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif']);

function hasAllowedExtension(filename = '') {
  const parts = String(filename).toLowerCase().split('.');
  if (parts.length < 2) return false;
  return ALLOWED_EXTENSIONS.has(parts[parts.length - 1]);
}

/**
 * Modal for editing the authenticated user's displayName, bio, and avatar (GridFS multipart upload).
 */
export function EditProfileModal({ open, onClose, user, onUpdated }) {
  const { toast } = useToast();
  const fileInputRef = useRef(null);

  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [avatarFile, setAvatarFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Sync form state whenever modal opens or user changes
  useEffect(() => {
    if (!open) return;
    setDisplayName(user?.displayName || user?.username || '');
    setBio(user?.bio || '');
    setAvatarFile(null);
    setError('');
    setSubmitting(false);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
  }, [open, user]);

  // Revoke object URL on unmount or replacement
  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const handleFileChange = (event) => {
    const file = event.target.files?.[0];
    // Reset input so re-selecting the same file triggers onChange
    event.target.value = '';
    if (!file) return;

    const validation = validateImageFile(file, MAX_IMAGE_BYTES);
    if (!validation.valid) {
      setError(validation.error);
      return;
    }

    if (!hasAllowedExtension(file.name)) {
      setError('Invalid file extension. Please choose a JPG, PNG, WEBP, or GIF image.');
      return;
    }

    setError('');
    setAvatarFile(file);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
  };

  const handleClearSelectedAvatar = () => {
    setAvatarFile(null);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
    setError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;

    const trimmedName = displayName.trim();
    const trimmedBio = bio.trim();

    if (trimmedName.length > MAX_DISPLAY_NAME) {
      setError(`Display name must be ${MAX_DISPLAY_NAME} characters or fewer.`);
      return;
    }
    if (trimmedBio.length > MAX_BIO) {
      setError(`Bio must be ${MAX_BIO} characters or fewer.`);
      return;
    }
    if (avatarFile) {
      const validation = validateImageFile(avatarFile, MAX_IMAGE_BYTES);
      if (!validation.valid) {
        setError(validation.error);
        return;
      }
    }

    setSubmitting(true);
    setError('');

    try {
      const formData = new FormData();
      formData.append('displayName', trimmedName || user?.username || '');
      formData.append('bio', trimmedBio);
      if (avatarFile) {
        formData.append('avatar', avatarFile);
      }

      const data = await userApi.updateMe(formData);
      const updatedUser = data?.user || null;
      toast.success('Profile updated');
      onUpdated?.(updatedUser);
      onClose?.();
    } catch (err) {
      const message = extractApiError(err, 'Failed to update profile.');
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    if (submitting) return;
    onClose?.();
  };

  return (
    <Modal open={open} onClose={handleClose} title="Edit profile" maxWidth="480px">
      <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
        {/* Avatar picker & preview */}
        <div className="flex items-center gap-4">
          <div className="relative shrink-0">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="New avatar preview"
                className="h-20 w-20 rounded-full object-cover"
                style={{
                  border: '2px solid var(--border-default)',
                  backgroundColor: 'var(--bg-pill)',
                }}
              />
            ) : (
              <Avatar
                fileId={user?.avatarFileId}
                name={user?.displayName || user?.username || ''}
                size={80}
                kind="user"
              />
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={submitting}
              aria-label="Upload new avatar"
              className="absolute bottom-0 right-0 inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors"
              style={{
                backgroundColor: 'var(--btn-primary-bg)',
                color: 'var(--btn-primary-text)',
                border: '2px solid var(--bg-modal)',
              }}
            >
              <Camera className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold text-text-strong">Avatar image</p>
            <p className="mt-0.5 text-[12px] text-text-weak">
              JPG, PNG, WEBP, or GIF. Maximum 5MB.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={submitting}
                className="shreddit-pill h-8 px-3 text-[12px]"
                style={{
                  backgroundColor: 'var(--bg-pill)',
                  color: 'var(--text-strong)',
                }}
              >
                Choose image
              </button>
              {avatarFile && (
                <button
                  type="button"
                  onClick={handleClearSelectedAvatar}
                  disabled={submitting}
                  className="shreddit-pill h-8 px-2.5 text-[12px]"
                  style={{
                    backgroundColor: 'var(--danger-bg)',
                    color: 'var(--danger)',
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remove</span>
                </button>
              )}
            </div>
            {avatarFile && (
              <p className="mt-1 truncate text-[12px] text-text-weak">
                Selected: {avatarFile.name}
              </p>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept={ALLOWED_IMAGE_TYPES.join(',')}
            onChange={handleFileChange}
            className="sr-only"
            aria-label="Avatar file input"
          />
        </div>

        {/* Display name */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="edit-profile-display-name"
              className="text-[13px] font-semibold text-text-strong"
            >
              Display name
            </label>
            <span className="text-[12px] text-text-weak">
              {displayName.length}/{MAX_DISPLAY_NAME}
            </span>
          </div>
          <input
            id="edit-profile-display-name"
            type="text"
            value={displayName}
            maxLength={MAX_DISPLAY_NAME}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder={user?.username || 'Your display name'}
            disabled={submitting}
            className="shreddit-input h-10 w-full rounded-xl px-3.5 text-[14px]"
          />
          <p className="text-[12px] text-text-weak">
            Shown on your profile. Your handle remains u/{user?.username}.
          </p>
        </div>

        {/* Bio */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="edit-profile-bio"
              className="text-[13px] font-semibold text-text-strong"
            >
              About (bio)
            </label>
            <span className="text-[12px] text-text-weak">
              {bio.length}/{MAX_BIO}
            </span>
          </div>
          <textarea
            id="edit-profile-bio"
            value={bio}
            maxLength={MAX_BIO}
            rows={4}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Tell others a little about yourself..."
            disabled={submitting}
            className="shreddit-input w-full resize-none rounded-xl px-3.5 py-2.5 text-[14px] leading-relaxed"
          />
        </div>

        {/* Inline error message */}
        {error && (
          <div
            role="alert"
            className="rounded-xl px-3.5 py-2.5 text-[13px] font-medium"
            style={{
              backgroundColor: 'var(--danger-bg)',
              color: 'var(--danger)',
              border: '1px solid var(--brand-orange)',
            }}
          >
            {error}
          </div>
        )}

        {/* Footer actions */}
        <div
          className="flex items-center justify-end gap-2 pt-3"
          style={{ borderTop: '1px solid var(--border-weak)' }}
        >
          <button
            type="button"
            onClick={handleClose}
            disabled={submitting}
            className="shreddit-pill h-10 px-4 text-[14px]"
            style={{
              backgroundColor: 'var(--bg-pill)',
              color: 'var(--text-strong)',
            }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="shreddit-pill h-10 px-5 text-[14px] disabled:opacity-60"
            style={{
              backgroundColor: 'var(--brand-cta)',
              color: '#FFFFFF',
            }}
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{submitting ? 'Saving...' : 'Save changes'}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default EditProfileModal;
