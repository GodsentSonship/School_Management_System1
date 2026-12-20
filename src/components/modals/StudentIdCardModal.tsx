import React, { useState } from 'react';
import { FileDown, FlipHorizontal2, GraduationCap, Printer } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { School, Student } from '../../types/edugap';
import { downloadStudentIdCardPdf } from '../../lib/pdfService';
import {
  buildCode39Bars,
  getIdCardConfig,
  getIdCardTemplateId,
} from '../../lib/documentTemplates';
import { getContrastTextColor } from '../../lib/reportCardTheme';
import { getInitials } from '../../lib/utils';
import { Button, Modal } from '../ui/Primitives';

export interface StudentIdCardVisualProps {
  school: School;
  student: Student;
  className: string;
  side: 'front' | 'back';
  compact?: boolean;
}

const Code39Svg: React.FC<{ value: string; className?: string }> = ({ value, className }) => {
  const { bars, totalWidth } = buildCode39Bars(value);
  return (
    <svg
      viewBox={`0 0 ${Math.max(1, totalWidth)} 24`}
      preserveAspectRatio="none"
      className={className || 'w-full h-7'}
      aria-label={`Barcode for ${value}`}
    >
      {bars.map((b, i) => (
        <rect key={i} x={b.x} y={0} width={b.width} height={24} fill="#0F172A" />
      ))}
    </svg>
  );
};

