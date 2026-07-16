import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../hooks/useAuth";
import StatusTag from "../components/StatusTag";
import SkillChip from "../components/SkillChip";
import SignalBar from "../components/SignalBar";
import "./CandidateDetailPage.css";

const SCORE_CATEGORIES = ["technical", "communication", "problem_solving", "culture_fit", "leadership"];

function formatDateTime(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString();
}

export default function CandidateDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isAdmin, session } = useAuth();

  const [candidate, setCandidate] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const pollRef = useRef(null);

  const fetchCandidate = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const data = await api.getCandidate(id);
      setCandidate(data);
      return data;
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      if (!silent) setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchCandidate();
    return () => clearInterval(pollRef.current);
  }, [fetchCandidate]);

  // If the summary is already mid-generation (e.g. page was reloaded), resume polling.
  useEffect(() => {
    if (candidate?.ai_summary_status === "pending" && !pollRef.current) {
      startPolling();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidate?.ai_summary_status]);

  const startPolling = () => {
    clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      const data = await fetchCandidate({ silent: true });
      if (data && data.ai_summary_status !== "pending") {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    }, 1000);
  };

  const handleTriggerSummary = async () => {
    try {
      await api.triggerSummary(id);
      setCandidate((prev) => prev && { ...prev, ai_summary_status: "pending" });
      startPolling();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleArchive = async () => {
    if (!window.confirm(`Archive ${candidate.name}? This will not delete their record, only mark it archived.`)) return;
    try {
      await api.deleteCandidate(id);
      navigate("/candidates");
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading) {
    return <div className="detail-page"><p className="detail-page__status">Loading candidate…</p></div>;
  }

  if (error && !candidate) {
    return (
      <div className="detail-page">
        <div className="error-banner">{error}</div>
        <Link className="btn" style={{ marginTop: 16 }} to="/candidates">← Back to candidates</Link>
      </div>
    );
  }

  if (!candidate) return null;

  return (
    <div className="detail-page">
      <Link to="/candidates" className="detail-page__back">← All candidates</Link>

      <div className="detail-header">
        <div>
          <p className="eyebrow">Role applied — {candidate.role_applied}</p>
          <h1 className="detail-header__name">{candidate.name}</h1>
          <div className="detail-header__meta">
            <StatusTag status={candidate.status} />
            <span className="mono detail-header__email">{candidate.email}</span>
            <span className="detail-header__dot">·</span>
            <span className="mono detail-header__date">added {formatDateTime(candidate.created_at)}</span>
          </div>
        </div>
        {isAdmin && candidate.status !== "archived" && (
          <button className="btn" onClick={handleArchive}>Archive candidate</button>
        )}
      </div>

      {candidate.skills.length > 0 && (
        <div className="detail-skills">
          {candidate.skills.map((s) => <SkillChip key={s}>{s}</SkillChip>)}
        </div>
      )}

      {error && <div className="error-banner" style={{ marginTop: 16 }}>{error}</div>}

      <div className="detail-grid">
        <div className="detail-main">
          <ScoresPanel candidate={candidate} session={session} isAdmin={isAdmin} onScored={fetchCandidate} />
        </div>

        <div className="detail-side">
          <SummaryPanel
            candidate={candidate}
            onTrigger={handleTriggerSummary}
          />
          {isAdmin && (
            <NotesPanel candidate={candidate} onSaved={fetchCandidate} />
          )}
        </div>
      </div>
    </div>
  );
}

function ScoresPanel({ candidate, session, isAdmin, onScored }) {
  const [category, setCategory] = useState(SCORE_CATEGORIES[0]);
  const [score, setScore] = useState(0);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!score) {
      setFormError("Pick a score from 1 to 5 before submitting.");
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      await api.submitScore(candidate.id, { category, score, note: note || undefined });
      setScore(0);
      setNote("");
      await onScored();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="card panel">
      <div className="panel__header">
        <h2 className="panel__title">Scores</h2>
        <span className="eyebrow">{isAdmin ? "all reviewers" : "your scores only"}</span>
      </div>

      {candidate.scores.length === 0 ? (
        <p className="panel__empty">No scores logged yet. Be the first to review this candidate.</p>
      ) : (
        <ul className="score-list">
          {candidate.scores.map((s) => (
            <li key={s.id} className="score-list__item">
              <div className="score-list__top">
                <span className="score-list__category">{s.category.replace(/_/g, " ")}</span>
                <SignalBar value={s.score} size="sm" />
              </div>
              {s.note && <p className="score-list__note">{s.note}</p>}
              <div className="score-list__meta mono">
                reviewer #{s.reviewer_id}{s.reviewer_id === session.userId ? " (you)" : ""} · {formatDateTime(s.created_at)}
              </div>
            </li>
          ))}
        </ul>
      )}

      <form className="score-form" onSubmit={handleSubmit}>
        <p className="eyebrow score-form__title">Log a score</p>
        <div className="score-form__row">
          <div className="score-form__category">
            <label className="field-label" htmlFor="score-category">Category</label>
            <select
              id="score-category"
              className="select"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {SCORE_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c.replace(/_/g, " ")}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="field-label">Score</label>
            <SignalBar value={score} interactive size="lg" onChange={setScore} label="Set score" />
          </div>
        </div>
        <div>
          <label className="field-label" htmlFor="score-note">Note (optional)</label>
          <textarea
            id="score-note"
            className="textarea"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What stood out?"
          />
        </div>
        {formError && <div className="error-banner">{formError}</div>}
        <button className="btn btn-primary" type="submit" disabled={submitting}>
          {submitting ? "Submitting…" : "Submit score"}
        </button>
      </form>
    </div>
  );
}

function SummaryPanel({ candidate, onTrigger }) {
  const status = candidate.ai_summary_status;

  return (
    <div className="card panel">
      <div className="panel__header">
        <h2 className="panel__title">AI summary</h2>
      </div>

      {status === "none" && (
        <>
          <p className="panel__empty">No summary generated yet.</p>
          <button className="btn btn-primary" onClick={onTrigger}>Generate summary</button>
        </>
      )}

      {status === "pending" && (
        <div className="summary-pending">
          <span className="summary-pending__spinner" aria-hidden="true" />
          <span>Generating summary…</span>
        </div>
      )}

      {status === "error" && (
        <>
          <div className="error-banner">Summary generation failed. Please try again.</div>
          <button className="btn btn-primary" style={{ marginTop: 12 }} onClick={onTrigger}>Retry</button>
        </>
      )}

      {status === "ready" && (
        <>
          <p className="summary-text">{candidate.ai_summary}</p>
          <div className="panel__footnote mono">
            updated {formatDateTime(candidate.ai_summary_updated_at)}
          </div>
          <button className="btn btn-sm" style={{ marginTop: 12 }} onClick={onTrigger}>Regenerate</button>
        </>
      )}
    </div>
  );
}

function NotesPanel({ candidate, onSaved }) {
  const [notes, setNotes] = useState(candidate.internal_notes || "");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [formError, setFormError] = useState(null);

  useEffect(() => {
    setNotes(candidate.internal_notes || "");
  }, [candidate.internal_notes]);

  const handleSave = async () => {
    setSaving(true);
    setSaved(false);
    setFormError(null);
    try {
      await api.updateNotes(candidate.id, notes);
      await onSaved();
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card panel">
      <div className="panel__header">
        <h2 className="panel__title">Internal notes</h2>
        <span className="eyebrow">admin only</span>
      </div>
      <textarea
        className="textarea"
        rows={5}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Notes visible to admins only — referral source, compensation context, etc."
      />
      {formError && <div className="error-banner" style={{ marginTop: 8 }}>{formError}</div>}
      <div className="panel__actions">
        <button className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving}>
          {saving ? "Saving…" : "Save notes"}
        </button>
        {saved && <span className="panel__saved mono">Saved</span>}
      </div>
    </div>
  );
}
