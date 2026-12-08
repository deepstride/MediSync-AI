import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Boxes,
  BrainCircuit,
  CalendarClock,
  LayoutDashboard,
  Menu,
  RefreshCw,
  Search,
  Settings,
  ShoppingCart,
  TrendingDown,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import type {
  BatchExpiryAnalysis,
  Facility,
  PlatformSettings,
  StockoutPrediction,
} from '../../types/supply';

export type NavSectionId =
  | 'dashboard'
  | 'inventory'
  | 'predictions'
  | 'expiry'
  | 'redistribution'
  | 'procurement'
  | 'ai-insights'
  | 'reports'
  | 'settings';

export const NAV_ITEMS: Array<{
  id: NavSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
  { id: 'inventory', label: 'Medicine Inventory', icon: Boxes },
  { id: 'predictions', label: 'Stockout Intelligence', icon: TrendingDown },
  { id: 'expiry', label: 'Expiry Intelligence', icon: CalendarClock },
  { id: 'redistribution', label: 'Redistribution', icon: ArrowLeftRight },
  { id: 'procurement', label: 'Procurement', icon: ShoppingCart },
  { id: 'ai-insights', label: 'AI Assistant', icon: BrainCircuit },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

interface AppShellProps {
  activeSection: NavSectionId;
  onSelectSection: (id: NavSectionId) => void;
  facilities: Facility[];
  selectedFacilityId: string;
  onSelectFacilityId: (id: string) => void;
  globalSearch: string;
  onGlobalSearchChange: (q: string) => void;
  lastSyncedAt: string;
  isSyncing: boolean;
  onRefreshState: () => void;
  criticalPredictions: StockoutPrediction[];
  expiryAlerts: BatchExpiryAnalysis[];
  settings: PlatformSettings;
  children: React.ReactNode;
}

export function AppShell({
  activeSection,
  onSelectSection,
  facilities,
  selectedFacilityId,
  onSelectFacilityId,
  globalSearch,
  onGlobalSearchChange,
  lastSyncedAt,
  isSyncing,
  onRefreshState,
  criticalPredictions,
  expiryAlerts,
  settings,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const activeNav = NAV_ITEMS.find((n) => n.id === activeSection) ?? NAV_ITEMS[0];
  const alertCount = criticalPredictions.length + expiryAlerts.length;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-[#0B172A] text-slate-200 flex flex-col border-r border-slate-800 transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-5 h-16 border-b border-slate-800/80 shrink-0">
          <button
            type="button"
            onClick={() => {
              onSelectSection('dashboard');
              setMobileMenuOpen(false);
            }}
            className="flex items-center gap-2.5 text-left"
          >
            <span className="flex items-center justify-center w-8 h-8 rounded-md bg-teal-600 text-white shrink-0">
              <Activity className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="leading-tight">
              <span className="font-display text-base font-bold tracking-tight text-white block whitespace-nowrap">
                MediSync AI
              </span>
              <span className="text-[11px] text-slate-400 block whitespace-nowrap">
                Smarter Supply. Better Care.
              </span>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 text-slate-400 hover:text-white"
            aria-label="Close navigation menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectSection(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors text-left ${
                  active
                    ? 'bg-teal-600/20 text-teal-300 border border-teal-500/30'
                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-white border border-transparent'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${active ? 'text-teal-400' : 'text-slate-400'}`}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="px-4 py-3.5 border-t border-slate-800/80 text-xs text-slate-400 shrink-0">
          <div className="truncate font-medium text-slate-200">{settings.activeUserName}</div>
          <div className="truncate text-[11px] text-slate-400 mt-0.5">{settings.activeUserRole}</div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50"
              aria-label="Open navigation menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">
                MediSync AI
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
              <h1 className="font-display font-semibold text-slate-900 truncate whitespace-nowrap">
                {activeNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Search input */}
            <div className="relative hidden md:block w-56">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={globalSearch}
                onChange={(e) => onGlobalSearchChange(e.target.value)}
                placeholder="Search medicine or batch..."
                aria-label="Global inventory search"
                className="w-full h-9 pl-8 pr-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
              />
            </div>

            {/* Facility Scope Selector */}
            <select
              value={selectedFacilityId}
              onChange={(e) => onSelectFacilityId(e.target.value)}
              aria-label="Filter by healthcare facility"
              className="h-9 px-3 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600 max-w-[190px]"
            >
              <option value="all">All Facilities ({facilities.length})</option>
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>

            {/* Recalculate / Sync Button */}
            <button
              type="button"
              onClick={onRefreshState}
              disabled={isSyncing}
              title={`Last synchronized: ${new Date(lastSyncedAt).toLocaleTimeString()}`}
              className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-teal-700 ${isSyncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span className="hidden xl:inline">Refresh</span>
            </button>

            {/* Notifications Drawer Toggle */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotificationsOpen((prev) => !prev)}
                aria-label="Toggle supply-chain alerts"
                className="relative h-9 w-9 inline-flex items-center justify-center border border-slate-200 rounded-lg bg-white text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <Bell className="w-4 h-4" />
                {alertCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-sm bg-red-600 text-white font-mono text-[10px] font-semibold flex items-center justify-center tabular-nums">
                    {alertCount}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-lg z-50 overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
                    <span className="font-display text-xs font-semibold text-slate-900">
                      Active Supply Alerts ({alertCount})
                    </span>
                    <button
                      type="button"
                      onClick={() => setNotificationsOpen(false)}
                      className="text-xs text-slate-500 hover:text-slate-900"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {alertCount === 0 && (
                      <div className="p-4 text-xs text-slate-500">
                        No critical stockout or expiry alerts at this time.
                      </div>
                    )}
                    {criticalPredictions.map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => {
                          onSelectSection('predictions');
                          setNotificationsOpen(false);
                        }}
                        className="w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-red-700">
                          <span>{p.shortageSeverity} Stockout Risk</span>
                          <span className="font-mono tabular-nums">
                            {p.daysOfStockRemaining ?? 0}d left
                          </span>
                        </div>
                        <div className="text-xs text-slate-800 mt-0.5">
                          {p.medicineName} · {p.facilityName}
                        </div>
                      </button>
                    ))}
                    {expiryAlerts.map((e) => (
                      <button
                        key={e.batchId}
                        type="button"
                        onClick={() => {
                          onSelectSection('expiry');
                          setNotificationsOpen(false);
                        }}
                        className="w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-700">
                          <span>{e.expiryStatus}</span>
                          <span className="font-mono tabular-nums">
                            {e.estimatedUnusedQty.toLocaleString()} {e.unit}
                          </span>
                        </div>
                        <div className="text-xs text-slate-800 mt-0.5">
                          Batch {e.batchNumber} · {e.medicineName}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* User Profile Button */}
            <button
              type="button"
              onClick={() => onSelectSection('settings')}
              className="flex items-center gap-2 pl-2 border-l border-slate-200 hover:opacity-80 transition-opacity shrink-0"
              title={`${settings.activeUserName} — ${settings.activeUserRole}`}
            >
              <div className="w-8 h-8 rounded-lg overflow-hidden bg-slate-200 shrink-0 border border-slate-200">
                <img
                  src="/src/assets/images/avatar_supply_director_1796655009928.jpg"
                  alt={settings.activeUserName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <span className="hidden xl:block text-xs font-medium text-slate-800 whitespace-nowrap">
                {settings.activeUserName}
              </span>
            </button>
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
