import { useState } from "react";
import { api } from "../api/client";
import "./NewCandidateModal.css";

export default function NewCandidateModal({ onClose, onCreated }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [roleApplied, setRoleApplied] = useState("");
  const [skillsText, setSkillsText] = useState("");
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const skills = skillsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const candidate = await api.createCandidate({
        name,
        email,
        role_applied: roleApplied,
        skills,
      });
      onCreated(candidate);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" onClick={(e) => e.stopPropagation()}>
        <div className="modal__header">
          <h2 className="modal__title">New candidate</h2>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <form onSubmit={handleSubmit} className="modal__form">
          <div>
            <label className="field-label" htmlFor="c-name">Name</label>
            <input id="c-name" className="input" required value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="field-label" htmlFor="c-email">Email</label>
            <input id="c-email" type="email" className="input" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <label className="field-label" htmlFor="c-role">Role applied</label>
            <input id="c-role" className="input" required value={roleApplied} onChange={(e) => setRoleApplied(e.target.value)} />
          </div>
          <div>
            <label className="field-label" htmlFor="c-skills">Skills</label>
            <input
              id="c-skills"
              className="input"
              placeholder="Comma-separated, e.g. Python, React"
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
            />
          </div>

          {error && <div className="error-banner">{error}</div>}

          <div className="modal__actions">
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? "Creating…" : "Create candidate"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
