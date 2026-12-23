import React, { Component, useState } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Download, WifiOff, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
  {
    variants: {
      variant: {
        primary: 'bg-emerald-900 text-white hover:bg-emerald-800 dark:bg-emerald-700 dark:hover:bg-emerald-600',
        gold: 'bg-amber-500 text-slate-950 hover:bg-amber-400 font-semibold',
        outline: 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800',
        ghost: 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800',
        danger: 'bg-red-700 text-white hover:bg-red-600',
      },
      size: {
        sm: 'h-9 px-3 text-xs',
        md: 'h-10 px-4 py-2',
        lg: 'h-11 px-6 text-sm',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button: React.FC<ButtonProps> = ({ className, variant, size, ...props }) => (
  <button className={cn(buttonVariants({ variant, size, className }))} {...props} />
);

export const Card: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ className, ...props }) => (
  <div
    className={cn(
      'rounded-2xl border border-slate-200/90 bg-white text-slate-900 dark:border-white/10 dark:bg-[#190f18] dark:text-slate-100',
      className
    )}
    {...props}
  />
);

export const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({ className, ...props }) => (
  <input
    className={cn(
      'flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/70 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/12 dark:bg-[#120911] dark:text-slate-100 dark:placeholder:text-slate-500',
      className
    )}
    {...props}
  />
);

export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({ className, ...props }) => (
  <select
    className={cn(
      'flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/70 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/12 dark:bg-[#120911] dark:text-slate-100',
      className
    )}
    {...props}
  />
);

export const Textarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({ className, ...props }) => (
  <textarea
    className={cn(
      'flex min-h-[84px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/70 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/12 dark:bg-[#120911] dark:text-slate-100 dark:placeholder:text-slate-500',
      className
    )}
    {...props}
  />
);

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  compact?: boolean;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, maxWidth = 'max-w-2xl', compact = false, children }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-2.5 sm:p-4 overflow-y-auto">
      <div
        className={cn(
          'w-full rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-white/12 dark:bg-[#190f18] max-h-[92vh] flex flex-col min-w-0',
          maxWidth
        )}
      >
        <div
          className={cn(
            'flex items-start justify-between gap-3 sm:gap-4 border-b border-slate-200 dark:border-white/10 shrink-0',
            compact ? 'px-4 sm:px-5 py-3' : 'px-4 sm:px-6 py-3.5 sm:py-4'
          )}
        >
          <div className="min-w-0">
            <h3 className={cn('font-semibold text-slate-900 dark:text-slate-100 break-words', compact ? 'text-base' : 'text-base sm:text-lg')}>{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 break-words">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className={cn('overflow-y-auto min-w-0', compact ? 'px-4 sm:px-5 py-3.5' : 'px-4 sm:px-6 py-4 sm:py-5')}>{children}</div>
      </div>
    </div>
  );
};

export const PWAInstallButton: React.FC<{ compact?: boolean; className?: string; label?: string }> = ({
  compact,
  className,
  label = 'Install App',
}) => {
  const { isInstallable, isInstalled, isIOS, isChromiumLike, isInAppBrowser, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <Button variant="outline" size="sm" onClick={install} title={label} className={className}>
        <Download className="h-3.5 w-3.5" />
        {!compact && label}
      </Button>
    );
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setShowGuide(true)}
        title={label}
        className={className}
      >
        <Download className="h-3.5 w-3.5" />
        {!compact && (isIOS ? 'Install iOS' : label)}
      </Button>
      <Modal
        open={showGuide}
        onClose={() => setShowGuide(false)}
        title={isIOS ? 'Install EDUGAP on iPhone / iPad' : 'Install EDUGAP on Your Device'}
        maxWidth="max-w-sm"
      >
        {isInAppBrowser ? (
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Open this page in <strong>{isIOS ? 'Safari' : 'Google Chrome or Microsoft Edge'}</strong> from the corner menu to install the EDUGAP app on your device.
          </p>
        ) : isIOS ? (
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            1. Tap the <strong>Share</strong> icon in Safari.<br />
            2. Scroll down and select <strong>Add to Home Screen</strong>.<br />
            3. Tap <strong>Add</strong> to save the app icon.
          </p>
        ) : isChromiumLike ? (
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            1. Click the <strong>Install</strong> icon in your browser&apos;s address bar, or open the browser menu (<strong>⋮</strong>).<br />
            2. Select <strong>Install EDUGAP</strong> or <strong>Add to Home screen</strong>.
          </p>
        ) : (
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            To install EDUGAP as an app on this device, open it in <strong>Google Chrome</strong>, <strong>Microsoft Edge</strong>, or <strong>Safari</strong> on iPhone/iPad.
          </p>
        )}
        <div className="mt-4 flex justify-end">
          <Button onClick={() => setShowGuide(false)}>Done</Button>
        </div>
      </Modal>
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;
  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-2 text-xs font-medium text-white shadow-lg">
      <WifiOff className="h-3.5 w-3.5" />
      <span>Offline Mode — Cached school data active</span>
    </div>
  );
};

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class AppErrorBoundary extends Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(err: Error): ErrorBoundaryState {
    return { hasError: true, message: err.message || 'Unexpected application error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
          <Card className="max-w-lg w-full p-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Application Recovery Notice</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              An operation encountered a permission or data constraint. Your records remain safely stored.
            </p>
            <pre className="rounded-lg bg-slate-100 dark:bg-slate-800 p-3 text-xs overflow-auto max-h-40 text-slate-700 dark:text-slate-200">
              {this.state.message}
            </pre>
            <div className="flex justify-end">
              <Button onClick={() => this.setState({ hasError: false, message: '' })}>
                Reload Workspace
              </Button>
            </div>
          </Card>
        </div>
      );
    }
    return this.props.children;
  }
}
