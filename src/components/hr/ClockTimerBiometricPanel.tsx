import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Clock,
  Copy,
  Fingerprint,
  KeyRound,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import type { AttendanceRecord, Employee, School } from '../../types/edugap';
import {
  fetchBiometricClockConfig,
  postStaffClockPunch,
  saveBiometricClockConfig,
  type BiometricClockConfigResponse,
} from '../../services/edugapService';
import { Button, Card, Input, Select } from '../ui/Primitives';

interface ClockTimerBiometricPanelProps {
  school: School;
  employees: Employee[];
  attendance: AttendanceRecord[];
  isHrOrAdmin: boolean;
  onSchoolUpdated?: (school: School) => void;
  onAttendanceRecorded?: (record: AttendanceRecord) => void;
}

export const ClockTimerBiometricPanel: React.FC<ClockTimerBiometricPanelProps> = ({
  school,
  employees,
  attendance,
  isHrOrAdmin,
  onSchoolUpdated,
  onAttendanceRecorded,
}) => {
  const [now, setNow] = useState(() => new Date());
  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [punching, setPunching] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [config, setConfig] = useState<BiometricClockConfigResponse | null>(null);
  const [selectedEmpId, setSelectedEmpId] = useState(employees[0]?.id || '');
  const [workStartTime, setWorkStartTime] = useState(school.workStartTime || '07:30');
  const [lateGraceMinutes, setLateGraceMinutes] = useState<number>(Number(school.lateGraceMinutes ?? 15));
  const [expectedWorkDays, setExpectedWorkDays] = useState<number>(
    Number(school.expectedWorkDaysPerMonth ?? 22)
  );
  const [terminalEnabled, setTerminalEnabled] = useState<boolean>(
    school.biometricTerminalConfig?.enabled ?? true
  );
  const [terminalName, setTerminalName] = useState(
    school.biometricTerminalConfig?.terminalName || 'Main Staff Gate Terminal'
  );
  const [deviceType, setDeviceType] = useState(
    school.biometricTerminalConfig?.deviceType || 'ZKTeco / Hikvision / Generic REST Clock'
  );
  const [revealedKey, setRevealedKey] = useState('');
  const [showBioSetup, setShowBioSetup] = useState(false);
  const [localRecords, setLocalRecords] = useState<AttendanceRecord[]>([]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!selectedEmpId && employees[0]?.id) {
      setSelectedEmpId(employees[0].id);
    }
  }, [employees, selectedEmpId]);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchBiometricClockConfig(school.id);
      setConfig(res);
      setWorkStartTime(res.workStartTime || '07:30');
      setLateGraceMinutes(Number(res.lateGraceMinutes ?? 15));
      setExpectedWorkDays(Number(res.expectedWorkDaysPerMonth ?? 22));
      if (res.biometricTerminalConfig) {
        setTerminalEnabled(res.biometricTerminalConfig.enabled);
        setTerminalName(res.biometricTerminalConfig.terminalName || 'Main Staff Gate Terminal');
        setDeviceType(res.biometricTerminalConfig.deviceType || 'ZKTeco / Hikvision / Generic REST Clock');
      }
      if (res.myTodayRecord) {
        setLocalRecords((prev) => [
          res.myTodayRecord!,
          ...prev.filter((r) => r.id !== res.myTodayRecord!.id),
        ]);
      }
    } catch {
      // keep fallback school config if staff has limited read
    } finally {
      setLoading(false);
    }
  }, [school.id]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const todayStr = now.toISOString().slice(0, 10);
  const currentMonthStr = now.toISOString().slice(0, 7);

  const mergedStaffAttendance = useMemo(() => {
    const byId = new Map<string, AttendanceRecord>();
    attendance.filter((a) => a.type === 'staff').forEach((a) => byId.set(a.id, a));
    localRecords.filter((a) => a.type === 'staff').forEach((a) => byId.set(a.id, a));
    return Array.from(byId.values());
  }, [attendance, localRecords]);

  const todayStaffRecords = useMemo(
    () => mergedStaffAttendance.filter((a) => a.date === todayStr),
    [mergedStaffAttendance, todayStr]
  );

  const activeClockTargetEmpId = isHrOrAdmin
    ? selectedEmpId || config?.myEmployee?.id || employees[0]?.id || ''
    : config?.myEmployee?.id || '';

  const activeTargetRecord = todayStaffRecords.find((a) => a.targetId === activeClockTargetEmpId);

  const handleClockPunch = async (action: 'clock_in' | 'clock_out') => {
    setErrorMsg('');
    setNotice('');
    setPunching(true);
    try {
      const rec = await postStaffClockPunch({
        schoolId: school.id,
        employeeId: isHrOrAdmin ? activeClockTargetEmpId || undefined : undefined,
        action,
        clockSource: 'clock_timer',
      });
      setLocalRecords((prev) => [rec, ...prev.filter((r) => r.id !== rec.id)]);
      onAttendanceRecorded?.(rec);
      setNotice(
        `${rec.targetName} ${action === 'clock_in' ? 'clocked in' : 'clocked out'} at ${
          action === 'clock_in' ? rec.clockInTime : rec.clockOutTime
        } (${rec.status.toUpperCase()}) — synced directly to HR Attendance.`
      );
      await loadConfig();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to record clock punch.');
    } finally {
      setPunching(false);
    }
  };

  const handleSaveBioConfig = async (rotateKey: boolean) => {
    setErrorMsg('');
    setNotice('');
    setSavingConfig(true);
    try {
      const res = await saveBiometricClockConfig(school.id, {
        workStartTime,
        lateGraceMinutes,
        expectedWorkDaysPerMonth: expectedWorkDays,
        enabled: terminalEnabled,
        terminalName,
        deviceType,
        rotateKey,
      });
      if (res.school && onSchoolUpdated) {
        onSchoolUpdated(res.school);
      }
      if (res.generatedDeviceKey) {
        setRevealedKey(res.generatedDeviceKey);
      }
      setNotice(
        res.generatedDeviceKey
          ? 'Biometric terminal key generated! Copy it below into your office time clock device.'
          : 'Clock Timer rules and biometric terminal settings saved.'
      );
      await loadConfig();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save biometric configuration.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSimulateTerminalPunch = async () => {
    const targetEmp = employees.find((e) => e.id === activeClockTargetEmpId) || employees[0];
    if (!targetEmp) return;
    if (!revealedKey) {
      setErrorMsg(
        'Generate or rotate a Terminal Secret Key first (so the simulator can authenticate against the live biometric webhook).'
      );
      return;
    }
    setErrorMsg('');
    setNotice('');
    setTestingWebhook(true);
    try {
      const endpoint =
        config?.biometricTerminalConfig?.webhookEndpoint ||
        `${window.location.origin}/api/biometric/webhook/${encodeURIComponent(school.id)}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Key': revealedKey,
        },
        body: JSON.stringify({
          employeeCode: targetEmp.employeeCode,
          email: targetEmp.email,
          deviceId: terminalName || 'Gate Biometric Scanner',
          eventType: 'auto',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        record?: AttendanceRecord;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.record) {
        throw new Error(data.error || `Terminal webhook test failed (HTTP ${res.status}).`);
      }
      setLocalRecords((prev) => [data.record!, ...prev.filter((r) => r.id !== data.record!.id)]);
      onAttendanceRecorded?.(data.record);
      setNotice(
        `Biometric terminal test verified! ${data.record.targetName} recorded as ${data.record.status.toUpperCase()} at ${
          data.record.clockInTime
        } via ${data.record.deviceId || terminalName}.`
      );
      await loadConfig();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Terminal webhook test failed.');
    } finally {
      setTestingWebhook(false);
    }
  };

  const presentToday = todayStaffRecords.filter((a) => a.status === 'present').length;
  const lateToday = todayStaffRecords.filter((a) => a.status === 'late').length;

  return (
    <Card className="p-5 sm:p-6 space-y-5 border-t-2 border-t-[#1F4E79]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-md bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#1F4E79] dark:bg-sky-950/60 dark:text-sky-300">
            <Fingerprint className="h-3.5 w-3.5" /> Clock Timer &amp; Biometric Attendance Link
          </div>
          <h3 className="text-base font-bold text-slate-950 dark:text-white">
            Live Office Time Clock &amp; HR Attendance Sync
          </h3>
          <p className="text-xs text-slate-500">
            Every employee clock-in records straight into HR Attendance and automatically calculates{' '}
            <strong>Days Worked</strong> &amp; <strong>Days Late</strong> on monthly payslips.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-right dark:border-slate-800 dark:bg-slate-950/60">
            <div className="font-mono text-lg font-bold tracking-wider tabular-nums text-slate-950 dark:text-white">
              {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </div>
            <div className="text-[11px] text-slate-500">
              Start {workStartTime} · Grace {lateGraceMinutes}m · {expectedWorkDays}d/mo
            </div>
          </div>

          {isHrOrAdmin && (
            <Button
              size="sm"
              variant={showBioSetup ? 'primary' : 'outline'}
              onClick={() => setShowBioSetup((v) => !v)}
            >
              <Terminal className="h-3.5 w-3.5" />
              {showBioSetup ? 'Hide Terminal Setup' : 'Link Biometric Terminal'}
            </Button>
          )}
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Live Clock Timer Punch Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
        <div className="lg:col-span-5 space-y-1.5 text-xs">
          {isHrOrAdmin ? (
            <>
              <label className="block font-semibold text-slate-700 dark:text-slate-300">
                Staff Time Clock Terminal Kiosk (Select Staff Member)
              </label>
              <Select
                value={activeClockTargetEmpId}
                onChange={(e) => setSelectedEmpId(e.target.value)}
                className="h-9 text-xs"
              >
                {employees.length === 0 ? (
                  <option value="">No active staff registered yet</option>
                ) : (
                  employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.fullName} ({e.employeeCode}) · {e.roleTitle}
                    </option>
                  ))
                )}
              </Select>
            </>
          ) : (
            <div>
              <div className="font-semibold text-slate-900 dark:text-white">
                {config?.myEmployee?.fullName || 'My Shift Clock'}
              </div>
              <div className="text-slate-500">
                {config?.myEmployee
                  ? `${config.myEmployee.employeeCode} · ${config.myEmployee.roleTitle}`
                  : loading
                    ? 'Loading employee profile...'
                    : 'Employee record linked by official email'}
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-4 flex flex-wrap items-center gap-3 text-xs">
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[10px] text-slate-500 uppercase">Clock In</div>
            <div className="font-mono font-bold text-slate-950 dark:text-white tabular-nums">
              {activeTargetRecord?.clockInTime || '— : —'}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[10px] text-slate-500 uppercase">Clock Out</div>
            <div className="font-mono font-bold text-slate-950 dark:text-white tabular-nums">
              {activeTargetRecord?.clockOutTime || '— : —'}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[10px] text-slate-500 uppercase">Status</div>
            <div
              className={`font-semibold capitalize ${
                activeTargetRecord?.status === 'late'
                  ? 'text-amber-600 dark:text-amber-400'
                  : activeTargetRecord?.status === 'present'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-500'
              }`}
            >
              {activeTargetRecord?.status || 'Not clocked in'}
            </div>
          </div>
        </div>

        <div className="lg:col-span-3 flex flex-wrap justify-start lg:justify-end gap-2">
          <Button
            size="sm"
            disabled={punching || !activeClockTargetEmpId}
            onClick={() => handleClockPunch('clock_in')}
          >
            <LogIn className="h-3.5 w-3.5" />
            {punching ? 'Syncing...' : 'Clock In'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={punching || !activeClockTargetEmpId || !activeTargetRecord?.clockInTime}
            onClick={() => handleClockPunch('clock_out')}
          >
            <LogOut className="h-3.5 w-3.5" />
            Clock Out
          </Button>
        </div>
      </div>

      {/* HR & Admin Biometric Terminal Webhook Setup Drawer */}
      {isHrOrAdmin && showBioSetup && (
        <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-5 space-y-4 dark:border-sky-900/60 dark:bg-sky-950/20 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-slate-950 dark:text-white text-sm">
              <ShieldCheck className="h-4 w-4 text-[#1F4E79] dark:text-sky-400" />
              Office Time Clock &amp; Biometric Terminal Integration (ZKTeco / Hikvision / REST Push)
            </div>
            <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={terminalEnabled}
                onChange={(e) => setTerminalEnabled(e.target.checked)}
              />
              <span>Terminal Sync Active</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block font-medium mb-1">Work Start Time</label>
              <Input
                type="time"
                value={workStartTime}
                onChange={(e) => setWorkStartTime(e.target.value)}
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Late Grace (Mins)</label>
              <Input
                type="number"
                min={0}
                max={180}
                value={lateGraceMinutes}
                onChange={(e) => setLateGraceMinutes(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Work Days / Month</label>
              <Input
                type="number"
                min={1}
                max={31}
                value={expectedWorkDays}
                onChange={(e) => setExpectedWorkDays(Math.max(1, Number(e.target.value) || 22))}
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Terminal Name</label>
              <Input
                value={terminalName}
                onChange={(e) => setTerminalName(e.target.value)}
                placeholder="Main Gate Biometric"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Hardware / Protocol</label>
              <Select value={deviceType} onChange={(e) => setDeviceType(e.target.value)}>
                <option value="ZKTeco / Hikvision / Generic REST Clock">ZKTeco / Hikvision / REST</option>
                <option value="ZKTeco BioTime Push Webhook">ZKTeco BioTime Push</option>
                <option value="Hikvision ISAPI Attendance Bridge">Hikvision Attendance Bridge</option>
                <option value="Anviz CrossChex Cloud Webhook">Anviz CrossChex Webhook</option>
                <option value="Custom Office Card / RFID Reader">Office Card / RFID Reader</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block font-medium text-slate-700 dark:text-slate-300">
                Device Webhook Endpoint (POST JSON with header <code className="font-mono">X-Device-Key</code>)
              </label>
              <div className="flex gap-2">
                <Input
                  readOnly
                  value={
                    config?.biometricTerminalConfig?.webhookEndpoint ||
                    `${typeof window !== 'undefined' ? window.location.origin : ''}/api/biometric/webhook/${school.id}`
                  }
                  className="font-mono text-[11px] h-8 bg-white dark:bg-slate-900"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    navigator.clipboard?.writeText(
                      config?.biometricTerminalConfig?.webhookEndpoint ||
                        `${window.location.origin}/api/biometric/webhook/${school.id}`
                    )
                  }
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block font-medium text-slate-700 dark:text-slate-300">
                Terminal Secret Key{' '}
                {config?.biometricTerminalConfig?.keyPreview
                  ? `(Active: ${config.biometricTerminalConfig.keyPreview})`
                  : '(Not generated yet)'}
              </label>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="gold"
                  disabled={savingConfig}
                  onClick={() => handleSaveBioConfig(true)}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {config?.biometricTerminalConfig?.hasKey ? 'Rotate Device Key' : 'Generate Device Key'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={savingConfig}
                  onClick={() => handleSaveBioConfig(false)}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Save Rules
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={testingWebhook || employees.length === 0}
                  onClick={handleSimulateTerminalPunch}
                >
                  <Activity className="h-3.5 w-3.5" />
                  {testingWebhook ? 'Testing...' : 'Test Biometric Punch'}
                </Button>
              </div>
            </div>
          </div>

          {revealedKey && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 space-y-1.5">
              <div className="font-semibold">
                Copy Your Terminal Secret Key Now (hashed on server — shown only once):
              </div>
              <div className="flex items-center gap-2">
                <Input readOnly value={revealedKey} className="font-mono text-[11px] h-8 bg-white dark:bg-slate-900" />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => navigator.clipboard?.writeText(revealedKey)}
                >
                  <Copy className="h-3.5 w-3.5" /> Copy
                </Button>
              </div>
              <div className="font-mono text-[10px] text-slate-600 dark:text-slate-300">
                Sample JSON body: {`{"employeeCode":"${employees[0]?.employeeCode || 'STF-01'}","eventType":"auto"}`}
              </div>
            </div>
          )}

          {config?.biometricTerminalConfig?.lastSyncSummary && (
            <div className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <RefreshCw className="h-3 w-3 text-emerald-600" />
              Last terminal punch: <strong>{config.biometricTerminalConfig.lastSyncSummary}</strong>
            </div>
          )}
        </div>
      )}

      {/* Today's & Monthly HR Attendance Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="rounded-lg border border-slate-200 px-3.5 py-2.5 dark:border-slate-800 flex items-center justify-between">
          <span className="text-slate-500">Clocked In Today ({todayStr})</span>
          <span className="font-mono font-bold text-slate-950 dark:text-white tabular-nums">
            {todayStaffRecords.length} / {employees.length}
          </span>
        </div>
        <div className="rounded-lg border border-slate-200 px-3.5 py-2.5 dark:border-slate-800 flex items-center justify-between">
          <span className="text-slate-500">On Time vs Late Today</span>
          <span className="font-mono font-bold tabular-nums">
            <span className="text-emerald-700 dark:text-emerald-400">{presentToday} present</span>
            {' · '}
            <span className="text-amber-600 dark:text-amber-400">{lateToday} late</span>
          </span>
        </div>
        <div className="rounded-lg border border-slate-200 px-3.5 py-2.5 dark:border-slate-800 flex items-center justify-between">
          <span className="text-slate-500">Payroll Month Records ({currentMonthStr})</span>
          <span className="font-mono font-bold text-[#1F4E79] dark:text-sky-300 tabular-nums">
            {mergedStaffAttendance.filter((a) => a.date.startsWith(currentMonthStr)).length} punches
          </span>
        </div>
      </div>

      {todayStaffRecords.length > 0 && (
        <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
          {todayStaffRecords.slice(0, 8).map((rec) => (
            <div key={rec.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className="font-semibold text-slate-900 dark:text-white truncate">{rec.targetName}</span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {rec.clockSource === 'biometric_terminal'
                    ? rec.deviceId || 'Biometric Terminal'
                    : rec.clockSource === 'clock_timer'
                      ? 'Clock Timer'
                      : 'Manual'}
                </span>
              </div>
              <div className="flex items-center gap-3 font-mono tabular-nums">
                <span className="text-slate-600 dark:text-slate-300">
                  In: <strong>{rec.clockInTime || '—'}</strong>
                  {rec.clockOutTime ? ` · Out: ${rec.clockOutTime}` : ''}
                </span>
                <span
                  className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                    rec.status === 'late'
                      ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300'
                      : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-300'
                  }`}
                >
                  {rec.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
};
