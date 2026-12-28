import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ClassRoom,
  Employee,
  School,
  Subject,
  TeachingMode,
  TimetablePeriodTemplate,
  TimetableSlot,
} from '../../types/edugap';
import {
  downloadDepartmentWordTemplate,
  downloadTimetableTemplate,
  parseTimetableDocumentFile,
  revalidateDraftRows,
  type ParsedTimetableDraftRow,
} from '../../lib/timetableImport';
import { getSubjectColor, getTeacherColor } from '../../lib/timetableColors';
import { bulkSaveDepartmentTimetableSlots } from '../../services/edugapService';
import { Button, Modal, Select } from '../ui/Primitives';

interface TimetableBulkImportModalProps {
  open: boolean;
  onClose: () => void;
  school: School;
  departmentName: string;
  teachingMode: TeachingMode;
  deptClasses: ClassRoom[];
  subjects: Subject[];
  employees: Employee[];
  periods: TimetablePeriodTemplate[];
  existingConflictSlots: TimetableSlot[];
  defaultClassId: string;
  defaultArm: string;
  canEditAllDepartments: boolean;
  onImported: (result: {
    savedSlots: TimetableSlot[];
    replacedSlotIds: string[];
    skippedCount: number;
    fileName: string;
  }) => void;
}

export const TimetableBulkImportModal: React.FC<TimetableBulkImportModalProps> = ({
  open,
  onClose,
  school,
  departmentName,
  teachingMode,
  deptClasses,
  subjects,
  employees,
  periods,
  existingConflictSlots,
  defaultClassId,
  defaultArm,
  canEditAllDepartments,
  onImported,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fallbackClassId, setFallbackClassId] = useState(defaultClassId || deptClasses[0]?.id || '');
  const [fallbackArm, setFallbackArm] = useState(defaultArm || deptClasses[0]?.arms?.[0] || 'A');
  const [conflictMode, setConflictMode] = useState<'skip' | 'replace'>('skip');

  useEffect(() => {
    if (open) {
      const targetCls = deptClasses.find((c) => c.id === defaultClassId) || deptClasses[0];
      setFallbackClassId(targetCls?.id || '');
      setFallbackArm(
        defaultArm && targetCls?.arms?.includes(defaultArm)
          ? defaultArm
          : targetCls?.arms?.[0] || 'A'
      );
    }
  }, [open, defaultClassId, defaultArm, deptClasses]);
  const [dragging, setDragging] = useState(false);

  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [parseError, setParseError] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileType, setFileType] = useState<'excel' | 'csv' | 'word' | null>(null);
  const [detectedLayout, setDetectedLayout] = useState<'list' | 'grid' | 'department_matrix' | 'mixed' | null>(null);
  const [downloadingWord, setDownloadingWord] = useState(false);
  const [rows, setRows] = useState<ParsedTimetableDraftRow[]>([]);

  const activeFallbackClass = useMemo(
    () => deptClasses.find((c) => c.id === fallbackClassId) || deptClasses[0],
    [deptClasses, fallbackClassId]
  );

  const availableArmsForFallback = useMemo(
    () => (activeFallbackClass?.arms?.length ? activeFallbackClass.arms : ['A']),
    [activeFallbackClass]
  );

  const resetPreview = () => {
    setRows([]);
    setFileName('');
    setFileType(null);
    setDetectedLayout(null);
    setParseError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClose = () => {
    if (importing) return;
    resetPreview();
    onClose();
  };

  const applyRevalidation = (
    nextRows: ParsedTimetableDraftRow[],
    modeOverride?: 'skip' | 'replace'
  ) => {
    setRows(
      revalidateDraftRows(
        nextRows,
        existingConflictSlots,
        deptClasses,
        subjects,
        employees,
        modeOverride ?? conflictMode,
        canEditAllDepartments
      )
    );
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setParsing(true);
    setParseError('');
    try {
      const parsed = await parseTimetableDocumentFile({
        file,
        deptClasses,
        subjects,
        employees,
        periods,
        teachingMode,
        fallbackClassId: activeFallbackClass?.id || '',
        fallbackArm: fallbackArm || 'A',
        existingSlots: existingConflictSlots,
        canEditAllDepartments,
      });
      setFileName(parsed.fileName);
      setFileType(parsed.fileType);
      setDetectedLayout(parsed.detectedLayout);
      setRows(
        revalidateDraftRows(
          parsed.rows,
          existingConflictSlots,
          deptClasses,
          subjects,
          employees,
          conflictMode,
          canEditAllDepartments
        )
      );
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Unable to read this document. Please check the format.'
      );
      setRows([]);
      setFileName('');
      setFileType(null);
    } finally {
      setParsing(false);
    }
  };

  const updateRowField = (
    rowId: string,
    patch: Partial<Pick<ParsedTimetableDraftRow, 'include' | 'classId' | 'arm' | 'subjectId' | 'teacherId' | 'day' | 'startTime' | 'endTime'>>
  ) => {
    const next = rows.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r));
    applyRevalidation(next);
  };

  const summary = useMemo(() => {
    let ready = 0;
    let errors = 0;
    let conflicts = 0;
    let excluded = 0;
    rows.forEach((r) => {
      if (!r.include) {
        excluded += 1;
      } else if (r.error) {
        errors += 1;
      } else if (r.conflictKind) {
        conflicts += 1;
      } else {
        ready += 1;
      }
    });
    return { ready, errors, conflicts, excluded, total: rows.length };
  }, [rows]);

  const readyRows = useMemo(
    () => rows.filter((r) => r.include && !r.error && !r.conflictKind),
    [rows]
  );

  const handleImport = async () => {
    if (readyRows.length === 0) return;
    setImporting(true);
    setParseError('');
    try {
      const batchToSend = readyRows.slice(0, 250);
      const res = await bulkSaveDepartmentTimetableSlots(school.id, {
        department: departmentName,
        conflictMode,
        slots: batchToSend.map((r) => ({
          classId: r.classId,
          arm: r.arm || 'A',
          day: r.day,
          startTime: r.startTime,
          endTime: r.endTime,
          subjectId: r.subjectId,
          teacherId: r.teacherId || '',
          room: r.room || undefined,
        })),
      });
      onImported({
        savedSlots: res.savedSlots,
        replacedSlotIds: res.replacedSlotIds,
        skippedCount: res.skipped.length + Math.max(0, readyRows.length - 250),
        fileName,
      });
      resetPreview();
      onClose();
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Unable to save imported timetable periods.'
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={`Bulk Upload Timetable — ${departmentName}`}
      subtitle="Upload Excel (.xlsx, .xls, .csv) or Word (.docx) documents to fill multiple lessons at once"
      maxWidth="max-w-5xl"
    >
      <div className="space-y-4">
        {/* Top bar: Default Class/Arm + Conflict mode + Template download */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50">
          <div className="md:col-span-4 space-y-1">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Default Class (when omitted in file)
            </label>
            <Select
              className="h-8 text-xs"
              value={activeFallbackClass?.id || ''}
              onChange={(e) => {
                const nextId = e.target.value;
                const cls = deptClasses.find((c) => c.id === nextId);
                setFallbackClassId(nextId);
                setFallbackArm(cls?.arms?.[0] || 'A');
              }}
              disabled={importing}
            >
              {deptClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="md:col-span-2 space-y-1">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Default Arm
            </label>
            <Select
              className="h-8 text-xs"
              value={fallbackArm}
              onChange={(e) => setFallbackArm(e.target.value)}
              disabled={importing}
            >
              {availableArmsForFallback.map((a) => (
                <option key={a} value={a}>
                  Arm {a}
                </option>
              ))}
            </Select>
          </div>

          <div className="md:col-span-3 space-y-1">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              If a time slot already exists
            </label>
            <Select
              className="h-8 text-xs"
              value={conflictMode}
              onChange={(e) => {
                const next = e.target.value === 'replace' ? 'replace' : 'skip';
                setConflictMode(next);
                if (rows.length > 0) applyRevalidation(rows, next);
              }}
              disabled={importing}
            >
              <option value="skip">Skip conflicting rows</option>
              <option value="replace">Replace existing class slot</option>
            </Select>
          </div>

          <div className="md:col-span-3 flex items-end gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="flex-1 h-8 text-xs px-2"
              disabled={downloadingWord}
              title="Download editable Word (.docx) departmental sheet template"
              onClick={async () => {
                setDownloadingWord(true);
                try {
                  const deptIdSet = new Set(deptClasses.map((c) => c.id));
                  await downloadDepartmentWordTemplate({
                    schoolName: school.name,
                    schoolCode: school.schoolCode,
                    departmentName,
                    deptClasses,
                    subjects,
                    existingSlots: existingConflictSlots.filter((s) => deptIdSet.has(s.classId)),
                    periods,
                  });
                } finally {
                  setDownloadingWord(false);
                }
              }}
            >
              {downloadingWord ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              ) : (
                <FileText className="h-3.5 w-3.5 shrink-0" />
              )}
              Word
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="flex-1 h-8 text-xs px-2"
              title="Download Excel (.xlsx) template"
              onClick={() =>
                downloadTimetableTemplate({
                  schoolCode: school.schoolCode,
                  departmentName,
                  deptClasses,
                  subjects,
                  employees,
                  periods,
                })
              }
            >
              <Download className="h-3.5 w-3.5 shrink-0" /> Excel
            </Button>
          </div>
        </div>

        {/* Dropzone (shown when no file loaded yet) */}
        {rows.length === 0 && (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void handleFileSelected(e.dataTransfer.files?.[0]);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`rounded-xl border-2 border-dashed p-8 text-center transition-colors cursor-pointer ${
              dragging
                ? 'border-emerald-600 bg-emerald-50/70 dark:border-emerald-400 dark:bg-emerald-950/30'
                : 'border-slate-300 bg-white hover:border-emerald-500 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-emerald-500'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.docx"
              className="hidden"
              onChange={(e) => void handleFileSelected(e.target.files?.[0])}
            />
            {parsing ? (
              <div className="flex flex-col items-center gap-2 text-emerald-700 dark:text-emerald-400">
                <Loader2 className="h-7 w-7 animate-spin" />
                <p className="text-sm font-semibold">Reading timetable document...</p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
                  <Upload className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    Drop your Excel or Word timetable here, or click to browse
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Supports <strong>.xlsx</strong>, <strong>.xls</strong>, <strong>.csv</strong>, and <strong>.docx</strong> (Word tables) · Max 10 MB
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-4 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <FileText className="h-3.5 w-3.5 text-emerald-600" />
                    Departmental Word sheet (DAYS · FORM/BASIC · Periods)
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                    List format (Day, Time, Subject, Teacher)
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <FileText className="h-3.5 w-3.5 text-blue-600" />
                    Weekly grid table (Mon–Fri × Periods)
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {parseError && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{parseError}</span>
          </div>
        )}

        {/* Preview Table */}
        {rows.length > 0 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                  {fileType === 'word' ? (
                    <FileText className="h-4 w-4 text-blue-600" />
                  ) : (
                    <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                  )}
                  {fileName}
                </span>
                {detectedLayout && (
                  <span className="text-[11px] text-slate-500">
                    (
                    {detectedLayout === 'department_matrix'
                      ? 'Departmental Sheet detected'
                      : detectedLayout === 'grid'
                      ? 'Weekly Grid detected'
                      : detectedLayout === 'mixed'
                      ? 'Mixed tables detected'
                      : 'List format detected'}
                    )
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] tabular-nums">
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  {summary.ready} ready
                </span>
                {summary.conflicts > 0 && (
                  <span className="font-semibold text-amber-700 dark:text-amber-400">
                    {summary.conflicts} conflict{summary.conflicts === 1 ? '' : 's'}
                  </span>
                )}
                {summary.errors > 0 && (
                  <span className="font-semibold text-rose-700 dark:text-rose-400">
                    {summary.errors} need fix
                  </span>
                )}
                <button
                  type="button"
                  onClick={resetPreview}
                  disabled={importing}
                  className="inline-flex items-center gap-1 text-slate-500 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Change file
                </button>
              </div>
            </div>

            {readyRows.length > 250 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-900 dark:bg-amber-950/35 dark:text-amber-200">
                Only the first 250 ready periods will be uploaded in this batch. Upload remaining rows separately.
              </div>
            )}

            <div className="max-h-[46vh] overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-[11px] border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <tr>
                    <th className="p-2 w-8 text-center">
                      <input
                        type="checkbox"
                        checked={rows.every((r) => r.include)}
                        onChange={(e) => {
                          const next = rows.map((r) => ({ ...r, include: e.target.checked }));
                          applyRevalidation(next);
                        }}
                      />
                    </th>
                    <th className="p-2 font-semibold">Class &amp; Arm</th>
                    <th className="p-2 font-semibold">Day &amp; Time</th>
                    <th className="p-2 font-semibold">Subject</th>
                    <th className="p-2 font-semibold">Teacher</th>
                    <th className="p-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                  {rows.map((row) => {
                    const cls = deptClasses.find((c) => c.id === row.classId);
                    const sub = subjects.find((s) => s.id === row.subjectId);
                    const subColor = sub ? getSubjectColor(sub.id || sub.name, sub.color) : null;
                    const tchColor = row.teacherId ? getTeacherColor(row.teacherId) : null;
                    const rowArms = cls?.arms?.length ? cls.arms : ['A'];

                    return (
                      <tr
                        key={row.rowId}
                        className={
                          !row.include
                            ? 'opacity-45'
                            : row.error
                              ? 'bg-rose-50/50 dark:bg-rose-950/20'
                              : row.conflictKind
                                ? 'bg-amber-50/50 dark:bg-amber-950/20'
                                : ''
                        }
                      >
                        <td className="p-2 text-center align-middle">
                          <input
                            type="checkbox"
                            checked={row.include}
                            onChange={(e) => updateRowField(row.rowId, { include: e.target.checked })}
                          />
                        </td>
                        <td className="p-2 min-w-[165px]">
                          <div className="flex items-center gap-1.5">
                            <Select
                              className="h-7 text-[11px] flex-1"
                              value={row.classId}
                              onChange={(e) => {
                                const nextCls = deptClasses.find((c) => c.id === e.target.value);
                                updateRowField(row.rowId, {
                                  classId: e.target.value,
                                  arm: nextCls?.arms?.[0] || 'A',
                                });
                              }}
                            >
                              <option value="">Select class...</option>
                              {deptClasses.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </Select>
                            <Select
                              className="h-7 text-[11px] w-14"
                              value={row.arm}
                              onChange={(e) => updateRowField(row.rowId, { arm: e.target.value })}
                            >
                              {rowArms.map((a) => (
                                <option key={a} value={a}>
                                  {a}
                                </option>
                              ))}
                            </Select>
                          </div>
                        </td>
                        <td className="p-2 whitespace-nowrap font-mono tabular-nums">
                          <div className="font-semibold text-slate-800 dark:text-slate-100">
                            {row.day || row.rawDay || '—'}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {row.startTime && row.endTime
                              ? `${row.startTime}–${row.endTime}`
                              : row.rawStartTime || 'Missing time'}
                          </div>
                        </td>
                        <td className="p-2 min-w-[175px]">
                          <div className="flex items-center gap-1.5">
                            {subColor && (
                              <span
                                className="h-2.5 w-2.5 rounded-sm shrink-0"
                                style={{ backgroundColor: subColor.swatch }}
                              />
                            )}
                            <Select
                              className="h-7 text-[11px] flex-1"
                              value={row.subjectId}
                              onChange={(e) => updateRowField(row.rowId, { subjectId: e.target.value })}
                            >
                              <option value="">
                                {row.rawSubject ? `Match "${row.rawSubject}"...` : 'Select subject...'}
                              </option>
                              {subjects.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </Select>
                          </div>
                        </td>
                        <td className="p-2 min-w-[170px]">
                          <div className="flex items-center gap-1.5">
                            {tchColor && (
                              <span
                                className="h-2.5 w-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: tchColor.swatch }}
                              />
                            )}
                            <Select
                              className="h-7 text-[11px] flex-1"
                              value={row.teacherId}
                              onChange={(e) => updateRowField(row.rowId, { teacherId: e.target.value })}
                            >
                              <option value="">
                                {row.rawTeacher ? `Unmatched (${row.rawTeacher})` : 'Unassigned'}
                              </option>
                              {employees.map((emp) => (
                                <option key={emp.id} value={emp.id}>
                                  {emp.fullName}
                                </option>
                              ))}
                            </Select>
                          </div>
                        </td>
                        <td className="p-2 min-w-[170px]">
                          {!row.include ? (
                            <span className="text-slate-400">Excluded</span>
                          ) : row.error ? (
                            <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-medium">
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                              <span>{row.error}</span>
                            </span>
                          ) : row.conflictMessage ? (
                            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                              <span>{row.conflictMessage}</span>
                            </span>
                          ) : row.warning ? (
                            <span className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 font-medium">
                              <CheckCircle2 className="h-3 w-3 shrink-0" />
                              <span>{row.warning}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                              <CheckCircle2 className="h-3 w-3 shrink-0" />
                              Ready
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
          <p className="text-[11px] text-slate-500">
            Only classes inside <strong>{departmentName}</strong> will be imported. Teacher clashes across other departments are blocked automatically.
          </p>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleClose} disabled={importing}>
              <X className="h-3.5 w-3.5" /> Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={importing || readyRows.length === 0}
              onClick={() => void handleImport()}
            >
              {importing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Importing...
                </>
              ) : (
                <>
                  <Upload className="h-3.5 w-3.5" /> Import {Math.min(readyRows.length, 250)} Period{readyRows.length === 1 ? '' : 's'}
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
