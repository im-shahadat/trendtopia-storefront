import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import Storefront from './components/Storefront';
import AdminLogin from './components/AdminLogin';

// Wrapper for AdminDashboard navigation
function AdminDashboardWrapper() {
  const navigate = useNavigate();
  return <AdminLogin onBackToStore={() => navigate('/')} />;
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Customer Storefront Route */}
        <Route path="/" element={<Storefront />} />

        {/* Admin Dashboard Route */}
        <Route path="/dashboard" element={<AdminDashboardWrapper />} />

        {/* Fallback */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
