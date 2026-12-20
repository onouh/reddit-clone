const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;

const AVATAR_PALETTE = [
  '#FF4500',
  '#0079D3',
  '#46A508',
  '#DB0064',
  '#7E53C1',
  '#008985',
  '#D93A00',
  '#24A0ED',
  '#5A74CC',
  '#C48B00',
  '#EA0027',
  '#00A6A5',
];

export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB

export function formatScore(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    const formatted = (abs / 1_000_000).toFixed(1).replace(/\.0$/, '');
    return `${sign}${formatted}M`;
  }
  if (abs >= 1_000) {
    const formatted = (abs / 1_000).toFixed(1).replace(/\.0$/, '');
    return `${sign}${formatted}K`;
  }
  return String(Math.round(n));
}

export function formatRelativeTime(input) {
  if (!input) return '';
  const date = input instanceof Date ? input : new Date(input);
  const ms = date.getTime();
  if (Number.isNaN(ms)) return '';

  const diffSeconds = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSeconds < 45) return 'just now';
  const minutes = Math.floor(diffSeconds / 60);
  if (minutes < 60) return `${minutes} min. ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr. ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} mo. ago`;
  const years = Math.floor(days / 365);
  return `${years} yr. ago`;
}

export function formatShortTime(input) {
  if (!input) return '';
  const date = input instanceof Date ? input : new Date(input);
  const ms = date.getTime();
  if (Number.isNaN(ms)) return '';

  const diffSeconds = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSeconds < 60) return 'now';
  const minutes = Math.floor(diffSeconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo`;
  return `${Math.floor(days / 365)}y`;
}

export function formatFullDate(input) {
  if (!input) return '';
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function mediaUrl(fileId) {
  if (!fileId) return '';
  const raw =
    typeof fileId === 'string'
      ? fileId.trim()
      : typeof fileId === 'object' && fileId._id
        ? String(fileId._id).trim()
        : String(fileId).trim();

  if (!raw) return '';
  // Allow only safe relative /api/media/:id paths
  if (raw.startsWith('/api/media/')) {
    const idPart = raw.slice('/api/media/'.length).split('?')[0];
    if (OBJECT_ID_REGEX.test(idPart)) {
      return `/api/media/${idPart}`;
    }
    return '';
  }
  if (OBJECT_ID_REGEX.test(raw)) {
    return `/api/media/${raw}`;
  }
  return '';
}

const ALLOWED_IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|gif)$/i;

export function validateImageFile(file, maxBytes = MAX_IMAGE_BYTES) {
  if (!file) return { valid: false, error: 'No file selected.' };
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return {
      valid: false,
      error: 'Please upload a JPEG, PNG, WEBP, or GIF image.',
    };
  }
  if (typeof file.name === 'string' && file.name.trim() && !ALLOWED_IMAGE_EXTENSIONS.test(file.name.trim())) {
    return {
      valid: false,
      error: 'Image file must end in .jpg, .jpeg, .png, .webp, or .gif.',
    };
  }
  if (typeof file.size !== 'number' || file.size <= 0) {
    return {
      valid: false,
      error: 'Selected image file is empty.',
    };
  }
  if (file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return {
      valid: false,
      error: `Image must be smaller than ${maxMb}MB.`,
    };
  }
  return { valid: true, error: null };
}

export function getDeterministicColor(seed) {
  const str = String(seed || 'reddit');
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  const index = Math.abs(hash) % AVATAR_PALETTE.length;
  return AVATAR_PALETTE[index];
}

export function getInitials(label, fallback = 'r/') {
  const str = String(label || '').trim();
  if (!str) return fallback;
  const cleaned = str.replace(/^(r\/|u\/)/i, '');
  if (!cleaned) return fallback;
  return cleaned.charAt(0).toUpperCase();
}
