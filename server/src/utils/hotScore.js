const SECONDS_PER_BUCKET = 45000;

/**
 * Computes Reddit's logarithmic hot ranking score.
 * Formula: sign(s) * log10(max(|s|, 1)) + epochSeconds / 45000
 *
 * @param {number} score - Net vote score (upvotes - downvotes)
 * @param {Date|string|number} createdAt - Creation timestamp
 * @returns {number} Hot score rounded to 7 decimal places
 */
function computeHotScore(score, createdAt) {
  const s = Number.isFinite(Number(score)) ? Number(score) : 0;
  const order = Math.log10(Math.max(Math.abs(s), 1));

  let sign = 0;
  if (s > 0) {
    sign = 1;
  } else if (s < 0) {
    sign = -1;
  }

  let timestampMs;
  if (createdAt instanceof Date) {
    timestampMs = createdAt.getTime();
  } else if (typeof createdAt === 'number') {
    timestampMs = createdAt;
  } else if (createdAt) {
    timestampMs = new Date(createdAt).getTime();
  } else {
    timestampMs = Date.now();
  }

  if (!Number.isFinite(timestampMs)) {
    timestampMs = Date.now();
  }

  const epochSeconds = timestampMs / 1000;
  const raw = sign * order + epochSeconds / SECONDS_PER_BUCKET;

  return Math.round(raw * 1e7) / 1e7;
}

module.exports = {
  SECONDS_PER_BUCKET,
  computeHotScore,
};
