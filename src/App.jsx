import { BrowserRouter, Routes, Route, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import Storefront from './components/Storefront';
import AdminLogin from './components/AdminLogin';
import AdminDashboard from './components/AdminDashboard';

// Wrapper for AdminDashboard navigation
function AdminDashboardWrapper() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const back = () => navigate('/');
  if (params.has('login')) return <AdminLogin onBackToStore={back} />;
  return <AdminDashboard preview onBackToStore={back} onLogin={() => navigate('/dashboard?login')}
    save={(_action, payload) => ({ ...payload, success: true })} />;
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
