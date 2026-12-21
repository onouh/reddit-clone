import { useEffect, useState } from 'react';
import { Flag, Loader2 } from 'lucide-react';
import reportApi from '../../api/reportApi.js';
import { extractApiError } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import Modal from '../common/Modal.jsx';
import { useToast } from '../common/Toast.jsx';

const REPORT_REASONS = [
  'Spam or self-promotion',
  'Harassment or hate speech',
  'Misinformation',
  'Breaks community rules',
  'Harmful or unsafe content',
  'Other',
];

const MAX_REASON_LENGTH = 500;

/**
 * Shreddit modal for reporting a Post or Comment to community moderators.
 */
export default function ReportModal({
  open,
  onClose,
  targetType = 'Post', // 'Post' | 'Comment'
  targetId,
  communityName = '',
  onSubmitted,
}) {
  const { isAuthenticated, openAuthModal } = useAuth();
  const { toast } = useToast();

  const [selectedReason, setSelectedReason] = useState(REPORT_REASONS[0]);
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) {
      setSelectedReason(REPORT_REASONS[0]);
      setDetails('');
      setError('');
    }
  }, [open]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onClose?.();
      openAuthModal('login');
      return;
    }
    if (!targetId) {
      setError('Missing target to report.');
      return;
    }

    const trimmedDetails = details.trim();
    const combinedReason =
      selectedReason === 'Other'
        ? trimmedDetails
        : trimmedDetails
          ? `${selectedReason}: ${trimmedDetails}`
          : selectedReason;

    if (!combinedReason || combinedReason.length < 3) {
      setError('Please describe the reason for your report.');
      return;
    }
    if (combinedReason.length > MAX_REASON_LENGTH) {
      setError(`Report reason must be ${MAX_REASON_LENGTH} characters or fewer.`);
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const data = await reportApi.create({
        targetType,
        targetId,
        reason: combinedReason,
      });
      toast.success('Report submitted to moderators');
      onSubmitted?.(data?.report);
      onClose?.();
    } catch (err) {
      setError(extractApiError(err, 'Could not submit report.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !submitting && onClose?.()}
      title={`Report ${targetType.toLowerCase()}`}
      maxWidth="460px"
    >
      <p className="text-[13px] text-text-weak">
        {communityName
          ? `Help moderators of r/${communityName} review this ${targetType.toLowerCase()}.`
          : `Help community moderators review this ${targetType.toLowerCase()}.`}
      </p>

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Report reason">
          {REPORT_REASONS.map((reason) => {
            const active = selectedReason === reason;
            return (
              <button
                key={reason}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  setSelectedReason(reason);
                  if (error) setError('');
                }}
                className="shreddit-pill h-8 px-3 text-[12px] transition-colors"
                style={{
                  backgroundColor: active ? 'var(--btn-primary-bg)' : 'var(--bg-pill)',
                  color: active ? 'var(--btn-primary-text)' : 'var(--text-strong)',
                }}
              >
                {reason}
              </button>
            );
          })}
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label
              htmlFor={`report-details-${targetId || 'x'}`}
              className="text-[12px] font-semibold text-text-strong"
            >
              Additional details {selectedReason === 'Other' ? '(required)' : '(optional)'}
            </label>
            <span className="text-[11px] text-text-weak tabular-nums">
              {details.length}/400
            </span>
          </div>
          <textarea
            id={`report-details-${targetId || 'x'}`}
            rows={3}
            maxLength={400}
            value={details}
            onChange={(e) => {
              setDetails(e.target.value);
              if (error) setError('');
            }}
            placeholder="Share context that helps moderators evaluate this report..."
            className="w-full resize-y rounded-2xl px-3.5 py-2.5 text-[13px] text-text-default placeholder:text-text-weak focus:outline-none"
            style={{
              backgroundColor: 'var(--bg-pill)',
              border: '1px solid var(--border-weak)',
            }}
          />
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl px-3.5 py-2 text-[12px] font-medium"
            style={{
              backgroundColor: 'var(--danger-bg)',
              color: 'var(--danger)',
            }}
          >
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="shreddit-pill h-9 px-4 text-[13px] hover:bg-bg-hover"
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
            className="shreddit-pill h-9 px-4 text-[13px] text-white disabled:opacity-60"
            style={{ backgroundColor: 'var(--brand-cta)' }}
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Flag className="h-3.5 w-3.5" />
            )}
            Submit Report
          </button>
        </div>
      </form>
    </Modal>
  );
}
