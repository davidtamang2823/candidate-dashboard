import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import StatusTag from "../components/StatusTag";
import SkillChip from "../components/SkillChip";
import Pagination from "../components/Pagination";
import NewCandidateModal from "../components/NewCandidateModal";
import "./CandidateListPage.css";

const STATUS_OPTIONS = ["", "new", "reviewed", "hired", "rejected", "archived"];

function useDebouncedValue(value, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

export default function CandidateListPage() {
  const navigate = useNavigate();

  const [statusFilter, setStatusFilter] = useState("");
  const [roleApplied, setRoleApplied] = useState("");
  const [skill, setSkill] = useState("");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [showNewModal, setShowNewModal] = useState(false);

  const debouncedRole = useDebouncedValue(roleApplied);
  const debouncedSkill = useDebouncedValue(skill);
  const debouncedKeyword = useDebouncedValue(keyword);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchCandidates = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.listCandidates(
        { status: statusFilter, roleApplied: debouncedRole, skill: debouncedSkill, keyword: debouncedKeyword },
        page,
        20
      );
      setData(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, debouncedRole, debouncedSkill, debouncedKeyword, page]);

  useEffect(() => {
    fetchCandidates();
  }, [fetchCandidates]);

  // Reset to page 1 whenever filters change
  useEffect(() => {
    setPage(1);
  }, [statusFilter, debouncedRole, debouncedSkill, debouncedKeyword]);

  const clearFilters = () => {
    setStatusFilter("");
    setRoleApplied("");
    setSkill("");
    setKeyword("");
  };

  const hasFilters = statusFilter || roleApplied || skill || keyword;

  return (
    <div className="list-page">
      <div className="list-page__header">
        <div>
          <p className="eyebrow">Candidate review workspace</p>
          <h1>Candidates</h1>
        </div>
        <button className="btn btn-primary" onClick={() => setShowNewModal(true)}>
          + New candidate
        </button>
      </div>

      <div className="filter-bar card">
        <div className="filter-bar__field">
          <label className="field-label" htmlFor="f-status">Status</label>
          <select
            id="f-status"
            className="select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>{s ? s[0].toUpperCase() + s.slice(1) : "Any status"}</option>
            ))}
          </select>
        </div>
        <div className="filter-bar__field">
          <label className="field-label" htmlFor="f-role">Role applied</label>
          <input
            id="f-role"
            className="input"
            placeholder="e.g. Backend Engineer"
            value={roleApplied}
            onChange={(e) => setRoleApplied(e.target.value)}
          />
        </div>
        <div className="filter-bar__field">
          <label className="field-label" htmlFor="f-skill">Skill</label>
          <input
            id="f-skill"
            className="input"
            placeholder="e.g. Python"
            value={skill}
            onChange={(e) => setSkill(e.target.value)}
          />
        </div>
        <div className="filter-bar__field filter-bar__field--grow">
          <label className="field-label" htmlFor="f-keyword">Keyword</label>
          <input
            id="f-keyword"
            className="input"
            placeholder="Search name or email"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
        </div>
        {hasFilters && (
          <button className="btn btn-ghost btn-sm filter-bar__clear" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </div>

      {error && <div className="error-banner" style={{ marginBottom: 16 }}>{error}</div>}

      <div className="card candidate-table-wrap">
        <table className="candidate-table">
          <thead>
            <tr>
              <th>Candidate</th>
              <th>Role applied</th>
              <th>Status</th>
              <th>Skills</th>
              <th>Added</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr><td colSpan={5} className="candidate-table__empty">Loading candidates…</td></tr>
            )}
            {!loading && data && data.items.length === 0 && (
              <tr>
                <td colSpan={5} className="candidate-table__empty">
                  No candidates match these filters.
                  {hasFilters && (
                    <>
                      {" "}
                      <button className="btn btn-ghost btn-sm" onClick={clearFilters}>Clear filters</button>
                    </>
                  )}
                </td>
              </tr>
            )}
            {!loading && data && data.items.map((c) => (
              <tr key={c.id} className="candidate-row" onClick={() => navigate(`/candidates/${c.id}`)}>
                <td>
                  <div className="candidate-row__name">{c.name}</div>
                  <div className="candidate-row__email mono">{c.email}</div>
                </td>
                <td>{c.role_applied}</td>
                <td><StatusTag status={c.status} /></td>
                <td>
                  <div className="candidate-row__skills">
                    {c.skills.slice(0, 4).map((s) => <SkillChip key={s}>{s}</SkillChip>)}
                    {c.skills.length > 4 && <span className="mono candidate-row__more">+{c.skills.length - 4}</span>}
                  </div>
                </td>
                <td className="mono candidate-row__date">
                  {new Date(c.created_at).toLocaleDateString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data && (
        <Pagination
          page={data.page}
          totalPages={data.total_pages}
          total={data.total}
          onChange={setPage}
        />
      )}

      {showNewModal && (
        <NewCandidateModal
          onClose={() => setShowNewModal(false)}
          onCreated={(candidate) => {
            setShowNewModal(false);
            navigate(`/candidates/${candidate.id}`);
          }}
        />
      )}
    </div>
  );
}
