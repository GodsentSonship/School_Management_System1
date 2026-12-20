import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, FileText } from 'lucide-react';
import { DEFAULT_PRIVACY_POLICY_TEXT, DEFAULT_PRIVACY_POLICY_TITLE } from '../services/edugapService';
import { Button, Modal } from './ui/Primitives';

interface PrivacyPolicyModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  text?: string;
  updatedAt?: string;
  requireScrollOrConfirm?: boolean;
  onAcceptPolicy?: () => void;
}

export const PrivacyPolicyModal: React.FC<PrivacyPolicyModalProps> = ({
  open,
  onClose,
  title,
  text,
  updatedAt,
  requireScrollOrConfirm = false,
  onAcceptPolicy,
}) => {
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const [reachedBottom, setReachedBottom] = useState(false);

  useEffect(() => {
    if (!open) return;
    setReachedBottom(false);
    const id = window.setTimeout(() => {
      const el = scrollBoxRef.current;
      if (el && el.scrollHeight <= el.clientHeight + 24) {
        setReachedBottom(true);
      }
    }, 60);
    return () => window.clearTimeout(id);
  }, [open, text]);

  const handleScroll = () => {
    const el = scrollBoxRef.current;
    if (!el) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) {
      setReachedBottom(true);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title?.trim() || DEFAULT_PRIVACY_POLICY_TITLE}
      subtitle={updatedAt ? `Last updated ${updatedAt}` : 'System Privacy Policy'}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        <div
          ref={scrollBoxRef}
          onScroll={handleScroll}
          className="max-h-[55vh] overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-700 whitespace-pre-wrap dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300"
        >
          {text?.trim() || DEFAULT_PRIVACY_POLICY_TEXT}
        </div>

        {requireScrollOrConfirm && !reachedBottom && (
          <p className="text-[11px] text-amber-700 dark:text-amber-400">
            Scroll to the bottom of the Privacy Policy to finish reading and unlock acceptance.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
          {onAcceptPolicy && (
            <Button
              type="button"
              size="sm"
              disabled={requireScrollOrConfirm && !reachedBottom}
              onClick={() => {
                onAcceptPolicy();
                onClose();
              }}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              I Have Read &amp; Accept Privacy Policy
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
};

interface PrivacyPolicyConsentProps {
  policyTitle?: string;
  policyText?: string;
  policyUpdatedAt?: string;
  hasRead: boolean;
  accepted: boolean;
  onMarkReadAndAccept: () => void;
  onToggleAccept: (checked: boolean) => void;
  label?: string;
}

export const PrivacyPolicyConsent: React.FC<PrivacyPolicyConsentProps> = ({
  policyTitle,
  policyText,
  policyUpdatedAt,
  hasRead,
  accepted,
  onMarkReadAndAccept,
  onToggleAccept,
  label = 'I have read and accept the EDUGAP Privacy Policy.',
}) => {
  const [readerOpen, setReaderOpen] = useState(false);

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs space-y-2 dark:border-slate-800 dark:bg-slate-950/60">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
          <FileText className="h-3.5 w-3.5 text-[#1b3668] dark:text-emerald-400 shrink-0" />
          <span>Privacy Policy Required Before Sign-Up</span>
        </div>
        <button
          type="button"
          onClick={() => setReaderOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1b3668] hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-900 dark:text-emerald-400 dark:hover:bg-slate-800 cursor-pointer"
        >
          {hasRead ? (
            <>
              <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
              <span>Policy Read — View Again</span>
            </>
          ) : (
            <span>Read Privacy Policy</span>
          )}
        </button>
      </div>

      <label
        className="flex items-start gap-2 cursor-pointer text-slate-700 dark:text-slate-300"
        onClick={(e) => {
          if (!hasRead) {
            e.preventDefault();
            setReaderOpen(true);
          }
        }}
      >
        <input
          type="checkbox"
          className="mt-0.5 shrink-0"
          checked={accepted}
          onChange={(e) => {
            if (!hasRead) {
              setReaderOpen(true);
              return;
            }
            onToggleAccept(e.target.checked);
          }}
        />
        <span className="leading-snug">
          {label}{' '}
          {!hasRead && (
            <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
              (Click &ldquo;Read Privacy Policy&rdquo; first)
            </span>
          )}
        </span>
      </label>

      <PrivacyPolicyModal
        open={readerOpen}
        onClose={() => setReaderOpen(false)}
        title={policyTitle}
        text={policyText}
        updatedAt={policyUpdatedAt}
        requireScrollOrConfirm
        onAcceptPolicy={onMarkReadAndAccept}
      />
    </div>
  );
};
