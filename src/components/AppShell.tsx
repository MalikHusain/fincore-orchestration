'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  CreditCard,
  RotateCcw,
  BookOpen,
  Webhook,
  Scale,
  FlaskConical,
  FileCode2,
  Settings,
  LogOut,
  Menu,
  X,
  Layers,
  Plus,
} from 'lucide-react';
import type { SessionUser } from '@/lib/auth';

interface NavGroup {
  label: string;
  items: Array<{
    href: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Operations',
    items: [
      { href: '/', label: 'Overview', icon: Activity },
      { href: '/payments', label: 'Payments', icon: CreditCard },
      { href: '/refunds', label: 'Refunds', icon: RotateCcw },
    ],
  },
  {
    label: 'Financial Core',
    items: [
      { href: '/ledger', label: 'Financial Ledger', icon: BookOpen },
      { href: '/reconciliation', label: 'Reconciliation', icon: Scale },
    ],
  },
  {
    label: 'Reliability & Testing',
    items: [
      { href: '/webhooks', label: 'Webhook Center', icon: Webhook },
      { href: '/simulator', label: 'Failure Simulator', icon: FlaskConical },
    ],
  },
  {
    label: 'System',
    items: [
      { href: '/docs', label: 'API Docs', icon: FileCode2 },
      { href: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

export function AppShell({
  user,
  children,
}: {
  user: SessionUser;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  async function handleSignOut() {
    await fetch('/api/v1/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  const canWritePayments = user.role === 'ADMIN' || user.role === 'OPERATOR';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0a0d12] border-r border-[#242e3d]">
      <div className="h-[52px] px-4 flex items-center justify-between border-b border-[#242e3d] shrink-0">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded bg-blue-600/15 border border-blue-500/40 flex items-center justify-center">
            <Layers className="w-4 h-4 text-blue-400" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-slate-100 leading-none">
              FINCORE
            </div>
            <div className="text-[10px] font-mono text-slate-500 mt-0.5">ORCHESTRATION v1</div>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1 text-slate-400 hover:text-slate-200"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6" aria-label="Primary Navigation">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="px-2.5 mb-1.5 text-[10px] font-mono uppercase tracking-wider text-slate-500">
              {group.label}
            </div>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === '/'
                    ? pathname === '/'
                    : pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center gap-2.5 px-2.5 py-2 text-[13px] rounded transition-colors ${
                        active
                          ? 'bg-[#1b2330] text-white font-medium border border-[#334155]'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-[#151b24] border border-transparent'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-blue-400' : 'text-slate-500'
                        }`}
                      />
                      <span>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-[#242e3d] bg-[#0a0d12]">
        <div className="px-2.5 py-2 rounded bg-[#151b24] border border-[#242e3d]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-200 truncate">{user.name}</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/25">
              {user.role}
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">{user.email}</div>
          <button
            type="button"
            onClick={handleSignOut}
            className="mt-2.5 w-full flex items-center justify-center gap-1.5 py-1.5 text-xs text-slate-300 hover:text-white bg-[#0f141b] hover:bg-[#1b2330] border border-[#242e3d] rounded transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#0f141b]">
      {/* Desktop rail */}
      <aside className="hidden lg:block w-[240px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/65"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative w-[260px] max-w-[85vw] h-full z-10">{sidebarContent}</div>
        </div>
      )}

      {/* Main content area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-[52px] sticky top-0 z-30 bg-[#0a0d12]/95 border-b border-[#242e3d] px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 text-slate-300 hover:text-white bg-[#151b24] border border-[#242e3d] rounded"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-xs font-mono text-slate-400 truncate">
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
              <span className="text-slate-200">SIMULATION SANDBOX</span>
              <span className="hidden sm:inline text-slate-600">·</span>
              <span className="hidden sm:inline">INR / PAISE INTEGER LEDGER</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <Link
              href="/simulator"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-[#151b24] hover:bg-[#1b2330] border border-[#242e3d] rounded transition-colors"
            >
              <FlaskConical className="w-3.5 h-3.5 text-amber-400" />
              Failure Lab
            </Link>
            {canWritePayments && (
              <Link
                href="/payments?new=1"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                New Payment
              </Link>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1520px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
