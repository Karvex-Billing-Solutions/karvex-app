import { useState } from 'react';
import { Mail, Lock, ArrowRight } from 'lucide-react';
import { useStore } from '@/store/StoreContext';
import { useToast } from '@/components/Toast';

interface LoginProps {
  onLogin: () => void;
}

export default function Login({ onLogin }: LoginProps) {
  const { user } = useStore();
  const { notify } = useToast();
  const [email, setEmail] = useState(user.email);
  const [password, setPassword] = useState('demo1234');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { notify('Enter a valid email', 'error'); return; }
    if (password.length < 4) { notify('Password must be at least 4 characters', 'error'); return; }
    notify('Welcome back, ' + user.name.split(' ')[0]);
    onLogin();
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-md">
        <div className="flex items-center gap-3 justify-center mb-8">
          <img src="/logo-dark.png" alt="KARVEX" className="h-14 w-14 object-contain" />
          <div>
            <p className="text-slate-900 font-semibold text-lg leading-tight">KARVEX</p>
          </div>
        </div>

        <form onSubmit={submit} className="card p-6 sm:p-8 space-y-5">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">Sign in to your account</h2>
            <p className="text-sm text-slate-500 mt-1">Enter your credentials to continue</p>
          </div>
          <label className="block">
            <span className="field-label">Email</span>
            <div className="relative">
              <Mail className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input pl-9" />
            </div>
          </label>
          <label className="block">
            <span className="field-label">Password</span>
            <div className="relative">
              <Lock className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="input pl-9" />
            </div>
          </label>
          <button type="submit" className="btn btn-primary w-full !h-10">
            Sign in <ArrowRight className="h-4 w-4" />
          </button>
          <p className="text-center text-xs text-slate-600">Demo login — any valid email works. Password: demo1234</p>
        </form>
      </div>
    </div>
  );
}
