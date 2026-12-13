import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import Storefront from './components/Storefront';
import AdminDashboard from './components/AdminDashboard';

// Wrapper for AdminDashboard navigation
function AdminDashboardWrapper() {
  const navigate = useNavigate();
  return <AdminDashboard onBackToStore={() => navigate('/')}
    onLogin={() => window.location.assign('https://trendtopia.shahadatsarker.com/admin')} />;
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
