import "./SignalBar.css";

/**
 * The dashboard's signature control: a 5-segment "signal" bar standing in
 * for a plain 1-5 number. Used read-only in lists/score history, and as
 * the interactive input in the scoring form (click or arrow-key a
 * segment to set the score) - one motif for both reading and recording
 * a score, rather than a star rating in one place and a <select> in
 * another.
 */
export default function SignalBar({
  value = 0,
  max = 5,
  size = "md",
  interactive = false,
  onChange,
  label,
}) {
  const segments = Array.from({ length: max }, (_, i) => i + 1);

  const handleKeyDown = (e) => {
    if (!interactive) return;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      onChange?.(Math.min(max, (value || 0) + 1));
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      onChange?.(Math.max(1, (value || 0) - 1));
    }
  };

  return (
    <div
      className={`signal-bar signal-bar--${size} ${interactive ? "signal-bar--interactive" : ""}`}
      role={interactive ? "slider" : "img"}
      aria-label={label || `Score: ${value} out of ${max}`}
      aria-valuenow={interactive ? value : undefined}
      aria-valuemin={interactive ? 1 : undefined}
      aria-valuemax={interactive ? max : undefined}
      tabIndex={interactive ? 0 : -1}
      onKeyDown={handleKeyDown}
    >
      {segments.map((seg) => (
        <span
          key={seg}
          className={`signal-bar__segment ${seg <= value ? "is-filled" : ""}`}
          onClick={interactive ? () => onChange?.(seg) : undefined}
          data-seg={seg}
        />
      ))}
      {size !== "xs" && (
        <span className="signal-bar__value mono">
          {value ? `${value}/${max}` : "—"}
        </span>
      )}
    </div>
  );
}
