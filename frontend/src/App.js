import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider } from "@/lib/AuthContext";
import { ProtectedRoute } from "@/lib/ProtectedRoute";
import AppShell from "@/layouts/AppShell";
import Dashboard from "@/pages/Dashboard";
import Tasks from "@/pages/Tasks";
import TugasRutin from "@/pages/TugasRutin";
import Spiritual from "@/pages/Spiritual";
import Raport from "@/pages/Raport";
import Monitoring from "@/pages/Monitoring";
import Sasaran from "@/pages/Sasaran";
import UsersManagement from "@/pages/UsersManagement";
import Profile from "@/pages/Profile";
import Login from "@/pages/auth/Login";
import Register from "@/pages/auth/Register";
import AuthCallback from "@/pages/auth/AuthCallback";
import Pending from "@/pages/auth/Pending";
import Harian from "@/pages/Harian";
import Laporan from "@/pages/Laporan";
import DonasiPublik from "@/pages/donasi/Publik";
import DonasiKelola from "@/pages/donasi/Kelola";
import Pengaturan from "@/pages/Pengaturan";
import MediaTim from "@/pages/MediaTim";
import Konten from "@/pages/Konten";

function AppRouter() {
  const location = useLocation();
  // OAuth callback detection (Emergent returns session_id in URL hash)
  if (location.hash?.includes("session_id=")) {
    return <AuthCallback />;
  }
  return (
    <Routes>
      <Route path="/donasi" element={<DonasiPublik />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/pending" element={<Pending />} />
      <Route element={<ProtectedRoute><AppShell /></ProtectedRoute>}>
        <Route index element={<Navigate to="/tasks" replace />} />
        <Route path="/harian" element={<Harian />} />
        <Route path="/laporan" element={<Laporan />} />
        <Route path="/pengaturan" element={<Pengaturan />} />
        <Route path="/media" element={<MediaTim />} />
        <Route path="/konten" element={<Konten />} />
        <Route path="/donasi-kelola" element={<ProtectedRoute requireSpv><DonasiKelola /></ProtectedRoute>} />
        <Route path="/beranda" element={<Dashboard />} />
        <Route path="/tasks" element={<Tasks />} />
        <Route path="/tugas-rutin" element={<TugasRutin />} />
        <Route path="/spiritual" element={<Spiritual />} />
        <Route path="/raport" element={<ProtectedRoute requireSpv><Raport /></ProtectedRoute>} />
        <Route path="/monitoring" element={<ProtectedRoute requireMonitor><Monitoring /></ProtectedRoute>} />
        <Route path="/target" element={<ProtectedRoute requireSpv><Sasaran /></ProtectedRoute>} />
        <Route path="/sasaran" element={<Navigate to="/target" replace />} />
        <Route path="/strategy" element={<Navigate to="/target" replace />} />
        <Route path="/users" element={<ProtectedRoute requireSpv><UsersManagement /></ProtectedRoute>} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/amaliyah" element={<Navigate to="/spiritual" replace />} />
        <Route path="/import" element={<Navigate to="/tasks" replace />} />
        <Route path="/arsip" element={<Navigate to="/tasks" replace />} />
        <Route path="/todo-rutin" element={<Navigate to="/tugas-rutin" replace />} />
      </Route>
    </Routes>
  );
}

function App() {
  return (
    <div className="App">
      <BrowserRouter>
        <AuthProvider>
          <AppRouter />
        </AuthProvider>
      </BrowserRouter>
    </div>
  );
}

export default App;
