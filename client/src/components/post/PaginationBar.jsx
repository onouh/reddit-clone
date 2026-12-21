import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';

function buildPageNumbers(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = new Set([1, totalPages, currentPage]);
  if (currentPage - 1 > 1) pages.add(currentPage - 1);
  if (currentPage + 1 < totalPages) pages.add(currentPage + 1);
  if (currentPage <= 3) {
    pages.add(2);
    pages.add(3);
    pages.add(4);
  }
  if (currentPage >= totalPages - 2) {
    pages.add(totalPages - 1);
    pages.add(totalPages - 2);
    pages.add(totalPages - 3);
  }
  const sorted = Array.from(pages).sort((a, b) => a - b);
  const result = [];
  for (let i = 0; i < sorted.length; i += 1) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) {
      result.push(`ellipsis-${sorted[i]}`);
    }
    result.push(sorted[i]);
  }
  return result;
}

/**
 * PaginationBar providing both a Shreddit "Load more" pill button and numbered page controls.
 */
export default function PaginationBar({
  pagination,
  onPageChange,
  onLoadMore,
  loadingMore = false,
  disabled = false,
  className = '',
}) {
  if (!pagination) return null;

  const page = Number(pagination.page) || 1;
  const limit = Number(pagination.limit) || 0;
  const totalPages = Number(pagination.totalPages) || 1;
  const totalItems = Number(pagination.totalItems) || 0;
  const hasNextPage =
    typeof pagination.hasNextPage === 'boolean' ? pagination.hasNextPage : page < totalPages;
  const hasPrevPage =
    typeof pagination.hasPrevPage === 'boolean' ? pagination.hasPrevPage : page > 1;

  if (totalItems === 0 && totalPages <= 1 && !hasNextPage) return null;

  const pageTokens = buildPageNumbers(page, totalPages);
  const startItem = limit > 0 && totalItems > 0 ? (page - 1) * limit + 1 : 0;
  const endItem = limit > 0 && totalItems > 0 ? Math.min(totalItems, page * limit) : 0;

  return (
    <div
      className={`mt-5 flex flex-col items-center gap-3 pb-4 ${className}`}
      aria-label="Pagination"
    >
      {hasNextPage && onLoadMore && (
        <button
          type="button"
          onClick={() => onLoadMore(page + 1)}
          disabled={loadingMore || disabled}
          className="shreddit-pill h-10 px-6 text-[14px] hover:bg-bg-hover disabled:opacity-60"
          style={{
            backgroundColor: 'var(--bg-pill)',
            color: 'var(--text-strong)',
          }}
        >
          {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
          <span>{loadingMore ? 'Loading...' : 'Load more'}</span>
        </button>
      )}

      {(totalPages > 1 || totalItems > 0) && onPageChange && (
        <nav className="flex flex-wrap items-center justify-center gap-1" aria-label="Page navigation">
          <button
            type="button"
            onClick={() => onPageChange(page - 1)}
            disabled={!hasPrevPage || disabled || loadingMore}
            aria-label="Previous page"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-text-strong transition-colors hover:bg-bg-hover disabled:opacity-35 disabled:hover:bg-transparent"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          {pageTokens.map((token) => {
            if (typeof token === 'string') {
              return (
                <span
                  key={token}
                  className="inline-flex h-8 w-6 items-center justify-center text-[13px] text-text-weak select-none"
                >
                  …
                </span>
              );
            }
            const isCurrent = token === page;
            return (
              <button
                key={token}
                type="button"
                onClick={() => onPageChange(token)}
                disabled={disabled || loadingMore}
                aria-current={isCurrent ? 'page' : undefined}
                aria-label={`Page ${token}`}
                className="inline-flex h-8 min-w-[32px] items-center justify-center rounded-full px-2 text-[13px] font-semibold transition-colors tabular-nums"
                style={{
                  backgroundColor: isCurrent ? 'var(--btn-primary-bg)' : 'transparent',
                  color: isCurrent ? 'var(--btn-primary-text)' : 'var(--text-strong)',
                }}
              >
                {token}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => onPageChange(page + 1)}
            disabled={!hasNextPage || disabled || loadingMore}
            aria-label="Next page"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-text-strong transition-colors hover:bg-bg-hover disabled:opacity-35 disabled:hover:bg-transparent"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </nav>
      )}

      {totalItems > 0 && (
        <span className="text-[11px] text-text-weak tabular-nums">
          {startItem > 0 && endItem >= startItem
            ? `Showing ${startItem}–${endItem} of ${totalItems} · Page ${page} of ${totalPages}`
            : `Page ${page} of ${totalPages} · ${totalItems} total`}
        </span>
      )}
    </div>
  );
}
