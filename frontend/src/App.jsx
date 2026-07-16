import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "./hooks/useAuth";
import ProtectedRoute from "./components/ProtectedRoute";
import LoginPage from "./pages/LoginPage";
import CandidateListPage from "./pages/CandidateListPage";
import CandidateDetailPage from "./pages/CandidateDetailPage";

export default function App() {
  console.log("App rendered");
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/candidates" element={<CandidateListPage />} />
            <Route path="/candidates/:id" element={<CandidateDetailPage />} />
          </Route>
          <Route path="/" element={<Navigate to="/candidates" replace />} />
          <Route path="*" element={<Navigate to="/candidates" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
