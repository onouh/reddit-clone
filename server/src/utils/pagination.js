/**
 * Safely parses page and limit query params with upper-bound clamping.
 * Supports both options object and positional (defaultLimit, maxLimit) calls.
 */
function parsePagination(query = {}, defaultLimitOrOpts = 10, maxLimitArg = 50) {
  let defaultLimit = 10;
  let maxLimit = 50;

  if (defaultLimitOrOpts && typeof defaultLimitOrOpts === 'object') {
    defaultLimit = Number.isInteger(defaultLimitOrOpts.defaultLimit) && defaultLimitOrOpts.defaultLimit > 0
      ? defaultLimitOrOpts.defaultLimit
      : 10;
    maxLimit = Number.isInteger(defaultLimitOrOpts.maxLimit) && defaultLimitOrOpts.maxLimit > 0
      ? defaultLimitOrOpts.maxLimit
      : 50;
  } else {
    if (Number.isInteger(defaultLimitOrOpts) && defaultLimitOrOpts > 0) {
      defaultLimit = defaultLimitOrOpts;
    }
    if (Number.isInteger(maxLimitArg) && maxLimitArg > 0) {
      maxLimit = maxLimitArg;
    }
  }

  const safeQuery = query && typeof query === 'object' ? query : {};
  const rawPage = Number.parseInt(safeQuery.page, 10);
  const rawLimit = Number.parseInt(safeQuery.limit, 10);

  const page = Number.isInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 100000) : 1;
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, maxLimit) : Math.min(defaultLimit, maxLimit);
  const skip = (page - 1) * limit;

  return { page, limit, skip };
}

/**
 * Builds consistent pagination metadata.
 */
function buildPagination(page, limit, totalItems) {
  const safeLimit = Number.isInteger(limit) && limit > 0 ? limit : 10;
  const safeTotal = Math.max(0, Number.isFinite(Number(totalItems)) ? Math.floor(Number(totalItems)) : 0);
  const totalPages = Math.max(1, Math.ceil(safeTotal / safeLimit));
  const safePage = Number.isInteger(page) && page > 0 ? page : 1;

  return {
    page: safePage,
    limit: safeLimit,
    totalItems: safeTotal,
    totalPages,
    hasNextPage: safePage < totalPages,
    hasPrevPage: safePage > 1,
  };
}

module.exports = {
  parsePagination,
  buildPagination,
};
