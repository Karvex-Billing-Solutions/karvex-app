import { useState } from 'react';
import { IndianRupee, Mail, Lock, ArrowRight } from 'lucide-react';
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
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-900 via-[#0b1437] to-slate-900 p-4">
      <div className="w-full max-w-md">
        <div className="flex items-center gap-3 justify-center mb-8">
          <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-500 flex items-center justify-center text-white shadow-lg">
            <IndianRupee className="h-6 w-6" />
          </div>
          <div>
            <p className="text-white font-semibold text-lg leading-tight">KARVEX</p>
            <p className="text-xs text-slate-400">Accounts Suite</p>
          </div>
        </div>

        <form onSubmit={submit} className="bg-white rounded-2xl shadow-2xl p-6 sm:p-8 space-y-5">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">Sign in to your account</h2>
            <p className="text-sm text-slate-500 mt-1">Enter your credentials to continue</p>
          </div>
          <label className="block">
            <span className="block text-xs font-medium text-slate-600 mb-1">Email</span>
            <div className="relative">
              <Mail className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 focus:outline-none" />
            </div>
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-slate-600 mb-1">Password</span>
            <div className="relative">
              <Lock className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 focus:outline-none" />
            </div>
          </label>
          <button type="submit" className="w-full flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium py-2.5 rounded-lg transition">
            Sign in <ArrowRight className="h-4 w-4" />
          </button>
          <p className="text-center text-xs text-slate-400">Demo login — any valid email works. Password: demo1234</p>
        </form>
      </div>
    </div>
  );
}
