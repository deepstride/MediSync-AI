import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  XCircle,
} from 'lucide-react';
import React from 'react';

type Tone = 'critical' | 'warning' | 'info' | 'healthy' | 'neutral';

interface StatusLabelProps {
  label: string;
  tone: Tone;
}

const TONE_MAP: Record<Tone, { text: string; icon: React.ComponentType<{ className?: string }> }> = {
  critical: { text: 'text-red-700', icon: AlertOctagon },
  warning: { text: 'text-amber-700', icon: AlertTriangle },
  info: { text: 'text-sky-700', icon: Clock },
  healthy: { text: 'text-emerald-700', icon: CheckCircle2 },
  neutral: { text: 'text-slate-600', icon: Info },
};

export function StatusLabel({ label, tone }: StatusLabelProps) {
  const cfg = TONE_MAP[tone];
  const Icon = cfg.icon;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${cfg.text}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function severityToTone(severity: string): Tone {
  const s = severity.toLowerCase();
  if (s.includes('critical') || s.includes('out of stock') || s.includes('expired') || s.includes('urgent') || s.includes('error') || s.includes('rejected')) {
    return 'critical';
  }
  if (s.includes('high') || s.includes('projected expiry') || s.includes('pending') || s.includes('requires') || s.includes('partial')) {
    return 'warning';
  }
  if (s.includes('medium') || s.includes('transit') || s.includes('expiring soon')) {
    return 'info';
  }
  if (s.includes('low') || s.includes('healthy') || s.includes('nominal') || s.includes('approved') || s.includes('completed') || s.includes('delivered') || s.includes('connected') || s.includes('active')) {
    return 'healthy';
  }
  return 'neutral';
}

export function ErrorBanner({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
    >
      <div className="flex items-start gap-2.5">
        <XCircle className="w-4 h-4 text-red-700 mt-0.5 shrink-0" aria-hidden="true" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs font-semibold text-red-700 hover:text-red-900 whitespace-nowrap shrink-0"
        >
          Dismiss
        </button>
      )}
    </div>
  );
}
