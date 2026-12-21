import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import AppShell from './components/layout/AppShell.jsx';
import AuthModal, { AuthForm } from './components/auth/AuthModal.jsx';
import CreateCommunityModal from './components/community/CreateCommunityModal.jsx';
import ChatDrawer from './components/chat/ChatDrawer.jsx';
import FeedPage from './pages/FeedPage.jsx';
import ExploreCommunitiesPage from './pages/ExploreCommunitiesPage.jsx';
import CommunityPage from './pages/CommunityPage.jsx';
import ModToolsPage from './pages/ModToolsPage.jsx';
import PostDetailPage from './pages/PostDetailPage.jsx';
import SubmitPostPage from './pages/SubmitPostPage.jsx';
import UserProfilePage from './pages/UserProfilePage.jsx';
import SearchResultsPage from './pages/SearchResultsPage.jsx';
import ChatPage from './pages/ChatPage.jsx';
import { useAuth } from './context/AuthContext.jsx';
import { NotificationProvider } from './context/NotificationContext.jsx';

// Viewer-specific votes and permissions must load after session restoration.
// Reset page state when navigating between communities or switching accounts.
function CommunityRoute({ page: Page }) {
  const { user, loading } = useAuth();
  const { name, postId } = useParams();
  if (loading) return <AppShell><div role="status">Loading community…</div></AppShell>;
  return <Page key={`${name}:${postId || ''}:${user?._id || user?.id || 'guest'}`} />;
}

function AuthPage({ initialMode }) {
  const navigate = useNavigate();
  const { user } = useAuth();

  if (user) {
    return <Navigate to="/" replace />;
  }

  return (
    <AppShell>
      <div className="flex justify-center py-8">
        <div
          className="w-full max-w-[528px] rounded-2xl px-6 py-4"
          style={{
            backgroundColor: 'var(--bg-modal)',
            border: '1px solid var(--border-default)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          <AuthForm
            mode={initialMode}
            onModeChange={(nextMode) =>
              navigate(nextMode === 'signup' ? '/register' : '/login', { replace: true })
            }
            onSuccess={() => navigate('/', { replace: true })}
          />
        </div>
      </div>
    </AppShell>
  );
}

/**
 * NotificationProvider wraps the routed app inside ChatProvider (from main.jsx)
 * so notifications share the single Socket.IO connection.
 */
export default function App() {
  return (
    <NotificationProvider>
      <Routes>
        <Route path="/" element={<FeedPage feedType="home" />} />
        <Route path="/popular" element={<FeedPage feedType="popular" />} />
        <Route path="/explore" element={<ExploreCommunitiesPage />} />
        <Route path="/communities" element={<Navigate to="/explore" replace />} />
        <Route path="/r/:name" element={<CommunityRoute page={CommunityPage} />} />
        <Route path="/r/:name/mod" element={<CommunityRoute page={ModToolsPage} />} />
        <Route path="/r/:name/posts/:postId" element={<CommunityRoute page={PostDetailPage} />} />
        <Route path="/submit" element={<SubmitPostPage />} />
        <Route path="/r/:name/submit" element={<SubmitPostPage />} />
        <Route path="/u/:username" element={<UserProfilePage />} />
        <Route path="/search" element={<SearchResultsPage />} />
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/login" element={<AuthPage initialMode="login" />} />
        <Route path="/register" element={<AuthPage initialMode="signup" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      <AuthModal />
      <CreateCommunityModal />
      <ChatDrawer />
    </NotificationProvider>
  );
}
