import React, { useState } from 'react';
import { CheckCircle2, Clock, FileDown, GraduationCap } from 'lucide-react';
import type { Invoice, PaymentRecord, School, Student } from '../../types/edugap';
import { getFinancialConfig, getFinancialTemplateId } from '../../lib/documentTemplates';
import { resolvePaymentFeePool } from '../../lib/feeScheduleUtils';
import { getContrastTextColor } from '../../lib/reportCardTheme';
import { downloadReceiptPdf } from '../../lib/pdfService';
import { formatDate, formatMoney } from '../../lib/utils';
import { Button, Modal } from '../ui/Primitives';

interface ReceiptPreviewModalProps {
  open: boolean;
  onClose: () => void;
  school: School;
  payment: PaymentRecord | null;
  invoice?: Invoice;
  student?: Student;
}

export const ReceiptPreviewModal: React.FC<ReceiptPreviewModalProps> = ({
  open,
  onClose,
  school,
  payment,
  invoice,
  student,
}) => {
  const [downloading, setDownloading] = useState(false);

  if (!payment) return null;

  const tpl = getFinancialTemplateId(school);
  const cfg = getFinancialConfig(school);
  const primary = cfg.primaryColor;
  const accent = cfg.accentColor;
  const surface = cfg.surfaceColor;
  const ink = cfg.textColor;
  const headerFg = getContrastTextColor(primary);
  const centered = tpl === 'emerald_official' || tpl === 'minimal_monochrome';
  const tableGrid = tpl === 'corporate_blue';
  const tableBordered = tpl === 'bordered_voucher';
  const isVerified = payment.status === 'verified';
  const feePool = resolvePaymentFeePool(payment, invoice ? [invoice] : undefined);
  const poolLabel =
    feePool === 'bus'
      ? 'Bus Fee Dedicated Fund'
      : feePool === 'feeding'
        ? 'Feeding Fee Dedicated Fund'
        : 'Academic School Fees Pool';
  const settlementDesc =
    feePool === 'bus'
      ? 'Bus Fee Settlement (Segregated Fund)'
      : feePool === 'feeding'
        ? 'Feeding Fee Settlement (Segregated Fund)'
        : 'School Fee Settlement';

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadReceiptPdf(school, payment, invoice, student);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Official Payment Receipt — ${payment.reference}`}
      subtitle={`${school.name} · ${formatDate(payment.paidAt)}`}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2 text-xs">
            {isVerified ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2.5 py-1 font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Verified &amp; Deducted From Bill
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2.5 py-1 font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                <Clock className="h-3.5 w-3.5" />
                Status: {payment.status.toUpperCase()}
              </span>
            )}
          </div>
          <Button size="sm" onClick={handleDownload} disabled={downloading}>
            <FileDown className="h-3.5 w-3.5" />
            {downloading ? 'Preparing PDF...' : 'Download Official Receipt PDF'}
          </Button>
        </div>

        <div className="overflow-x-auto max-w-full">
          <div
            className={`relative min-w-[520px] overflow-hidden rounded-xl border p-5 sm:p-6 text-xs shadow-xs ${
              tpl === 'bordered_voucher' ? 'border-2' : ''
            }`}
            style={{
              backgroundColor: surface,
              borderColor: primary,
              color: ink,
              boxShadow:
                tpl === 'bordered_voucher'
                  ? `inset 0 0 0 3px ${surface}, inset 0 0 0 4.5px ${accent}`
                  : undefined,
            }}
          >
            {tpl === 'corporate_blue' && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-1.5"
                style={{ backgroundColor: primary }}
              />
            )}

            {cfg.showLogoWatermark && (
              <div
                aria-hidden="true"
                className="pointer-events-none select-none absolute inset-0 z-0 flex items-center justify-center p-10"
              >
                {school.logoUrl ? (
                  <img
                    src={school.logoUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-40 h-40 object-contain"
                    style={{ opacity: cfg.watermarkOpacity }}
                  />
                ) : (
                  <div
                    className="flex h-36 w-36 items-center justify-center rounded-full border-4 font-display text-2xl font-extrabold"
                    style={{ borderColor: primary, color: primary, opacity: cfg.watermarkOpacity }}
                  >
                    {school.schoolCode}
                  </div>
                )}
              </div>
            )}

            <div className="relative z-10 space-y-4">
              <div
                className={`rounded-lg px-4 py-3 ${
                  centered
                    ? 'flex flex-col items-center text-center gap-1.5'
                    : 'flex flex-wrap items-center justify-between gap-3'
                }`}
                style={
                  tpl === 'emerald_official'
                    ? {
                        backgroundColor: primary,
                        color: headerFg,
                        borderBottom: `3px solid ${accent}`,
                      }
                    : tpl === 'minimal_monochrome'
                      ? { borderBottom: '3px double #0F172A' }
                      : { borderBottom: `2px solid ${accent}` }
                }
              >
                <div className={`flex items-center gap-2.5 ${centered ? 'flex-col' : ''}`}>
                  {school.logoUrl ? (
                    <img
                      src={school.logoUrl}
                      alt={school.name}
                      referrerPolicy="no-referrer"
                      className="h-10 w-10 rounded bg-white p-0.5 object-contain shrink-0"
                    />
                  ) : (
                    <GraduationCap className="h-8 w-8 shrink-0" />
                  )}
                  <div>
                    <div className="font-display font-extrabold text-sm uppercase">{school.name}</div>
                    <div className="text-[11px] opacity-80">
                      {school.address || school.town}, {school.country} · Tel: {school.phone} · {school.schoolCode}
                    </div>
                  </div>
                </div>

                <div
                  className={centered ? 'text-center pt-1' : 'text-right'}
                  style={
                    tpl === 'bordered_voucher'
                      ? {
                          backgroundColor: primary,
                          color: headerFg,
                          padding: '6px 12px',
                          borderRadius: '6px',
                        }
                      : undefined
                  }
                >
                  <div
                    className="font-display font-bold text-sm"
                    style={tpl === 'corporate_blue' ? { color: accent } : undefined}
                  >
                    {(cfg.receiptTitleText || 'OFFICIAL PAYMENT RECEIPT').toUpperCase()}
                  </div>
                  <div className="font-mono text-[11px] opacity-85">{payment.reference}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-[11px] px-1">
                <div>
                  <strong>Receipt Ref:</strong> <span className="font-mono">{payment.reference}</span>
                </div>
                <div className="text-right">
                  <strong>Status:</strong>{' '}
                  <span className="font-bold uppercase">{payment.status}</span>
                </div>
                <div>
                  <strong>Date Paid:</strong> {formatDate(payment.paidAt)}
                </div>
                <div className="text-right">
                  <strong>Method:</strong> {payment.method}
                </div>
                <div>
                  <strong>Student:</strong>{' '}
                  {student
                    ? `${student.firstName} ${student.lastName} (${student.studentIdCode})`
                    : payment.studentId}
                </div>
                <div className="text-right">
                  <strong>Received By:</strong> {payment.receivedBy || 'School Bursar'}
                </div>
                <div className="col-span-2">
                  <strong>Fund Account:</strong>{' '}
                  <span className="font-semibold">{poolLabel}</span>
                </div>
              </div>

              <table
                className={`w-full text-left border-collapse ${
                  tableGrid ? 'border border-slate-300' : ''
                }`}
              >
                <thead>
                  <tr style={{ backgroundColor: primary, color: headerFg }}>
                    <th className={`px-3 py-2 ${tableGrid ? 'border border-slate-300' : ''}`}>
                      Description
                    </th>
                    <th className={`px-3 py-2 ${tableGrid ? 'border border-slate-300' : ''}`}>
                      Invoice Ref
                    </th>
                    <th className={`px-3 py-2 text-right ${tableGrid ? 'border border-slate-300' : ''}`}>
                      Amount Paid
                    </th>
                    <th className={`px-3 py-2 text-right ${tableGrid ? 'border border-slate-300' : ''}`}>
                      Remaining Invoice Balance
                    </th>
                  </tr>
                </thead>
                <tbody
                  className={
                    tableGrid
                      ? ''
                      : tableBordered
                        ? 'divide-y divide-slate-300'
                        : 'divide-y divide-slate-200'
                  }
                >
                  <tr className={!tableBordered && !tableGrid ? 'bg-slate-50/70' : ''}>
                    <td className={`px-3 py-2.5 ${tableGrid ? 'border border-slate-300' : ''}`}>
                      {settlementDesc}
                    </td>
                    <td className={`px-3 py-2.5 font-mono ${tableGrid ? 'border border-slate-300' : ''}`}>
                      {invoice ? invoice.invoiceNumber : payment.invoiceId}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono font-bold tabular-nums ${
                        tableGrid ? 'border border-slate-300' : ''
                      }`}
                    >
                      {formatMoney(payment.amount, school.currency)}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                        tableGrid ? 'border border-slate-300' : ''
                      }`}
                    >
                      {invoice ? formatMoney(Math.max(0, invoice.balance), school.currency) : '—'}
                    </td>
                  </tr>
                </tbody>
              </table>

              {cfg.showSignatureBlocks !== false && (
                <div className="grid grid-cols-2 gap-8 pt-6 text-[10.5px]">
                  <div className="border-t border-black/35 pt-1 text-center">
                    {cfg.bursarTitle || 'School Bursar / Accountant'}
                  </div>
                  <div className="border-t border-black/35 pt-1 text-center">
                    {cfg.receiverStampLabel || 'Authorized Stamp & Receiver'}
                  </div>
                </div>
              )}

              {cfg.footerNote && (
                <div className="text-[10.5px] opacity-75 pt-1 text-center">{cfg.footerNote}</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
};
