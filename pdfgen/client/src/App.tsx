import { Navigate, NavLink, Outlet, Route, Routes, useNavigate } from 'react-router-dom';
import { useAuth } from './auth';
import Admin from './pages/Admin';
import Archive from './pages/Archive';
import { Forgot, Home, Login, Register, Reset } from './pages/AuthPages';
import Generate from './pages/Generate';
import Profile from './pages/Profile';
import TemplateEditor from './pages/TemplateEditor';
import Templates from './pages/Templates';

/** Каркас сторінок авторизованого користувача: шапка з навігацією та вміст. */
function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  if (!user) return <Navigate to="/" replace />;
  return (
    <>
      <header className="topbar">
        <span className="brand">PDFGen</span>
        <nav>
          <NavLink to="/templates">Шаблони</NavLink>
          <NavLink to="/archive">Архів</NavLink>
          <NavLink to="/profile">Профіль</NavLink>
          {user.role === 'admin' && <NavLink to="/admin">Адміністрування</NavLink>}
        </nav>
        <span className="who">{user.name || user.email}</span>
        <button className="btn small" onClick={() => { logout(); navigate('/'); }}>Вихід</button>
      </header>
      <main className="container">
        <Outlet />
      </main>
    </>
  );
}

function AdminOnly() {
  const { user } = useAuth();
  return user?.role === 'admin' ? <Admin /> : <Navigate to="/templates" replace />;
}

export default function App() {
  const { user, loading } = useAuth();
  if (loading) return <p className="center muted">Завантаження…</p>;
  return (
    <Routes>
      <Route path="/" element={user ? <Navigate to="/templates" replace /> : <Home />} />
      <Route path="/login" element={user ? <Navigate to="/templates" replace /> : <Login />} />
      <Route path="/register" element={user ? <Navigate to="/templates" replace /> : <Register />} />
      <Route path="/forgot" element={<Forgot />} />
      <Route path="/reset" element={<Reset />} />
      <Route element={<Layout />}>
        <Route path="/templates" element={<Templates />} />
        <Route path="/templates/:id" element={<TemplateEditor />} />
        <Route path="/generate/:id" element={<Generate />} />
        <Route path="/archive" element={<Archive />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/admin" element={<AdminOnly />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
