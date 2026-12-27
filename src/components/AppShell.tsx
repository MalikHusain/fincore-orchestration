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
  Plus,
} from 'lucide-react';
import type { SessionUser } from '@/lib/auth';
import { ThemeToggle } from './ThemeProvider';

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
      { href: '/ledger', label: 'Ledger', icon: BookOpen },
      { href: '/reconciliation', label: 'Reconciliation', icon: Scale },
    ],
  },
  {
    label: 'Reliability',
    items: [
      { href: '/webhooks', label: 'Webhooks', icon: Webhook },
      { href: '/simulator', label: 'Failure Lab', icon: FlaskConical },
    ],
  },
  {
    label: 'System',
    items: [
      { href: '/docs', label: 'API Spec', icon: FileCode2 },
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
    <div className="flex flex-col h-full bg-shell border-r border-hairline">
      <div className="h-[52px] px-4 flex items-center justify-between border-b border-hairline shrink-0">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-sm bg-accent text-accent-fg flex items-center justify-center font-mono text-xs font-semibold tracking-tighter">
            FC
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-ink leading-none">
              FINCORE
            </div>
            <div className="text-[10px] font-mono text-muted mt-0.5">CLEARING CONSOLE</div>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1 text-secondary hover:text-ink"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Primary Navigation">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="px-2.5 mb-1.5 text-[10px] font-mono uppercase tracking-widest text-muted">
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
                      className={`flex items-center gap-2.5 px-2.5 py-1.5 text-[13px] rounded-sm transition-colors border-l-2 ${
                        active
                          ? 'bg-surface text-ink font-medium border-accent shadow-[0_1px_0_0_var(--border-hairline)]'
                          : 'text-secondary hover:text-ink hover:bg-subtle/70 border-transparent'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-accent-text' : 'text-muted'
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

      <div className="p-3 border-t border-hairline bg-shell">
        <div className="px-3 py-2.5 rounded-sm bg-surface border border-hairline">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink truncate">{user.name}</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-sm bg-accent-soft text-accent-text border border-hairline">
              {user.role}
            </span>
          </div>
          <div className="text-[11px] font-mono text-muted truncate mt-0.5">{user.email}</div>
          <button
            type="button"
            onClick={handleSignOut}
            className="mt-2.5 w-full flex items-center justify-center gap-1.5 py-1.5 text-xs text-secondary hover:text-ink bg-canvas hover:bg-subtle border border-hairline rounded-sm transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-canvas text-ink">
      <aside className="hidden lg:block w-[228px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/45" onClick={() => setMobileOpen(false)} />
          <div className="relative w-[250px] max-w-[85vw] h-full z-10">{sidebarContent}</div>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-[52px] sticky top-0 z-30 bg-surface/95 border-b border-hairline px-4 lg:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 text-secondary hover:text-ink bg-canvas border border-hairline rounded-sm"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-[11px] font-mono text-muted truncate">
              <span
                className="inline-block w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: 'var(--tone-ok-fg)' }}
              />
              <span className="text-ink font-medium">SANDBOX</span>
              <span className="hidden sm:inline text-strong">/</span>
              <span className="hidden sm:inline">INR · INTEGER PAISE</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle />
            <Link
              href="/simulator"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-secondary hover:text-ink bg-canvas hover:bg-subtle border border-hairline rounded-sm transition-colors"
            >
              <FlaskConical className="w-3.5 h-3.5 text-accent-text" />
              Failure Lab
            </Link>
            {canWritePayments && (
              <Link
                href="/payments?new=1"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-accent hover:bg-accent-hover text-accent-fg rounded-sm transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                New Payment
              </Link>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1480px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
