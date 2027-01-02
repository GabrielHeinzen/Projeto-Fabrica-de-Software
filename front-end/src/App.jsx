import { lazy, Suspense } from 'react';
import RedefinirSenha from './Components/Login/RedefinirSenha';
import Informacoes from './Informacoes';
import './App.css'
import MeuPerfil from './Components/MeuPerfil/MeuPerfil';
import { useState, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ToastProvider } from './Components/Toast/ToastProvider';
import MinhasEmpresas from './Components/MinhasEmpresas/MinhasEmpresas';
import Usuarios from './Components/Usuarios/Usuarios';
import Login from './Components/Login/Login';
import Documentos from './Components/Documentos/Documentos';
import AnexoDocumentos from './Components/AnexoDocumentos/AnexoDocumentos';
import Dashboard from './Components/Dashboard/Dashboard_1';
import DocumentosRecebidos from './Components/DocumentosRecebidos/DocumentosRecebidos'

const Previa = lazy(() => import('./Components/Relatorios/Previa'));

const loadStoredUser = () => {
  if (typeof window === 'undefined') {
    return null;
  }

  const stored = window.localStorage.getItem('authUser');

  if (!stored) {
    return null;
  }

  try {
    return JSON.parse(stored);
  } catch (err) {
    console.log(err);
    return null;
  }
};

function RequireAuth({ authed, children }) {
  const location = useLocation();

  if (!authed) {
    return <Navigate to="/Login" replace state={{ from: location }} />;
  }

  return children;
}

function App() {
  const [authUser, setAuthUser] = useState(loadStoredUser);
  const navigate = useNavigate();
  const isAuthed = Boolean(authUser?.token);
  const admin = authUser?.perfil === 'ADMIN';
  const [perfilAberto, setPerfilAberto] = useState(false);
  const token = authUser?.token;
  const location = useLocation();
  const redefinindo = location.pathname.toLowerCase() === '/redefinirsenha';

  // O backend é a fonte do perfil, inclusive para sessões anteriores à atualização.
  useEffect(() => {
    if (!token || redefinindo) return;
    const controller = new AbortController();
    const atualizar = async () => {
      try {
        const base = (import.meta.env.VITE_API_URL || 'http://localhost:3001').replace(/\/$/, '');
        const res = await fetch(base + '/meu-perfil', {
          headers: { Authorization: 'Bearer ' + token }, signal: controller.signal, cache: 'no-store',
        });
        if (controller.signal.aborted) return;
        if (res.status === 401) {
          setAuthUser(null);
          setPerfilAberto(false);
          localStorage.removeItem('authUser');
          return;
        }
        if (!res.ok) return;
        const { contador } = await res.json();
        if (!controller.signal.aborted) setAuthUser(prev => prev?.token === token
          ? { ...prev, id: contador.id_contador, perfil: contador.perfil, name: contador.nome, email: contador.email }
          : prev);
      } catch (err) {
        if (err.name !== 'AbortError') console.warn('Não foi possível atualizar a sessão.');
      }
    };
    atualizar();
    window.addEventListener('focus', atualizar);
    return () => { controller.abort(); window.removeEventListener('focus', atualizar); };
  }, [token, location.pathname, redefinindo]);

  const routeMap = {
    empresas: '/Minhas-Empresas',
    usuarios: '/Usuarios',
    documentos: '/Documentos',
    anexo: '/AnexoDocumentos',
    dashboard: '/Dashboard',
    recebidos: '/DocumentosRecebidos',
  };

  const handleLoginSuccess = (user) => {
    setAuthUser(user);
    window.localStorage.setItem('authUser', JSON.stringify(user));
    navigate('/Dashboard', { replace: true });
  };

  const handleLogout = () => {
    setAuthUser(null);
    window.localStorage.removeItem('authUser');
    navigate('/Login', { replace: true });
  };

  const handleNavigate = (view) => {
    if (view === 'perfil') { setPerfilAberto(true); return; }
    const target = routeMap[view];
    if (target) {
      navigate(target);
    }
  };

  return (
    <ToastProvider>
      <div className={`app-root ${isAuthed && !redefinindo ? 'app-root--authed' : 'app-root--login'}`}>
        {!redefinindo && isAuthed && perfilAberto && <MeuPerfil token={token} fechar={() => setPerfilAberto(false)}
          atualizar={dados => {
            const atual = { ...authUser, ...dados };
            localStorage.setItem('authUser', JSON.stringify(atual));
            setAuthUser(atual);
          }} />}
        <Routes>
          <Route path="/Relatorio" element={
            <RequireAuth authed={isAuthed}>
              <Suspense fallback={<p>Preparando relatório…</p>}>
                <Previa usuario={authUser?.name} />
              </Suspense>
            </RequireAuth>
          } />
          <Route path="/RedefinirSenha" element={<RedefinirSenha aoConcluir={handleLogout} />} />
          <Route path="/sobre" element={<Informacoes pagina="sobre" />} />
          <Route path="/privacidade" element={<Informacoes pagina="privacidade" />} />
          <Route path="/termos" element={<Informacoes pagina="termos" />} />
          <Route
            path="/"
            element={(
              <Navigate
                to={isAuthed ? '/Dashboard' : '/Login'}
                replace
              />
            )}
          />
          <Route
            path="/Login"
            element={(
              isAuthed ? (
                <Navigate to="/Dashboard" replace />
              ) : (
                <Login
                  onLoginSuccess={handleLoginSuccess}
                />
              )
            )}
          />
          <Route
            path="/Dashboard"
            element={(
              <RequireAuth authed={isAuthed}>
                <Dashboard
                  userName={authUser?.name}
                  admin={admin}
                  onLogout={handleLogout}
                  onNavigate={handleNavigate}
                />
              </RequireAuth>
            )}
          />
          <Route
            path="/Minhas-Empresas"
            element={(
              <RequireAuth authed={isAuthed}>
                <MinhasEmpresas
                  userName={authUser?.name}
                  admin={admin}
                  onLogout={handleLogout}
                  onNavigate={handleNavigate}
                />
              </RequireAuth>
            )}
          />
          <Route
            path="/Usuarios"
            element={(
              <RequireAuth authed={isAuthed}>
                {admin ? <Usuarios
                  meuId={authUser?.id}
                  userName={authUser?.name}
                  onLogout={handleLogout}
                  onNavigate={handleNavigate}
                /> : <Navigate to="/Dashboard" replace />}
              </RequireAuth>
            )}
          />
          <Route
            path="/Documentos"
            element={(
              <RequireAuth authed={isAuthed}>
                <Documentos
                  userName={authUser?.name}
                  admin={admin}
                  onLogout={handleLogout}
                  onNavigate={handleNavigate}
                />
              </RequireAuth>
            )}
          />
          <Route
            path="/AnexoDocumentos"
            element={(
              <RequireAuth authed={isAuthed}>
                <AnexoDocumentos
                  userName={authUser?.name}
                  admin={admin}
                  onLogout={handleLogout}
                  onNavigate={handleNavigate}
                />
              </RequireAuth>
            )}
          />
          <Route
            path="/DocumentosRecebidos"
            element={(
              <RequireAuth authed={isAuthed}>
                <DocumentosRecebidos
                  userName={authUser?.name}
                  admin={admin}
                  onLogout={handleLogout}
                  onNavigate={handleNavigate}
                />
              </RequireAuth>
            )}
          />
          <Route
            path="*"
            element={(
              <Navigate
                to={isAuthed ? '/Dashboard' : '/Login'}
                replace
              />
            )}
          />

        </Routes>
      </div>
    </ToastProvider>
  );
}

export default App
