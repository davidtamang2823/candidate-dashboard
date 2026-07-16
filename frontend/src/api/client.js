const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

let authToken = null;

/** Called once by AuthProvider so the client always has the current token
 * without every call site needing to pass it explicitly. */
export function setAuthToken(token) {
  authToken = token;
  console.log("Token", authToken)
}

async function request(path, { method = "GET", body, params } = {}) {
  console.log("authToken =", authToken);
  const url = new URL(API_BASE_URL + path);
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, value);
      }
    });
  }

  const headers = { "Content-Type": "application/json" };

  const session = JSON.parse(
    localStorage.getItem("candidate_dashboard_session") || "null"
  );

  if (session?.token) {
    headers.Authorization = `Bearer ${session.token}`;
  }

  // console.log(headers);


  // if (authToken) headers.Authorization = `Bearer ${authToken}`;
  // console.log("Requestion header token ", authToken)

  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (networkErr) {
    throw new ApiError(
      "Could not reach the server. Check that the backend is running.",
      0
    );
  }

  if (res.status === 204) return null;

  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const detail = data?.detail || res.statusText || "Request failed";
    throw new ApiError(
      typeof detail === "string" ? detail : JSON.stringify(detail),
      res.status
    );
  }

  return data;
}

export const api = {
  register: (email, password) =>
    request("/auth/register", { method: "POST", body: { email, password } }),
  login: (email, password) =>
    request("/auth/login", { method: "POST", body: { email, password } }),

  listCandidates: (filters, page, pageSize) =>
    request("/candidates", {
      params: {
        status: filters.status,
        role_applied: filters.roleApplied,
        skill: filters.skill,
        keyword: filters.keyword,
        page,
        page_size: pageSize,
      },
    }),
  createCandidate: (payload) =>
    request("/candidates", { method: "POST", body: payload }),
  getCandidate: (id) => request(`/candidates/${id}`),
  deleteCandidate: (id) => request(`/candidates/${id}`, { method: "DELETE" }),

  submitScore: (candidateId, payload) =>
    request(`/candidates/${candidateId}/scores`, {
      method: "POST",
      body: payload,
    }),

  updateNotes: (candidateId, internalNotes) =>
    request(`/candidates/${candidateId}/notes`, {
      method: "PATCH",
      body: { internal_notes: internalNotes },
    }),

  triggerSummary: (candidateId) =>
    request(`/candidates/${candidateId}/summary`, { method: "POST" }),
};

export { API_BASE_URL };
