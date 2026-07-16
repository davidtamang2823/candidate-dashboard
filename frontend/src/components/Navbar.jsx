import { Link } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import "./Navbar.css";

export default function Navbar() {
  const { session, isAdmin, logout } = useAuth();

  return (
    <header className="navbar">
      <Link to="/candidates" className="navbar__brand">
        <span className="navbar__mark">CR</span>
        <span className="navbar__title">Candidate Review</span>
      </Link>

      {session && (
        <div className="navbar__user">
          <span className={`navbar__role navbar__role--${session.role}`}>
            {isAdmin ? "Admin" : "Reviewer"}
          </span>
          <span className="navbar__email mono">{session.email}</span>
          <button className="btn btn-ghost btn-sm" onClick={logout}>
            Log out
          </button>
        </div>
      )}
    </header>
  );
}
