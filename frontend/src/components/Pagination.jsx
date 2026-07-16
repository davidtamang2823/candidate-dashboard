import "./Pagination.css";

export default function Pagination({ page, totalPages, total, onChange }) {
  if (total === 0) return null;

  const canPrev = page > 1;
  const canNext = page < totalPages;

  return (
    <div className="pagination">
      <span className="pagination__summary mono">
        Page {page} of {totalPages || 1} &middot; {total} candidate{total === 1 ? "" : "s"}
      </span>
      <div className="pagination__controls">
        <button
          className="btn btn-sm"
          disabled={!canPrev}
          onClick={() => onChange(page - 1)}
        >
          ← Prev
        </button>
        <button
          className="btn btn-sm"
          disabled={!canNext}
          onClick={() => onChange(page + 1)}
        >
          Next →
        </button>
      </div>
    </div>
  );
}