export const StudentIdCardVisual: React.FC<StudentIdCardVisualProps> = ({
  school,
  student,
  className,
  side,
  compact = false,
}) => {
  const tplId = getIdCardTemplateId(school);
  const cfg = getIdCardConfig(school);
  const isPortrait = tplId === 'modern_vertical';
  const primaryFg = getContrastTextColor(cfg.primaryColor);
  const accentFg = getContrastTextColor(cfg.accentColor);

  const initials = getInitials(`${student.firstName} ${student.lastName}`);
  const schoolInitials = getInitials(school.name);
  const verifyPayload = JSON.stringify({
    school: school.schoolCode,
    id: student.studentIdCode,
    name: `${student.firstName} ${student.lastName}`,
    cls: className,
  });

  // Portrait dimensions vs Landscape CR80 aspect (86:54)
  const sizeClass = isPortrait
    ? compact
      ? 'w-[200px] min-h-[318px]'
      : 'w-[245px] min-h-[390px]'
    : compact
      ? 'w-[300px] min-h-[188px]'
      : 'w-[368px] min-h-[231px]';

  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-xl border shadow-sm flex flex-col justify-between select-none ${sizeClass}`}
      style={{
        backgroundColor: cfg.surfaceColor,
        color: cfg.textColor,
        borderColor: cfg.primaryColor,
      }}
    >
      {/* Background Watermark */}
      {cfg.showLogoWatermark && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6"
        >
          {school.logoUrl ? (
            <img
              src={school.logoUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="w-28 h-28 object-contain opacity-[0.09]"
            />
          ) : (
            <div
              className="flex h-24 w-24 items-center justify-center rounded-full border-4 font-display text-lg font-extrabold opacity-[0.08]"
              style={{ borderColor: cfg.primaryColor, color: cfg.primaryColor }}
            >
              {schoolInitials}
            </div>
          )}
        </div>
      )}

      {side === 'front' ? (
        isPortrait ? (
          /* PORTRAIT FRONT: modern_vertical */
          <div className="relative z-20 flex flex-1 flex-col justify-between">
            <div>
              <div
                className="px-3 pt-3 pb-2.5 text-center border-b-4"
                style={{
                  backgroundColor: cfg.primaryColor,
                  color: primaryFg,
                  borderBottomColor: cfg.accentColor,
                }}
              >
                <div className="mx-auto mb-1.5 flex h-10 w-10 items-center justify-center rounded-lg bg-white p-1 shadow-xs">
                  {school.logoUrl ? (
                    <img src={school.logoUrl} alt={school.name} referrerPolicy="no-referrer" className="h-full w-full object-contain" />
                  ) : (
                    <GraduationCap className="h-6 w-6 text-slate-800" />
                  )}
                </div>
                <div className="text-[11px] font-bold tracking-tight uppercase leading-tight truncate">
                  {school.name}
                </div>
                <div className="text-[9px] opacity-85 uppercase tracking-wider mt-0.5">
                  Student Identity Card
                </div>
              </div>

              <div className="px-4 pt-3.5 pb-2 flex flex-col items-center text-center space-y-2">
                <div
                  className="h-24 w-20 overflow-hidden rounded-xl border-2 bg-slate-100 flex items-center justify-center shrink-0"
                  style={{ borderColor: cfg.accentColor }}
                >
                  {student.photoUrl ? (
                    <img
                      src={student.photoUrl}
                      alt={`${student.firstName} ${student.lastName}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-xl font-bold text-slate-500">{initials}</span>
                  )}
                </div>

                <div>
                  <div className="font-display text-sm font-extrabold leading-tight">
                    {student.firstName} {student.lastName}
                  </div>
                  <div
                    className="mt-1 inline-block rounded px-2.5 py-0.5 font-mono text-[10px] font-bold tracking-wider"
                    style={{ backgroundColor: cfg.primaryColor, color: primaryFg }}
                  >
                    {student.studentIdCode}
                  </div>
                </div>

                <div className="w-full space-y-0.5 text-[10.5px] leading-snug pt-0.5">
                  <div>
                    <span className="opacity-65">Class:</span>{' '}
                    <strong>{className} ({student.classArm})</strong>
                  </div>
                  {cfg.showBoardingStatus && (
                    <div>
                      <span className="opacity-65">Status:</span> {student.boardingStatus} · {student.gender}
                    </div>
                  )}
                  {cfg.showGuardianName && (
                    <div className="truncate">
                      <span className="opacity-65">Guardian:</span> {student.guardianName}
                    </div>
                  )}
                  {cfg.showEmergencyPhone && (
                    <div className="font-mono">
                      <span className="opacity-65 font-sans">Emergency:</span> {student.emergencyContactPhone}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {cfg.showValidUntil && (
              <div
                className="px-3 py-1.5 text-center text-[9.5px] font-bold uppercase tracking-wider"
                style={{ backgroundColor: cfg.accentColor, color: accentFg }}
              >
                Valid: {cfg.validUntilText}
              </div>
            )}
          </div>
        ) : tplId === 'editorial_minimal' ? (
          /* LANDSCAPE FRONT: editorial_minimal */
          <div className="relative z-20 flex flex-1">
            <div className="w-3 shrink-0" style={{ backgroundColor: cfg.primaryColor }} />
            <div className="w-1 shrink-0" style={{ backgroundColor: cfg.accentColor }} />
            <div className="flex-1 p-3.5 flex flex-col justify-between">
              <div className="flex items-center gap-2.5 border-b border-slate-200/80 pb-2">
                {school.logoUrl ? (
                  <img src={school.logoUrl} alt={school.name} referrerPolicy="no-referrer" className="h-8 w-8 object-contain shrink-0" />
                ) : (
                  <GraduationCap className="h-7 w-7 shrink-0" style={{ color: cfg.primaryColor }} />
                )}
                <div className="min-w-0">
                  <div className="text-xs font-extrabold uppercase tracking-tight truncate" style={{ color: cfg.primaryColor }}>
                    {school.name}
                  </div>
                  <div className="text-[9.5px] opacity-65 uppercase tracking-wider">
                    Student Identity Pass · {school.schoolCode}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2">
                <div className="min-w-0 space-y-1 text-[10.5px]">
                  <div className="font-display text-sm font-extrabold truncate">
                    {student.firstName} {student.lastName}
                  </div>
                  <div className="font-mono text-[11px] font-bold" style={{ color: cfg.primaryColor }}>
                    {student.studentIdCode}
                  </div>
                  <div>Class: <strong>{className} ({student.classArm})</strong></div>
                  {cfg.showBoardingStatus && <div>{student.boardingStatus} · {student.gender}</div>}
                  {cfg.showGuardianName && <div className="truncate">Guardian: {student.guardianName}</div>}
                  {cfg.showEmergencyPhone && <div className="font-mono">Tel: {student.emergencyContactPhone}</div>}
                </div>

                <div className="flex flex-col items-center gap-1 shrink-0">
                  <div
                    className="h-24 w-20 overflow-hidden rounded-lg border-2 bg-slate-100 flex items-center justify-center"
                    style={{ borderColor: cfg.primaryColor }}
                  >
                    {student.photoUrl ? (
                      <img src={student.photoUrl} alt={`${student.firstName} ${student.lastName}`} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                    ) : (
                      <span className="font-display text-lg font-bold text-slate-500">{initials}</span>
                    )}
                  </div>
                  {cfg.showValidUntil && (
                    <span className="text-[9px] font-bold uppercase tracking-wide" style={{ color: cfg.primaryColor }}>
                      {cfg.validUntilText}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* LANDSCAPE FRONT: classic_crest OR executive_dark */
          <div className="relative z-20 flex flex-1 flex-col justify-between">
            {tplId === 'executive_dark' && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-1.5 rounded-lg border-2 z-10"
                style={{ borderColor: cfg.accentColor }}
              />
            )}
            <div
              className="relative z-20 flex items-center gap-2.5 px-3.5 py-2.5 border-b-[3px]"
              style={{
                backgroundColor: cfg.primaryColor,
                color: primaryFg,
                borderBottomColor: cfg.accentColor,
              }}
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white p-0.5">
                {school.logoUrl ? (
                  <img src={school.logoUrl} alt={school.name} referrerPolicy="no-referrer" className="h-full w-full object-contain" />
                ) : (
                  <GraduationCap className="h-5 w-5 text-slate-800" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-extrabold uppercase tracking-tight truncate">
                  {school.name}
                </div>
                <div className="text-[9.5px] opacity-85 truncate">
                  {tplId === 'executive_dark'
                    ? `OFFICIAL STUDENT PASS · ${cfg.mottoText || school.schoolCode}`
                    : `STUDENT IDENTITY CARD · ${school.schoolCode}`}
                </div>
              </div>
            </div>

            <div className="relative z-20 flex-1 px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-1 text-[10.5px]">
                <div className="font-display text-sm font-extrabold leading-tight truncate">
                  {student.firstName} {student.lastName}
                </div>
                {tplId === 'executive_dark' ? (
                  <div
                    className="inline-block rounded px-2 py-0.5 font-mono text-[10px] font-bold"
                    style={{ backgroundColor: cfg.primaryColor, color: primaryFg }}
                  >
                    ID: {student.studentIdCode}
                  </div>
                ) : (
                  <div className="font-mono text-[11px] font-semibold">ID: {student.studentIdCode}</div>
                )}
                <div>Class: <strong>{className} ({student.classArm})</strong></div>
                {cfg.showBoardingStatus && <div>Status: {student.boardingStatus} · {student.gender}</div>}
                {cfg.showGuardianName && <div className="truncate">Guardian: {student.guardianName}</div>}
                {cfg.showEmergencyPhone && <div className="font-mono">Emergency: {student.emergencyContactPhone}</div>}
                {cfg.showValidUntil && (
                  <div className="text-[9.5px] font-bold" style={{ color: cfg.primaryColor }}>
                    Valid: {cfg.validUntilText}
                  </div>
                )}
              </div>

              <div className="flex flex-col items-center gap-1 shrink-0">
                <div
                  className="h-24 w-20 overflow-hidden rounded-lg border-2 bg-slate-100 flex items-center justify-center"
                  style={{ borderColor: tplId === 'executive_dark' ? cfg.accentColor : '#CBD5E1' }}
                >
                  {student.photoUrl ? (
                    <img src={student.photoUrl} alt={`${student.firstName} ${student.lastName}`} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                  ) : (
                    <span className="font-display text-lg font-bold text-slate-500">{initials}</span>
                  )}
                </div>
                <span className="text-[8.5px] font-bold tracking-wider uppercase opacity-70">
                  {tplId === 'executive_dark' ? 'Verified Student' : 'Authorized ID'}
                </span>
              </div>
            </div>
          </div>
        )
      ) : (
        /* BACK SIDE (Adapts cleanly to Landscape OR Portrait) */
        <div className="relative z-20 flex flex-1 flex-col justify-between">
          <div className="pt-2.5">
            <div
              className="px-3 py-1.5 text-center text-[9.5px] font-bold uppercase tracking-wider"
              style={{ backgroundColor: cfg.primaryColor, color: primaryFg }}
            >
              {isPortrait ? 'Verification & Return' : `${school.name} · Return & Terms`}
            </div>
          </div>

          <div className="px-3.5 py-2 space-y-2 text-[9.5px] leading-snug flex-1 flex flex-col justify-between">
            <p className="opacity-90 line-clamp-4">{cfg.backNoticeText}</p>

            <div>
              <div className="font-bold uppercase text-[8.5px]" style={{ color: cfg.primaryColor }}>
                School Contact
              </div>
              <div className="truncate">{school.address || school.town}, {school.country}</div>
              <div className="truncate font-mono text-[9px]">Tel: {school.phone} · {school.email}</div>
            </div>

            {cfg.showQrBarcode && (
              <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white/95 p-1.5">
                <div className="shrink-0">
                  <QRCodeSVG value={verifyPayload} size={isPortrait ? 40 : 34} level="M" />
                </div>
                <div className="flex-1 min-w-0">
                  <Code39Svg value={student.studentIdCode} className="w-full h-6" />
                  <div className="text-center font-mono text-[8.5px] font-bold text-slate-700 mt-0.5 truncate">
                    {student.studentIdCode}
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-end justify-between gap-2 pt-1">
              <div className="border-t border-current pt-0.5 min-w-[115px]">
                <div className="font-bold text-[9px] truncate">{school.headteacherName}</div>
                <div className="text-[8px] opacity-75 truncate">{cfg.signatureTitle}</div>
              </div>
              {!isPortrait && (
                <div className="text-right text-[8px] opacity-70 font-mono">
                  <div>Issued: {student.admissionDate || '—'}</div>
                  <div>Code: {school.schoolCode}</div>
                </div>
              )}
            </div>
          </div>

          <div className="h-1.5 w-full" style={{ backgroundColor: cfg.accentColor }} />
        </div>
      )}
    </div>
  );
};

interface StudentIdCardModalProps {
  open: boolean;
  onClose: () => void;
  school: School;
  student: Student | null;
  className: string;
}

export const StudentIdCardModal: React.FC<StudentIdCardModalProps> = ({
  open,
  onClose,
  school,
  student,
  className,
}) => {
  const [viewMode, setViewMode] = useState<'both' | 'front' | 'back'>('both');
  const [downloading, setDownloading] = useState<'cr80' | 'a4' | null>(null);

  if (!student) return null;

  const handlePrint = () => {
    document.body.classList.add('printing-id-card');
    const cleanup = () => {
      document.body.classList.remove('printing-id-card');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 1500);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Student ID Card (Front & Back) — ${student.firstName} ${student.lastName}`}
      subtitle={`${school.name} · ${student.studentIdCode} · ${className} (${student.classArm})`}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
            {[
              { id: 'both', label: 'Front & Back' },
              { id: 'front', label: 'Front Only' },
              { id: 'back', label: 'Back Only' },
            ].map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setViewMode(v.id as typeof viewMode)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  viewMode === v.id
                    ? 'bg-white text-slate-950 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={handlePrint}>
              <Printer className="h-3.5 w-3.5" /> Print Card
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={Boolean(downloading)}
              onClick={async () => {
                setDownloading('cr80');
                try {
                  await downloadStudentIdCardPdf(school, student, className, { layout: 'cr80_duplex' });
                } finally {
                  setDownloading(null);
                }
              }}
            >
              <FileDown className="h-3.5 w-3.5" />
              {downloading === 'cr80' ? 'Preparing...' : '2-Page CR80 PDF'}
            </Button>
            <Button
              size="sm"
              disabled={Boolean(downloading)}
              onClick={async () => {
                setDownloading('a4');
                try {
                  await downloadStudentIdCardPdf(school, student, className, { layout: 'a4_fold_sheet' });
                } finally {
                  setDownloading(null);
                }
              }}
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" />
              {downloading === 'a4' ? 'Generating...' : 'Printable A4 Front+Back PDF'}
            </Button>
          </div>
        </div>

        <div className="id-card-printable overflow-x-auto max-w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:p-5 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-6 min-w-0">
            {(viewMode === 'both' || viewMode === 'front') && (
              <div className="space-y-1.5 flex flex-col items-center">
                <span className="no-print text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Front Side
                </span>
                <StudentIdCardVisual
                  school={school}
                  student={student}
                  className={className}
                  side="front"
                />
              </div>
            )}
            {(viewMode === 'both' || viewMode === 'back') && (
              <div className="space-y-1.5 flex flex-col items-center">
                <span className="no-print text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Back Side
                </span>
                <StudentIdCardVisual
                  school={school}
                  student={student}
                  className={className}
                  side="back"
                />
              </div>
            )}
          </div>
          <p className="no-print mt-4 text-center text-[11px] text-slate-500">
            Download the <strong>Printable A4 Front+Back PDF</strong> to print on any standard printer, fold along the center guide, and laminate—or use the <strong>2-Page CR80 PDF</strong> for direct PVC card printers.
          </p>
        </div>
      </div>
    </Modal>
  );
};
