import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router';
import { SignIn, SignUp } from '@clerk/react';
import type { Role } from '../../shared/roles';
import { useRole } from '@/auth/useRole';
import { Logo } from '@/Logo';

const HOME: Record<Role, string> = {
  PASSENGER: '/wallet',
  OWNER: '/owner',
  ADMIN: '/admin',
};

function AuthPage({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-6 py-4">
      <Link to="/" className="flex items-center gap-2.5 text-xl font-semibold tracking-tight">
        <Logo className="size-9" />
        EkTap
      </Link>
      {children}
    </div>
  );
}

/** Email and password, or Google. Clerk's own form, in our colours. */
export function Login() {
  return (
    <AuthPage>
      <SignIn routing="path" path="/login" signUpUrl="/signup" />
    </AuthPage>
  );
}

/** A new account, which starts as a passenger. */
export function SignUpPage() {
  return (
    <AuthPage>
      <SignUp routing="path" path="/signup" signInUrl="/login" />
    </AuthPage>
  );
}

/** Where sign-in and sign-up land: sends each role to its own page. */
export function Welcome() {
  const role = useRole();
  const navigate = useNavigate();
  useEffect(() => {
    if (role !== undefined) navigate(role === null ? '/login' : HOME[role], { replace: true });
  }, [role, navigate]);
  return <p className="text-muted-foreground">Opening your account…</p>;
}
