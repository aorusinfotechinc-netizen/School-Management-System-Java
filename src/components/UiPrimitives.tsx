import React from 'react';
import { X, AlertCircle, CheckCircle2 } from 'lucide-react';

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
      <div>
        <h1 className="text-[22px] font-bold tracking-tight text-[#0F172A]">{title}</h1>
        {subtitle ? <p className="text-[13px] text-[#475569] mt-0.5">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div> : null}
    </div>
  );
}

export function Panel({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`sd-bento-card overflow-hidden ${className}`}>{children}</div>;
}

export function Banner({
  type,
  message,
  onClose,
}: {
  type: 'error' | 'success' | 'info';
  message: string;
  onClose?: () => void;
}) {
  const styles =
    type === 'error'
      ? 'bg-[#FEF2F2]/95 border-[#FCA5A5] text-[#991B1B]'
      : type === 'success'
        ? 'bg-[#F0FDF4]/95 border-[#86EFAC] text-[#166534]'
        : 'bg-[#EFF6FF]/95 border-[#93C5FD] text-[#1E3A8A]';

  return (
    <div
      className={`flex items-start justify-between gap-3 px-3.5 py-2.5 border rounded-[12px] text-[13px] mb-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_2px_6px_-2px_rgba(15,23,42,0.08)] ${styles}`}
      role={type === 'error' ? 'alert' : 'status'}
    >
      <div className="flex items-start gap-2">
        {type === 'error' ? (
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
        ) : (
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
        )}
        <span>{message}</span>
      </div>
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          className="opacity-70 hover:opacity-100 p-0.5 rounded-[6px]"
          aria-label="Dismiss message"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export function Modal({
  title,
  onClose,
  children,
  widthClass = 'max-w-xl',
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  widthClass?: string;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1D35]/45 backdrop-blur-[6px] p-4 no-print">
      <div
        className={`sd-bento-card w-full ${widthClass} max-h-[90vh] flex flex-col bg-white/95 border-white/90`}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200/80 bg-gradient-to-b from-white/90 to-slate-50/80">
          <h2 className="text-[15px] font-bold text-[#0F172A]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-[#475569] hover:text-[#0F172A] p-1.5 rounded-[8px] hover:bg-slate-200/60 transition-colors"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function Field({
  label,
  required,
  children,
  hint,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="block text-[12px] font-semibold text-[#334155] mb-1">
        {label}
        {required ? <span className="text-[#DC2626] ml-0.5">*</span> : null}
      </span>
      {children}
      {hint ? <span className="block text-[11px] text-[#475569] mt-1">{hint}</span> : null}
    </label>
  );
}

export function TabBar<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: Array<{ id: T; label: string }>;
  active: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="inline-flex max-w-full items-center gap-1 p-1 sd-well mb-4 overflow-x-auto">
      {tabs.map((tab) => {
        const isActive = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={`px-3.5 py-1.5 text-[13px] font-medium rounded-[9px] whitespace-nowrap shrink-0 transition-all ${
              isActive
                ? 'bg-gradient-to-b from-white to-[#EDF2F8] text-[#0F172A] font-semibold border border-white shadow-[0_2px_6px_-2px_rgba(15,23,42,0.18),inset_0_1px_0_#FFFFFF]'
                : 'text-[#475569] hover:text-[#0F172A] border border-transparent'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export function StatusText({ status }: { status: string }) {
  const s = status.toUpperCase();
  let color = 'text-[#475569]';
  if (['ACTIVE', 'PAID', 'PRESENT', 'APPROVED', 'PUBLISHED', 'RETURNED', 'ISSUED', 'SENT'].includes(s)) {
    color = 'text-[#15803D]';
  } else if (['UNPAID', 'ABSENT', 'REJECTED', 'CANCELLED', 'OVERDUE', 'TC_ISSUED', 'E'].includes(s)) {
    color = 'text-[#B91C1C]';
  } else if (['PARTIAL', 'PENDING', 'DRAFT', 'LATE', 'LEAVE', 'HALF_DAY', 'VERIFIED', 'LOGGED_TEST'].includes(s)) {
    color = 'text-[#B45309]';
  }
  return <span className={`font-semibold text-[12px] ${color}`}>{status.replaceAll('_', ' ')}</span>;
}

export function TableSkeleton({ rows = 5, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="p-4 space-y-2.5">
      {Array.from({ length: rows }).map((_, rIdx) => (
        <div key={rIdx} className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {Array.from({ length: cols }).map((__, cIdx) => (
            <div key={cIdx} className="h-4 bg-slate-300/60 rounded-[6px] animate-pulse" />
          ))}
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-10 px-4 text-center">
      <p className="text-[14px] font-semibold text-[#1E293B]">{title}</p>
      <p className="text-[13px] text-[#475569] mt-1 max-w-md mx-auto">{description}</p>
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}
