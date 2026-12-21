import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { extractApiError } from '../../api/client.js';
import Modal from '../common/Modal.jsx';
import { useToast } from '../common/Toast.jsx';

export function AuthForm({ mode = 'login', onModeChange, onSuccess }) {
  const { login, register } = useAuth();
  const { toast } = useToast();

  const isSignup = mode === 'signup';
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
  }, [mode]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    if (isSignup) {
      const cleanUser = username.trim();
      const cleanEmail = email.trim();
      if (!/^[a-zA-Z0-9_]{3,24}$/.test(cleanUser)) {
        setError('Username must be 3–24 characters (letters, numbers, or _).');
        return;
      }
      if (!cleanEmail || !cleanEmail.includes('@')) {
        setError('Please enter a valid email address.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters.');
        return;
      }
    } else {
      if (!identifier.trim() || !password) {
        setError('Please enter your email or username and password.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (isSignup) {
        const res = await register({
          username: username.trim(),
          email: email.trim(),
          password,
        });
        toast.success(`Welcome to Reddit, u/${res?.user?.username || username.trim()}!`);
      } else {
        const res = await login({
          identifier: identifier.trim(),
          password,
        });
        toast.success(`Welcome back, u/${res?.user?.username || 'redditor'}!`);
      }
      onSuccess?.();
    } catch (err) {
      setError(extractApiError(err, isSignup ? 'Could not create account.' : 'Invalid credentials.'));
    } finally {
      setSubmitting(false);
    }
  };

  const inputBaseClass =
    'shreddit-input h-[56px] w-full rounded-[20px] px-4 text-[15px] text-text-strong placeholder:text-text-weak';

  return (
    <div className="mx-auto w-full max-w-[368px] py-4">
      <div className="mb-6">
        <h2 className="text-[24px] font-bold tracking-tight text-text-strong">
          {isSignup ? 'Sign Up' : 'Log In'}
        </h2>
        <p className="mt-2 text-[14px] leading-snug text-text-weak">
          {isSignup
            ? 'Join communities, share posts, vote, and jump into live discussions.'
            : 'Welcome back. Pick up right where you left off in your communities.'}
        </p>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            backgroundColor: 'var(--danger-bg)',
            color: 'var(--danger)',
            borderColor: 'var(--brand-orange)',
          }}
          className="mb-4 rounded-2xl border px-4 py-3 text-[13px] font-medium"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-3.5" noValidate>
        {isSignup ? (
          <>
            <div>
              <label htmlFor="auth-email" className="sr-only">
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email *"
                required
                className={inputBaseClass}
              />
            </div>

            <div>
              <label htmlFor="auth-username" className="sr-only">
                Username
              </label>
              <input
                id="auth-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Username *"
                required
                className={inputBaseClass}
              />
            </div>
          </>
        ) : (
          <div>
            <label htmlFor="auth-identifier" className="sr-only">
              Email or username
            </label>
            <input
              id="auth-identifier"
              type="text"
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="Email or username *"
              required
              className={inputBaseClass}
            />
          </div>
        )}

        <div className="relative">
          <label htmlFor="auth-password" className="sr-only">
            Password
          </label>
          <input
            id="auth-password"
            type={showPassword ? 'text' : 'password'}
            autoComplete={isSignup ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password *"
            required
            className={`${inputBaseClass} pr-12`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="absolute right-3 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-full text-text-weak hover:bg-bg-hover hover:text-text-strong transition-colors"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>

        <p className="mt-1 text-[13px] text-text-weak">
          {isSignup ? 'Already a redditor? ' : 'New to Reddit? '}
          <button
            type="button"
            onClick={() => onModeChange?.(isSignup ? 'login' : 'signup')}
            style={{ color: 'var(--link-blue)' }}
            className="font-semibold hover:underline"
          >
            {isSignup ? 'Log In' : 'Sign Up'}
          </button>
        </p>

        <button
          type="submit"
          disabled={submitting}
          style={{
            backgroundColor: 'var(--brand-cta)',
            color: '#FFFFFF',
          }}
          className="mt-3 flex h-[48px] w-full items-center justify-center rounded-full text-[15px] font-bold hover:brightness-90 disabled:opacity-60 disabled:cursor-not-allowed transition"
        >
          {submitting
            ? isSignup
              ? 'Creating account…'
              : 'Logging in…'
            : isSignup
              ? 'Sign Up'
              : 'Log In'}
        </button>
      </form>
    </div>
  );
}

export default function AuthModal() {
  const { authModalMode, openAuthModal, closeAuthModal } = useAuth();

  return (
    <Modal
      open={Boolean(authModalMode)}
      onClose={closeAuthModal}
      maxWidth="528px"
      ariaLabel={authModalMode === 'signup' ? 'Sign Up' : 'Log In'}
      contentClassName="px-6 pb-8 pt-1"
    >
      <AuthForm
        mode={authModalMode || 'login'}
        onModeChange={(nextMode) => openAuthModal(nextMode)}
        onSuccess={closeAuthModal}
      />
    </Modal>
  );
}
