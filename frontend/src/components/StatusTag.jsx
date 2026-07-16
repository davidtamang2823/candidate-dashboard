import "./StatusTag.css";

const STATUS_META = {
  new: { label: "New", tone: "info" },
  reviewed: { label: "Reviewed", tone: "warn" },
  hired: { label: "Hired", tone: "accent" },
  rejected: { label: "Rejected", tone: "danger" },
  archived: { label: "Archived", tone: "neutral" },
};

export default function StatusTag({ status }) {
  const meta = STATUS_META[status] || { label: status, tone: "neutral" };
  return (
    <span className={`status-tag status-tag--${meta.tone}`}>
      <span className="status-tag__bar" />
      {meta.label}
    </span>
  );
}
