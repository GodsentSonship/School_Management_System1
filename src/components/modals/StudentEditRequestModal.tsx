import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Send } from 'lucide-react';
import type { Student, StudentEditableFieldKey, StudentEditRequest } from '../../types/edugap';
import { submitStudentEditRequest } from '../../services/edugapService';
import { Button, Input, Modal, Select, Textarea } from '../ui/Primitives';

interface StudentEditRequestModalProps {
  open: boolean;
  schoolId: string;
  student: Student | null;
  className: string;
  onClose: () => void;
  onSubmitted?: (req: StudentEditRequest) => void;
}

export const STUDENT_FIELD_LABELS: Record<StudentEditableFieldKey, string> = {
  firstName: 'First Name',
  lastName: 'Last Name',
  gender: 'Gender',
  dateOfBirth: 'Date of Birth',
  classArm: 'Class Arm',
  boardingStatus: 'Boarding Status',
  guardianName: 'Guardian Name',
  guardianRelationship: 'Relationship',
  guardianPhone: 'Guardian Phone',
  guardianEmail: 'Guardian Email',
  emergencyContactPhone: 'Emergency Phone',
  address: 'Residential Address',
  medicalNotes: 'Medical / Allergy Notes',
};

export const StudentEditRequestModal: React.FC<StudentEditRequestModalProps> = ({
  open,
  schoolId,
  student,
  className,
  onClose,
  onSubmitted,
}) => {
  const [form, setForm] = useState<Record<StudentEditableFieldKey, string>>({
    firstName: '',
    lastName: '',
    gender: 'Male',
    dateOfBirth: '',
    classArm: '',
    boardingStatus: 'Day',
    guardianName: '',
    guardianRelationship: '',
    guardianPhone: '',
    guardianEmail: '',
    emergencyContactPhone: '',
    address: '',
    medicalNotes: '',
  });
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!student || !open) return;
    setForm({
      firstName: student.firstName || '',
      lastName: student.lastName || '',
      gender: student.gender || 'Male',
      dateOfBirth: student.dateOfBirth || '',
      classArm: student.classArm || '',
      boardingStatus: student.boardingStatus || 'Day',
      guardianName: student.guardianName || '',
      guardianRelationship: student.guardianRelationship || '',
      guardianPhone: student.guardianPhone || '',
      guardianEmail: student.guardianEmail || '',
      emergencyContactPhone: student.emergencyContactPhone || '',
      address: student.address || '',
      medicalNotes: student.medicalNotes || '',
    });
    setReason('');
    setError('');
    setDone(false);
  }, [student, open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!student) return;
    if (!reason.trim()) {
      setError('Please state a brief reason for this update so the HOD or Administrator can approve it.');
      return;
    }

    const proposedChanges: Partial<Pick<Student, StudentEditableFieldKey>> = {};
    (Object.keys(STUDENT_FIELD_LABELS) as StudentEditableFieldKey[]).forEach((key) => {
      const nextVal = (form[key] || '').trim();
      const prevVal = String(student[key] ?? '').trim();
      if (nextVal !== prevVal) {
        if (key === 'gender') {
          proposedChanges.gender = nextVal === 'Female' ? 'Female' : 'Male';
        } else if (key === 'boardingStatus') {
          proposedChanges.boardingStatus = nextVal === 'Boarding' ? 'Boarding' : 'Day';
        } else {
          proposedChanges[key] = nextVal;
        }
      }
    });

    if (Object.keys(proposedChanges).length === 0) {
      setError('Change at least one field before submitting for approval.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const req = await submitStudentEditRequest(schoolId, {
        studentId: student.id,
        proposedChanges,
        reason: reason.trim(),
      });
      setDone(true);
      onSubmitted?.(req);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit student edit request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open && Boolean(student)}
      onClose={() => !submitting && onClose()}
      title={student ? `Request Edit: ${student.firstName} ${student.lastName}` : 'Request Student Edit'}
      subtitle={
        student
          ? `${student.studentIdCode} · ${className} — Changes take effect after HOD or School Administrator approval`
          : ''
      }
    >
      {student && (
        done ? (
          <div className="space-y-4 text-xs">
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
              <div>
                <div className="font-bold text-sm">Edit Request Sent for Approval</div>
                <p className="mt-1 leading-relaxed">
                  Your proposed update for <strong>{student.firstName} {student.lastName}</strong> has been sent to your Head of Department and School Administrator. The student record will update automatically once approved.
                </p>
              </div>
            </div>
            <div className="flex justify-end">
              <Button onClick={onClose}>Done</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 text-xs max-h-[75vh] overflow-y-auto pr-1">
            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">First Name</label>
                <Input
                  value={form.firstName}
                  onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Last Name</label>
                <Input
                  value={form.lastName}
                  onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Gender</label>
                <Select
                  value={form.gender}
                  onChange={(e) => setForm({ ...form, gender: e.target.value })}
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                </Select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Date of Birth</label>
                <Input
                  type="date"
                  value={form.dateOfBirth}
                  onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Class Arm</label>
                <Input
                  value={form.classArm}
                  onChange={(e) => setForm({ ...form, classArm: e.target.value })}
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Boarding Status</label>
                <Select
                  value={form.boardingStatus}
                  onChange={(e) => setForm({ ...form, boardingStatus: e.target.value })}
                >
                  <option value="Day">Day</option>
                  <option value="Boarding">Boarding</option>
                </Select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Guardian Name</label>
                <Input
                  value={form.guardianName}
                  onChange={(e) => setForm({ ...form, guardianName: e.target.value })}
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Relationship</label>
                <Input
                  value={form.guardianRelationship}
                  onChange={(e) => setForm({ ...form, guardianRelationship: e.target.value })}
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Guardian Phone</label>
                <Input
                  value={form.guardianPhone}
                  onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })}
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Emergency Phone</label>
                <Input
                  value={form.emergencyContactPhone}
                  onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Guardian Email</label>
                <Input
                  type="email"
                  value={form.guardianEmail}
                  onChange={(e) => setForm({ ...form, guardianEmail: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Residential Address</label>
                <Input
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Medical / Allergy Notes</label>
                <Textarea
                  rows={2}
                  value={form.medicalNotes}
                  onChange={(e) => setForm({ ...form, medicalNotes: e.target.value })}
                />
              </div>
            </div>

            <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
              <label className="block font-semibold text-slate-900 dark:text-white mb-1">
                Reason for Update *
              </label>
              <Textarea
                rows={2}
                required
                placeholder="e.g. Parent provided a new active phone number and updated medical allergy note."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                <Send className="h-3.5 w-3.5" />
                {submitting ? 'Submitting...' : 'Submit for Approval'}
              </Button>
            </div>
          </form>
        )
      )}
    </Modal>
  );
};
