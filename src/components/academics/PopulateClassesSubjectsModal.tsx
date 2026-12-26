import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  GraduationCap,
  Layers,
  Loader2,
  Mail,
  MessageSquare,
  Phone,
  School as SchoolIcon,
  Send,
  Sparkles,
  UserCheck,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AcademicDepartmentConfig,
  ClassRoom,
  Employee,
  School,
  Subject,
} from '../../types/edugap';
import {
  EDUCATION_TRACK_TEMPLATES,
  getSuggestedTrackForSchoolType,
  type EducationTrackId,
  type EducationTrackTemplate,
  type TemplateGroupDef,
} from '../../data/educationTemplates';
import {
  createPortalInvite,
  createTenantRecord,
  logAuditEvent,
  saveSchoolDepartments,
  updateTenantRecord,
} from '../../services/edugapService';
import { Button, Card, Input, Select } from '../ui/Primitives';

interface PopulateClassesSubjectsModalProps {
  open: boolean;
  onClose: () => void;
  school: School;
  existingClasses: ClassRoom[];
  existingSubjects: Subject[];
  employees: Employee[];
  actorUid: string;
  actorEmail: string;
  onSchoolUpdated?: (school: School) => void;
  onEmployeeCreated?: (employee: Employee) => void;
  onGoToDepartments?: () => void;
  onGoToClasses?: () => void;
}

interface PopulateSummary {
  trackTitle: string;
  classesCreated: number;
  classesSkipped: number;
  classesUpdated: number;
  subjectsCreated: number;
  subjectsLinked: number;
  subjectsSkipped: number;
  departmentsCount: number;
  headsAssigned: number;
  warnings: string[];
}

interface HodDraft {
  departmentId: string;
  departmentName: string;
  selectedEmployeeId: string; // '' means add new staff member
  fullName: string;
  email: string;
  phone: string;
}

interface HodInviteOutcome {
  departmentName: string;
  fullName: string;
  email: string;
  phone: string;
  smsStatus: 'delivered' | 'queued' | 'requires_credentials' | 'failed' | 'skipped' | 'error';
  smsDetail?: string;
  signupUrl?: string;
  temporaryPassword?: string;
}

const TRACK_ICONS: Record<EducationTrackId, React.ReactNode> = {
  basic_full: <SchoolIcon className="h-5 w-5" />,
  preschool_only: <Sparkles className="h-5 w-5" />,
  preschool_primary: <Layers className="h-5 w-5" />,
  jhs_only: <BookOpen className="h-5 w-5" />,
  secondary: <GraduationCap className="h-5 w-5" />,
  tertiary: <Building2 className="h-5 w-5" />,
  tvet: <Wrench className="h-5 w-5" />,
};

async function runInChunks<T>(
  items: T[],
  chunkSize: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize);
    await Promise.all(chunk.map(worker));
  }
}

export const PopulateClassesSubjectsModal: React.FC<PopulateClassesSubjectsModalProps> = ({
  open,
  onClose,
  school,
  existingClasses,
  existingSubjects,
  employees,
  actorUid,
  actorEmail,
  onSchoolUpdated,
  onEmployeeCreated,
  onGoToDepartments,
  onGoToClasses,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedTrackId, setSelectedTrackId] = useState<EducationTrackId>(() =>
    getSuggestedTrackForSchoolType(school.schoolType)
  );
  const [selectedGroupIds, setSelectedGroupIds] = useState<Set<string>>(new Set());
  const [deselectedClassKeys, setDeselectedClassKeys] = useState<Set<string>>(new Set());
  const [deselectedSubjectKeys, setDeselectedSubjectKeys] = useState<Set<string>>(new Set());
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(null);
  const [armsInput, setArmsInput] = useState('A');
  const [replaceDepartments, setReplaceDepartments] = useState<boolean>(existingClasses.length === 0);
  const [populating, setPopulating] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<PopulateSummary | null>(null);

  // Step 3: Departmental Heads assignment + SMS invite state
  const [populatedDepartments, setPopulatedDepartments] = useState<AcademicDepartmentConfig[]>([]);
  const [hodDrafts, setHodDrafts] = useState<Record<string, HodDraft>>({});
  const [sendingHods, setSendingHods] = useState(false);
  const [hodProgressText, setHodProgressText] = useState('');
  const [hodOutcomes, setHodOutcomes] = useState<HodInviteOutcome[]>([]);
  const [copiedKey, setCopiedKey] = useState('');
  const wasOpenRef = useRef(false);

  const activeEmployees = useMemo(() => {
    const active = employees.filter((e) => e.status !== 'terminated');
    return [...active].sort((a, b) => {
      const aTeach =
        a.category === 'Teaching' || /teacher|head|lecturer|tutor|instructor/i.test(a.roleTitle) ? 0 : 1;
      const bTeach =
        b.category === 'Teaching' || /teacher|head|lecturer|tutor|instructor/i.test(b.roleTitle) ? 0 : 1;
      if (aTeach !== bTeach) return aTeach - bTeach;
      return a.fullName.localeCompare(b.fullName);
    });
  }, [employees]);

  const selectedTrack: EducationTrackTemplate = useMemo(
    () => EDUCATION_TRACK_TEMPLATES.find((t) => t.id === selectedTrackId) || EDUCATION_TRACK_TEMPLATES[0],
    [selectedTrackId]
  );

  // Reset modal state ONLY when transitioning from closed -> open.
  // Otherwise live Supabase updates (existingClasses.length / academicDepartments)
  // while populating would reset step back to 1 and wipe the Departmental Heads / summary screens.
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    const suggested = getSuggestedTrackForSchoolType(school.schoolType);
    const tpl = EDUCATION_TRACK_TEMPLATES.find((t) => t.id === suggested) || EDUCATION_TRACK_TEMPLATES[0];
    setStep(1);
    setSelectedTrackId(suggested);
    setSelectedGroupIds(new Set(tpl.groups.map((g) => g.id)));
    setDeselectedClassKeys(new Set());
    setDeselectedSubjectKeys(new Set());
    setExpandedGroupId(tpl.groups[0]?.id || null);
    setArmsInput(
      suggested === 'basic_full' || suggested === 'preschool_primary' || suggested === 'secondary'
        ? 'A, B'
        : 'A'
    );
    setReplaceDepartments(existingClasses.length === 0);
    setError('');
    setProgressText('');
    setSummary(null);
    setPopulatedDepartments([]);
    setHodDrafts({});
    setSendingHods(false);
    setHodProgressText('');
    setHodOutcomes([]);
    setCopiedKey('');
  }, [open, school.schoolType, existingClasses.length]);

  if (!open) return null;

  const handleSelectTrack = (trackId: EducationTrackId) => {
    const tpl = EDUCATION_TRACK_TEMPLATES.find((t) => t.id === trackId);
    if (!tpl) return;
    setSelectedTrackId(trackId);
    setSelectedGroupIds(new Set(tpl.groups.map((g) => g.id)));
    setDeselectedClassKeys(new Set());
    setDeselectedSubjectKeys(new Set());
    setExpandedGroupId(tpl.groups[0]?.id || null);
    setArmsInput(
      trackId === 'basic_full' || trackId === 'preschool_primary' || trackId === 'secondary'
        ? 'A, B'
        : 'A'
    );
  };

  const toggleGroup = (groupId: string) => {
    setSelectedGroupIds((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const toggleClass = (groupId: string, className: string) => {
    const key = `${groupId}::${className}`;
    setDeselectedClassKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSubject = (groupId: string, code: string, name: string) => {
    const key = `${groupId}::${code}::${name}`;
    setDeselectedSubjectKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectedGroups: TemplateGroupDef[] = selectedTrack.groups.filter((g) =>
    selectedGroupIds.has(g.id)
  );

  const previewCounts = (() => {
    let classesCount = 0;
    const uniqueSubKeys = new Set<string>();
    selectedGroups.forEach((g) => {
      g.classes.forEach((c) => {
        if (!deselectedClassKeys.has(`${g.id}::${c.name}`)) classesCount += 1;
      });
      g.subjects.forEach((s) => {
        if (!deselectedSubjectKeys.has(`${g.id}::${s.code}::${s.name}`)) {
          uniqueSubKeys.add(s.code.trim().toUpperCase());
        }
      });
    });
    return {
      groupsCount: selectedGroups.length,
      classesCount,
      subjectsCount: uniqueSubKeys.size,
    };
  })();

  const handleCopyText = (key: string, value: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? '' : curr));
    }, 1800);
  };

  const handlePopulate = async () => {
    if (selectedGroups.length === 0) {
      setError(`Please select at least one ${selectedTrack.groupLabel.toLowerCase()}.`);
      return;
    }

    const parsedArms = armsInput
      .split(/[,;|]/)
      .map((a) => a.trim())
      .filter(Boolean);
    const defaultArms = parsedArms.length > 0 ? parsedArms : ['A'];

    setPopulating(true);
    setError('');
    setProgressText('Preparing classes, subjects, and departments...');

    const warnings: string[] = [];

    try {
      const existingClassByName = new Map<string, ClassRoom>();
      existingClasses.forEach((c) => {
        existingClassByName.set(c.name.trim().toLowerCase(), c);
      });

      // Match existing subjects by exact code first, OR by department+name.
      // Never match solely by name across departments, because LP-ENG, UP-ENG,
      // JHS-ENG (all named "English Language") and SHS electives must stay distinct.
      const existingSubjectByCode = new Map<
        string,
        { id: string; department: string; classIds: Set<string> }
      >();
      const existingSubjectByDeptName = new Map<
        string,
        { id: string; department: string; classIds: Set<string> }
      >();
      existingSubjects.forEach((s) => {
        const entry = {
          id: s.id,
          department: (s.department || '').trim(),
          classIds: new Set((s.classIds || []).filter(Boolean)),
        };
        const codeKey = (s.code || '').trim().toUpperCase();
        if (codeKey) existingSubjectByCode.set(codeKey, entry);
        const deptNameKey = `${(s.department || '').trim().toLowerCase()}::${(s.name || '').trim().toLowerCase()}`;
        if (s.name) existingSubjectByDeptName.set(deptNameKey, entry);
      });

      let classesCreated = 0;
      let classesSkipped = 0;
      let classesUpdated = 0;
      let subjectsCreated = 0;
      let subjectsLinked = 0;
      let subjectsSkipped = 0;

      const createdClassIdsByGroup = new Map<string, string[]>();

      // 1. Collect classes to create or backfill department on existing classes
      const classTasks: {
        group: TemplateGroupDef;
        clsDef: TemplateGroupDef['classes'][number];
        key: string;
        existing?: ClassRoom;
      }[] = [];

      for (const group of selectedGroups) {
        createdClassIdsByGroup.set(group.id, []);
        for (const clsDef of group.classes) {
          if (deselectedClassKeys.has(`${group.id}::${clsDef.name}`)) continue;
          const key = clsDef.name.trim().toLowerCase();
          const existing = existingClassByName.get(key);
          classTasks.push({ group, clsDef, key, existing });
        }
      }

      let processedClasses = 0;
      const totalClasses = classTasks.length;

      await runInChunks(classTasks, 5, async (task) => {
        const { group, clsDef, key, existing } = task;
        if (existing) {
          createdClassIdsByGroup.get(group.id)?.push(existing.id);
          if (!existing.department || !existing.department.trim()) {
            try {
              await updateTenantRecord(school.id, 'classes', existing.id, {
                department: group.name,
              });
              classesUpdated += 1;
            } catch (err) {
              warnings.push(
                `Could not update department on ${existing.name}: ${err instanceof Error ? err.message : 'Unknown error'}`
              );
              classesSkipped += 1;
            }
          } else {
            classesSkipped += 1;
          }
          processedClasses += 1;
          return;
        }

        try {
          const newId = await createTenantRecord(school.id, 'classes', {
            name: clsDef.name,
            department: group.name,
            levelOrder: clsDef.levelOrder,
            arms: defaultArms,
            capacity: clsDef.capacity,
          });
          createdClassIdsByGroup.get(group.id)?.push(newId);
          existingClassByName.set(key, {
            id: newId,
            schoolId: school.id,
            name: clsDef.name,
            department: group.name,
            levelOrder: clsDef.levelOrder,
            arms: defaultArms,
            capacity: clsDef.capacity,
          });
          classesCreated += 1;
        } catch (err) {
          warnings.push(
            `Could not create class ${clsDef.name}: ${err instanceof Error ? err.message : 'Unknown error'}`
          );
        } finally {
          processedClasses += 1;
          setProgressText(`Setting up classes (${processedClasses}/${totalClasses})...`);
        }
      });

      // 2. Build subject plan deduplicated strictly by code
      const subjectPlan = new Map<
        string,
        {
          code: string;
          name: string;
          department: string;
          isCore: boolean;
          classIds: Set<string>;
        }
      >();

      for (const group of selectedGroups) {
        const gClassIds = createdClassIdsByGroup.get(group.id) || [];
        for (const subDef of group.subjects) {
          if (deselectedSubjectKeys.has(`${group.id}::${subDef.code}::${subDef.name}`)) continue;
          const codeKey = subDef.code.trim().toUpperCase();
          const existingPlan = subjectPlan.get(codeKey);
          if (existingPlan) {
            gClassIds.forEach((cid) => existingPlan.classIds.add(cid));
          } else {
            subjectPlan.set(codeKey, {
              code: codeKey,
              name: subDef.name,
              department: group.name,
              isCore: subDef.isCore,
              classIds: new Set(gClassIds),
            });
          }
        }
      }

      const subjectList = Array.from(subjectPlan.values());
      let processedSubjects = 0;

      await runInChunks(subjectList, 6, async (sub) => {
        const targetClassIds = Array.from(sub.classIds);
        const deptNameKey = `${sub.department.trim().toLowerCase()}::${sub.name.trim().toLowerCase()}`;
        const existingEntry =
          existingSubjectByCode.get(sub.code) || existingSubjectByDeptName.get(deptNameKey);

        try {
          if (existingEntry) {
            const prevSize = existingEntry.classIds.size;
            targetClassIds.forEach((cid) => existingEntry.classIds.add(cid));
            const needsDeptBackfill = !existingEntry.department;
            if (existingEntry.classIds.size > prevSize || needsDeptBackfill) {
              await updateTenantRecord(school.id, 'subjects', existingEntry.id, {
                classIds: Array.from(existingEntry.classIds),
                ...(needsDeptBackfill ? { department: sub.department } : {}),
              });
              existingEntry.department = existingEntry.department || sub.department;
              subjectsLinked += 1;
            } else {
              subjectsSkipped += 1;
            }
          } else {
            const newSubId = await createTenantRecord(school.id, 'subjects', {
              code: sub.code,
              name: sub.name,
              department: sub.department,
              isCore: sub.isCore,
              classIds: targetClassIds,
            });
            const newEntry = {
              id: newSubId,
              department: sub.department,
              classIds: new Set(targetClassIds),
            };
            existingSubjectByCode.set(sub.code, newEntry);
            existingSubjectByDeptName.set(deptNameKey, newEntry);
            subjectsCreated += 1;
          }
        } catch (err) {
          warnings.push(
            `Could not save subject ${sub.name} (${sub.code}): ${err instanceof Error ? err.message : 'Unknown error'}`
          );
        } finally {
          processedSubjects += 1;
          setProgressText(`Setting up subjects (${processedSubjects}/${subjectList.length})...`);
        }
      });

      // 3. Save academic departments
      setProgressText('Saving academic departments...');
      const baseDepts: AcademicDepartmentConfig[] = replaceDepartments
        ? []
        : [...(school.academicDepartments || [])];

      const deptByName = new Map<string, AcademicDepartmentConfig>();
      baseDepts.forEach((d) => {
        const k = d.name.trim().toLowerCase();
        if (k) deptByName.set(k, { ...d });
      });

      selectedGroups.forEach((group, idx) => {
        const key = group.name.trim().toLowerCase();
        const prev = deptByName.get(key);
        deptByName.set(key, {
          id: prev?.id || `dept_${group.shortCode.toLowerCase()}_${idx + 1}`,
          name: group.name,
          shortCode: prev?.shortCode || group.shortCode,
          description: prev?.description || group.description,
          ...(prev?.headEmployeeId ? { headEmployeeId: prev.headEmployeeId } : {}),
          ...(prev?.headName ? { headName: prev.headName } : {}),
          ...(prev?.headEmail ? { headEmail: prev.headEmail } : {}),
          ...(prev?.headPhone ? { headPhone: prev.headPhone } : {}),
          order: prev?.order ?? deptByName.size + 1,
        });
      });

      const finalDepts = Array.from(deptByName.values())
        .sort((a, b) => a.order - b.order)
        .map((d, idx) => ({ ...d, order: idx + 1 }));

      try {
        const savedDeptRes = await saveSchoolDepartments(school.id, finalDepts);
        if (savedDeptRes.school) {
          onSchoolUpdated?.(savedDeptRes.school);
        }
      } catch (err) {
        warnings.push(
          `Departments could not be saved: ${err instanceof Error ? err.message : 'Unknown error'}`
        );
      }

      try {
        await logAuditEvent(
          school.id,
          actorUid,
          actorEmail,
          'CURRICULUM_POPULATED',
          'schools',
          school.id,
          `Populated ${selectedTrack.title}: ${classesCreated} classes created, ${subjectsCreated} subjects created, ${subjectsLinked} linked, ${finalDepts.length} departments saved`
        );
      } catch {
        // Non-blocking audit log
      }

      // Prepare Step 3 Departmental Heads form pre-filled with any existing head details
      const initialDrafts: Record<string, HodDraft> = {};
      finalDepts.forEach((d) => {
        const matchedEmp =
          (d.headEmployeeId && employees.find((e) => e.id === d.headEmployeeId)) ||
          (d.headEmail &&
            employees.find((e) => e.email.trim().toLowerCase() === d.headEmail!.trim().toLowerCase())) ||
          undefined;
        initialDrafts[d.id] = {
          departmentId: d.id,
          departmentName: d.name,
          selectedEmployeeId: matchedEmp?.id || d.headEmployeeId || '',
          fullName: matchedEmp?.fullName || d.headName || '',
          email: matchedEmp?.email || d.headEmail || '',
          phone: matchedEmp?.phone || d.headPhone || '',
        };
      });

      const existingHeadsCount = finalDepts.filter((d) => d.headEmployeeId || d.headName).length;

      setPopulatedDepartments(finalDepts);
      setHodDrafts(initialDrafts);
      setSummary({
        trackTitle: selectedTrack.title,
        classesCreated,
        classesSkipped,
        classesUpdated,
        subjectsCreated,
        subjectsLinked,
        subjectsSkipped,
        departmentsCount: finalDepts.length,
        headsAssigned: existingHeadsCount,
        warnings,
      });

      // Automatically navigate straight to Step 3: Departmental Heads
      setStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to populate classes and subjects.');
    } finally {
      setPopulating(false);
      setProgressText('');
    }
  };

  const handleSelectHodEmployee = (deptId: string, employeeId: string) => {
    const emp = employeeId ? employees.find((e) => e.id === employeeId) : undefined;
    setHodDrafts((prev) => {
      const current = prev[deptId];
      if (!current) return prev;
      return {
        ...prev,
        [deptId]: {
          ...current,
          selectedEmployeeId: employeeId,
          fullName: emp ? emp.fullName : '',
          email: emp ? emp.email : '',
          phone: emp ? emp.phone : '',
        },
      };
    });
  };

  const handleUpdateHodField = (
    deptId: string,
    field: 'fullName' | 'email' | 'phone',
    value: string
  ) => {
    setHodDrafts((prev) => {
      const current = prev[deptId];
      if (!current) return prev;
      return {
        ...prev,
        [deptId]: {
          ...current,
          [field]: value,
        },
      };
    });
  };

  const filledHodEntries = populatedDepartments
    .map((dept) => hodDrafts[dept.id])
    .filter(
      (d): d is HodDraft =>
        Boolean(d) && Boolean(d.fullName.trim() || d.email.trim() || d.phone.trim())
    );

  const handleSubmitDepartmentHeads = async () => {
    setError('');
    if (filledHodEntries.length === 0) {
      setError(
        'Please fill in details for at least one Departmental Head, or click "Skip for Now" to finish.'
      );
      return;
    }

    // Validate every partially-filled row has name, valid email, and phone
    for (const draft of filledHodEntries) {
      const cleanName = draft.fullName.trim();
      const cleanEmail = draft.email.trim().toLowerCase();
      const cleanPhone = draft.phone.trim();
      if (!cleanName) {
        setError(`Enter the full name of the Departmental Head for ${draft.departmentName}.`);
        return;
      }
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setError(`Enter a valid email address for ${cleanName} (${draft.departmentName}).`);
        return;
      }
      const digits = cleanPhone.replace(/\D+/g, '');
      if (digits.length < 9 || digits.length > 15) {
        setError(
          `Enter a valid phone number for ${cleanName} (${draft.departmentName}) so they can receive their login SMS.`
        );
        return;
      }
    }

    setSendingHods(true);
    setHodProgressText('Saving Departmental Heads and sending login SMS invitations...');

    const updatedDepts: AcademicDepartmentConfig[] = populatedDepartments.map((d) => ({ ...d }));
    const outcomes: HodInviteOutcome[] = [];
    const warnings: string[] = [...(summary?.warnings || [])];
    const localEmployeesByEmail = new Map<string, Employee>();
    employees.forEach((e) => {
      if (e.email) localEmployeesByEmail.set(e.email.trim().toLowerCase(), e);
    });

    try {
      for (let i = 0; i < filledHodEntries.length; i += 1) {
        const draft = filledHodEntries[i];
        const cleanName = draft.fullName.trim();
        const cleanEmail = draft.email.trim().toLowerCase();
        const cleanPhone = draft.phone.trim();

        setHodProgressText(
          `Setting up ${cleanName} (${draft.departmentName}) & sending SMS (${i + 1}/${filledHodEntries.length})...`
        );

        let employeeRecord: Employee | undefined =
          (draft.selectedEmployeeId
            ? employees.find((e) => e.id === draft.selectedEmployeeId)
            : undefined) || localEmployeesByEmail.get(cleanEmail);

        let employeeId = employeeRecord?.id || '';

        try {
          if (employeeRecord) {
            // Update contact details and ensure role/department reflect Departmental Head appointment
            await updateTenantRecord(school.id, 'employees', employeeRecord.id, {
              fullName: cleanName,
              email: cleanEmail,
              phone: cleanPhone,
              department: draft.departmentName,
              roleTitle: employeeRecord.roleTitle || 'Departmental Head',
              status: 'active',
            });
          } else {
            // Create a new employee record for the appointed Departmental Head
            const newCode = `HOD-${String(Date.now()).slice(-4)}${i + 1}`;
            const todayIso = new Date().toISOString().slice(0, 10);
            const newEmpPayload: Omit<Employee, 'id'> = {
              schoolId: school.id,
              employeeCode: newCode,
              fullName: cleanName,
              email: cleanEmail,
              phone: cleanPhone,
              category: 'Teaching',
              roleTitle: 'Departmental Head',
              department: draft.departmentName,
              qualification: '',
              contractType: 'Full-Time',
              hireDate: todayIso,
              basicSalary: 0,
              allowances: 0,
              deductions: 0,
              paymentMethod: 'Bank Transfer',
              accountDetails: '',
              subjectIds: [],
              status: 'active',
              leaveBalanceDays: 0,
            };
            employeeId = await createTenantRecord(school.id, 'employees', newEmpPayload);
            employeeRecord = { id: employeeId, ...newEmpPayload };
            localEmployeesByEmail.set(cleanEmail, employeeRecord);
            onEmployeeCreated?.(employeeRecord);
          }
        } catch (empErr) {
          warnings.push(
            `Employee record warning for ${cleanName} (${draft.departmentName}): ${empErr instanceof Error ? empErr.message : 'Could not save employee record'}`
          );
        }

        // Update matching department entry with head details
        const deptIdx = updatedDepts.findIndex((d) => d.id === draft.departmentId);
        if (deptIdx >= 0) {
          updatedDepts[deptIdx] = {
            ...updatedDepts[deptIdx],
            headEmployeeId: employeeId || updatedDepts[deptIdx].headEmployeeId,
            headName: cleanName,
            headEmail: cleanEmail,
            headPhone: cleanPhone,
          };
        }

        // Provision account with temp password & send SMS with login link + academic timetable notice
        try {
          const inviteRes = await createPortalInvite({
            school,
            role: 'Departmental Head',
            departmentName: draft.departmentName,
            targetName: cleanName,
            targetEmail: cleanEmail,
            targetPhone: cleanPhone,
            employeeId: employeeId || undefined,
            createdByUid: actorUid,
            sendSms: true,
          });
          const smsStatus = inviteRes.smsResult?.status || 'skipped';
          outcomes.push({
            departmentName: draft.departmentName,
            fullName: cleanName,
            email: cleanEmail,
            phone: cleanPhone,
            smsStatus,
            smsDetail: inviteRes.smsResult?.error || inviteRes.smsResult?.detail,
            signupUrl: inviteRes.signupUrl,
            temporaryPassword: inviteRes.temporaryPassword,
          });
        } catch (invErr) {
          const errMsg =
            invErr instanceof Error ? invErr.message : 'Failed to create login invite / send SMS.';
          warnings.push(`Login SMS failed for ${cleanName} (${draft.departmentName}): ${errMsg}`);
          outcomes.push({
            departmentName: draft.departmentName,
            fullName: cleanName,
            email: cleanEmail,
            phone: cleanPhone,
            smsStatus: 'error',
            smsDetail: errMsg,
          });
        }
      }

      // Persist updated departments with assigned Departmental Heads
      try {
        const savedDeptRes = await saveSchoolDepartments(school.id, updatedDepts);
        if (savedDeptRes.school) {
          onSchoolUpdated?.(savedDeptRes.school);
        }
      } catch (err) {
        warnings.push(
          `Could not persist Departmental Head assignments: ${err instanceof Error ? err.message : 'Unknown error'}`
        );
      }

      try {
        await logAuditEvent(
          school.id,
          actorUid,
          actorEmail,
          'DEPARTMENT_HEADS_ASSIGNED',
          'schools',
          school.id,
          `Assigned ${filledHodEntries.length} Departmental Head(s) and dispatched login/timetable SMS invitations.`
        );
      } catch {
        // Non-blocking audit log
      }

      const assignedCount = updatedDepts.filter((d) => d.headEmployeeId || d.headName).length;
      setPopulatedDepartments(updatedDepts);
      setHodOutcomes(outcomes);
      setSummary((prev) =>
        prev
          ? {
              ...prev,
              headsAssigned: assignedCount,
              warnings,
            }
          : null
      );
      setStep(4);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save Departmental Heads and send SMS.'
      );
    } finally {
      setSendingHods(false);
      setHodProgressText('');
    }
  };

  const smsDeliveredCount = hodOutcomes.filter((o) => o.smsStatus === 'delivered').length;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-50 dark:bg-[#0d070c] overflow-hidden">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-8 py-4 dark:border-white/10 dark:bg-[#160d15] shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-900 text-white dark:bg-emerald-700 shrink-0">
            <Layers className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white truncate">
              Populate Classes &amp; Subjects
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {school.name} · Set up classes, subjects, and Departmental Heads with SMS login invites
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Stepper indicator */}
          <div className="hidden lg:flex items-center gap-2 text-xs font-medium">
            {[
              { n: 1, label: 'Choose Level' },
              { n: 2, label: 'Classes & Subjects' },
              { n: 3, label: 'Departmental Heads' },
              { n: 4, label: 'Complete' },
            ].map((item, idx) => (
              <React.Fragment key={item.n}>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 whitespace-nowrap ${
                    step === item.n
                      ? 'bg-emerald-900 text-white dark:bg-emerald-700'
                      : step > item.n
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {step > item.n ? <Check className="h-3 w-3" /> : <span>{item.n}.</span>}
                  {item.label}
                </span>
                {idx < 3 && <span className="text-slate-300 dark:text-slate-700">/</span>}
              </React.Fragment>
            ))}
          </div>

          <button
            type="button"
            disabled={populating || sendingHods}
            onClick={onClose}
            aria-label="Close Populate Classes and Subjects"
            className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
        <div className="mx-auto max-w-6xl space-y-6">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* STEP 1: Choose Education Level / Configuration */}
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h3 className="font-display text-xl font-bold text-slate-950 dark:text-white">
                  Which education setup does your school run?
                </h3>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Select a template below. Next you will pick classes and subjects, then assign Departmental Heads who will automatically receive their login SMS and timetable instructions.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {EDUCATION_TRACK_TEMPLATES.map((tpl) => {
                  const isSelected = selectedTrackId === tpl.id;
                  const totalClasses = tpl.groups.reduce((s, g) => s + g.classes.length, 0);
                  const uniqueSubjects = new Set(
                    tpl.groups.flatMap((g) => g.subjects.map((sub) => sub.code))
                  ).size;

                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleSelectTrack(tpl.id)}
                      className={`group text-left rounded-2xl border-2 p-5 transition-all cursor-pointer flex flex-col justify-between gap-4 ${
                        isSelected
                          ? 'border-emerald-800 bg-emerald-50/70 shadow-md dark:border-emerald-500 dark:bg-emerald-950/25'
                          : 'border-slate-200 bg-white hover:border-emerald-400 dark:border-white/10 dark:bg-[#190f18] dark:hover:border-emerald-700'
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div
                            className={`flex h-10 w-10 items-center justify-center rounded-xl shrink-0 ${
                              isSelected
                                ? 'bg-emerald-900 text-white dark:bg-emerald-600'
                                : 'bg-slate-100 text-slate-700 group-hover:bg-emerald-100 group-hover:text-emerald-900 dark:bg-white/10 dark:text-slate-200'
                            }`}
                          >
                            {TRACK_ICONS[tpl.id]}
                          </div>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-white/10 dark:text-slate-300">
                            {tpl.badge}
                          </span>
                        </div>
                        <div>
                          <div className="font-display text-base font-bold text-slate-950 dark:text-white flex items-center gap-2">
                            {tpl.title}
                            {isSelected && (
                              <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                            )}
                          </div>
                          <p className="mt-0.5 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                            {tpl.subtitle}
                          </p>
                          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                            {tpl.description}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 border-t border-slate-200/80 pt-3 text-[11px] font-semibold text-slate-600 dark:border-white/10 dark:text-slate-400">
                        <span>
                          {tpl.groups.length} {tpl.groupLabel}
                          {tpl.groups.length === 1 ? '' : 's'}
                        </span>
                        <span>·</span>
                        <span>{totalClasses} classes</span>
                        <span>·</span>
                        <span>{uniqueSubjects} subjects</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* STEP 2: Customize Groups, Classes & Subjects */}
          {step === 2 && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h3 className="font-display text-xl font-bold text-slate-950 dark:text-white">
                    {selectedTrack.title} — Select {selectedTrack.groupLabel}s &amp; Subjects
                  </h3>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                    Uncheck any {selectedTrack.groupLabel.toLowerCase()}, class, or subject you do not offer. After adding them, you will be taken straight to enter your Departmental Heads.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setSelectedGroupIds(new Set(selectedTrack.groups.map((g) => g.id)))}
                  >
                    Select All
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setSelectedGroupIds(new Set())}
                  >
                    Clear All
                  </Button>
                </div>
              </div>

              {/* Options Bar */}
              <Card className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
                    <span>Default Class Arms / Streams:</span>
                    <Input
                      className="h-8 w-28 text-xs"
                      value={armsInput}
                      onChange={(e) => setArmsInput(e.target.value)}
                      placeholder="A, B"
                    />
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      className="rounded border-slate-300 text-emerald-800 focus:ring-emerald-700"
                      checked={replaceDepartments}
                      onChange={(e) => setReplaceDepartments(e.target.checked)}
                    />
                    <span>
                      Set school departments strictly to the selected {selectedTrack.groupLabel.toLowerCase()}s
                    </span>
                  </label>
                </div>

                <div className="flex items-center gap-3 text-xs font-semibold text-emerald-900 dark:text-emerald-300">
                  <span>
                    {previewCounts.groupsCount} {selectedTrack.groupLabel}
                    {previewCounts.groupsCount === 1 ? '' : 's'}
                  </span>
                  <span>·</span>
                  <span>{previewCounts.classesCount} classes</span>
                  <span>·</span>
                  <span>{previewCounts.subjectsCount} unique subjects</span>
                </div>
              </Card>

              {/* Group Accordions */}
              <div className="space-y-3">
                {selectedTrack.groups.map((group) => {
                  const isChecked = selectedGroupIds.has(group.id);
                  const isExpanded = expandedGroupId === group.id;
                  const activeClassesCount = group.classes.filter(
                    (c) => !deselectedClassKeys.has(`${group.id}::${c.name}`)
                  ).length;
                  const activeSubjectsCount = group.subjects.filter(
                    (s) => !deselectedSubjectKeys.has(`${group.id}::${s.code}::${s.name}`)
                  ).length;

                  return (
                    <Card
                      key={group.id}
                      className={`overflow-hidden transition-all ${
                        isChecked
                          ? 'border-emerald-300 dark:border-emerald-700/70'
                          : 'opacity-70 border-slate-200 dark:border-white/10'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-white dark:bg-[#190f18]">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleGroup(group.id)}
                            aria-label={`Select ${group.name}`}
                            className="mt-1 h-4 w-4 rounded border-slate-300 text-emerald-800 focus:ring-emerald-700 cursor-pointer"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-sm text-slate-950 dark:text-white">
                                {group.name}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700 dark:bg-white/10 dark:text-slate-300">
                                {group.shortCode}
                              </span>
                              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                {activeClassesCount} classes · {activeSubjectsCount} subjects
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              {group.description}
                            </p>
                          </div>
                        </div>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setExpandedGroupId(isExpanded ? null : group.id)}
                        >
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                          {isExpanded ? 'Hide' : 'Customize'}
                        </Button>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-slate-200 bg-slate-50/70 p-4 grid grid-cols-1 lg:grid-cols-2 gap-4 dark:border-white/10 dark:bg-black/20">
                          {/* Classes */}
                          <div className="space-y-2">
                            <div className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                              Classes ({activeClassesCount}/{group.classes.length})
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {group.classes.map((cls) => {
                                const clsSelected = !deselectedClassKeys.has(`${group.id}::${cls.name}`);
                                const alreadyExists = existingClasses.some(
                                  (ec) => ec.name.trim().toLowerCase() === cls.name.trim().toLowerCase()
                                );
                                return (
                                  <label
                                    key={cls.name}
                                    className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                                      clsSelected && isChecked
                                        ? 'border-emerald-300 bg-white text-slate-900 dark:border-emerald-700/70 dark:bg-[#190f18] dark:text-slate-100'
                                        : 'border-slate-200 bg-slate-100 text-slate-500 dark:border-white/10 dark:bg-slate-900'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={clsSelected}
                                      disabled={!isChecked}
                                      onChange={() => toggleClass(group.id, cls.name)}
                                      className="rounded border-slate-300 text-emerald-800"
                                    />
                                    <span className="font-medium">{cls.name}</span>
                                    {alreadyExists && (
                                      <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                                        (Exists)
                                      </span>
                                    )}
                                  </label>
                                );
                              })}
                            </div>
                          </div>

                          {/* Subjects */}
                          <div className="space-y-2">
                            <div className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                              Subjects / Modules ({activeSubjectsCount}/{group.subjects.length})
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
                              {group.subjects.map((sub) => {
                                const subSelected = !deselectedSubjectKeys.has(
                                  `${group.id}::${sub.code}::${sub.name}`
                                );
                                return (
                                  <label
                                    key={`${sub.code}-${sub.name}`}
                                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer ${
                                      subSelected && isChecked
                                        ? 'border-slate-200 bg-white text-slate-900 dark:border-white/10 dark:bg-[#190f18] dark:text-slate-100'
                                        : 'border-slate-200 bg-slate-100 text-slate-400 dark:border-white/10 dark:bg-slate-900'
                                    }`}
                                  >
                                    <span className="flex items-center gap-2 min-w-0">
                                      <input
                                        type="checkbox"
                                        checked={subSelected}
                                        disabled={!isChecked}
                                        onChange={() => toggleSubject(group.id, sub.code, sub.name)}
                                        className="rounded border-slate-300 text-emerald-800 shrink-0"
                                      />
                                      <span className="truncate">{sub.name}</span>
                                    </span>
                                    <span
                                      className={`shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                        sub.isCore
                                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                          : 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-400'
                                      }`}
                                    >
                                      {sub.isCore ? 'Core' : 'Elective'}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>

              {populating && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                  <span>{progressText || 'Populating classes and subjects...'}</span>
                </div>
              )}
            </div>
          )}

          {/* STEP 3: Assign Departmental Heads & Send Login + Timetable SMS */}
          {step === 3 && (
            <div className="space-y-5">
              {summary && (
                <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3.5 text-xs text-emerald-950 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="h-5 w-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <div>
                      <div className="font-bold text-sm">
                        Classes &amp; Subjects Added Successfully!
                      </div>
                      <p className="text-[11px] opacity-90">
                        {summary.classesCreated} classes created
                        {summary.classesUpdated > 0 ? ` · ${summary.classesUpdated} updated` : ''}
                        {summary.classesSkipped > 0 ? ` · ${summary.classesSkipped} already existed` : ''}
                        {' · '}
                        {summary.subjectsCreated} subjects created
                        {summary.subjectsLinked > 0 ? ` · ${summary.subjectsLinked} linked` : ''}
                        {' · '}
                        {summary.departmentsCount} departments saved.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <h3 className="font-display text-xl font-bold text-slate-950 dark:text-white flex items-center gap-2">
                  <UserCheck className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                  <span>Assign Departmental Heads</span>
                </h3>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Fill in the details for each Departmental Head below (choose an existing staff member or enter a new staff member). When submitted, each head receives an SMS with their <strong>login link</strong>, <strong>temporary password</strong>, and instructions to <strong>draw the academic timetable for learning</strong> upon login.
                </p>
              </div>

              <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-950 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200 flex items-start gap-2.5">
                <MessageSquare className="h-4 w-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-semibold">SMS Sent Automatically to Each Departmental Head</div>
                  <p className="text-[11px] opacity-90">
                    &ldquo;EDUGAP ({school.name}): You are appointed Departmental Head for [Department]. Login Link: [link] | Email: [email] | Temp Password: [password]. Log in to change your password and draw the academic timetable for learning.&rdquo;
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {populatedDepartments.map((dept) => {
                  const draft = hodDrafts[dept.id] || {
                    departmentId: dept.id,
                    departmentName: dept.name,
                    selectedEmployeeId: '',
                    fullName: '',
                    email: '',
                    phone: '',
                  };
                  const isFilled = Boolean(draft.fullName.trim() || draft.email.trim() || draft.phone.trim());
                  return (
                    <Card
                      key={dept.id}
                      className={`p-4 space-y-3 transition-colors ${
                        isFilled ? 'border-emerald-300 dark:border-emerald-700/70' : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-white/10">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-display text-sm font-bold text-slate-950 dark:text-white">
                              {dept.name}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600 dark:bg-white/10 dark:text-slate-300">
                              {dept.shortCode}
                            </span>
                          </div>
                          {dept.description && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {dept.description}
                            </p>
                          )}
                        </div>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                            isFilled
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-400'
                          }`}
                        >
                          {isFilled ? 'Ready for SMS' : 'Optional'}
                        </span>
                      </div>

                      <div className="space-y-3 text-xs">
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                            Select Existing Staff (or add new below)
                          </label>
                          <Select
                            className="h-9 text-xs"
                            value={draft.selectedEmployeeId}
                            disabled={sendingHods}
                            onChange={(e) => handleSelectHodEmployee(dept.id, e.target.value)}
                          >
                            <option value="">+ Add new staff member</option>
                            {activeEmployees.map((emp) => (
                              <option key={emp.id} value={emp.id}>
                                {emp.fullName} — {emp.roleTitle}
                                {emp.phone ? ` (${emp.phone})` : ''}
                              </option>
                            ))}
                          </Select>
                        </div>

                        <div>
                          <label className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200 mb-1">
                            <UserPlus className="h-3.5 w-3.5 text-slate-400" />
                            <span>Full Name</span>
                          </label>
                          <Input
                            placeholder="e.g. Mr. Kwame Mensah"
                            value={draft.fullName}
                            disabled={sendingHods}
                            onChange={(e) => handleUpdateHodField(dept.id, 'fullName', e.target.value)}
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200 mb-1">
                              <Mail className="h-3.5 w-3.5 text-slate-400" />
                              <span>Email Address</span>
                            </label>
                            <Input
                              type="email"
                              placeholder="name@school.edu.gh"
                              value={draft.email}
                              disabled={sendingHods}
                              onChange={(e) => handleUpdateHodField(dept.id, 'email', e.target.value)}
                            />
                          </div>
                          <div>
                            <label className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200 mb-1">
                              <Phone className="h-3.5 w-3.5 text-slate-400" />
                              <span>Phone Number (SMS)</span>
                            </label>
                            <Input
                              type="tel"
                              placeholder="e.g. 024 123 4567"
                              value={draft.phone}
                              disabled={sendingHods}
                              onChange={(e) => handleUpdateHodField(dept.id, 'phone', e.target.value)}
                            />
                          </div>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>

              {sendingHods && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                  <span>{hodProgressText || 'Assigning Departmental Heads and sending SMS...'}</span>
                </div>
              )}
            </div>
          )}

          {/* STEP 4: Final Summary & SMS Outcomes */}
          {step === 4 && summary && (
            <Card className="p-6 sm:p-8 text-center space-y-6 max-w-3xl mx-auto">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <div>
                <h3 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                  {summary.trackTitle} Setup Complete
                </h3>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  {hodOutcomes.length > 0
                    ? `Classes, subjects, and Departmental Heads are saved. ${smsDeliveredCount}/${hodOutcomes.length} login SMS invite(s) delivered.`
                    : 'Your classes, subjects, and departments have been added without duplicating existing records.'}
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-left">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-black/20">
                  <div className="text-2xl font-bold text-emerald-900 dark:text-emerald-300">
                    {summary.classesCreated}
                  </div>
                  <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Classes Created
                  </div>
                  {(summary.classesUpdated > 0 || summary.classesSkipped > 0) && (
                    <div className="text-[10px] text-slate-400">
                      {summary.classesUpdated > 0 ? `${summary.classesUpdated} updated · ` : ''}
                      {summary.classesSkipped} existed
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-black/20">
                  <div className="text-2xl font-bold text-emerald-900 dark:text-emerald-300">
                    {summary.subjectsCreated}
                  </div>
                  <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Subjects Created
                  </div>
                  {(summary.subjectsLinked > 0 || summary.subjectsSkipped > 0) && (
                    <div className="text-[10px] text-slate-400">
                      {summary.subjectsLinked} linked · {summary.subjectsSkipped} skipped
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-black/20">
                  <div className="text-2xl font-bold text-emerald-900 dark:text-emerald-300">
                    {summary.departmentsCount}
                  </div>
                  <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Departments Saved
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-black/20">
                  <div className="text-2xl font-bold text-emerald-900 dark:text-emerald-300">
                    {summary.headsAssigned}
                  </div>
                  <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Heads Assigned
                  </div>
                </div>
              </div>

              {hodOutcomes.length > 0 && (
                <div className="space-y-2.5 text-left">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                    <CalendarDays className="h-4 w-4 text-emerald-600" />
                    <span>Departmental Head Login SMS &amp; Timetable Notice Status</span>
                  </div>
                  <div className="space-y-2">
                    {hodOutcomes.map((item) => {
                      const ok = item.smsStatus === 'delivered';
                      return (
                        <div
                          key={`${item.departmentName}-${item.email}`}
                          className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                            ok
                              ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-800/60 dark:bg-emerald-950/25'
                              : 'border-amber-200 bg-amber-50/70 dark:border-amber-800/60 dark:bg-amber-950/25'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-bold text-slate-900 dark:text-white">
                                {item.fullName}
                              </span>{' '}
                              <span className="text-slate-500 dark:text-slate-400">
                                · {item.departmentName} · {item.phone}
                              </span>
                            </div>
                            <span
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                ok
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-amber-600 text-white'
                              }`}
                            >
                              {ok ? 'SMS Sent' : `SMS ${item.smsStatus}`}
                            </span>
                          </div>
                          {!ok && item.smsDetail && (
                            <p className="text-[11px] text-amber-900 dark:text-amber-200">
                              {item.smsDetail}
                            </p>
                          )}
                          {(item.signupUrl || item.temporaryPassword) && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              {item.signupUrl && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyText(`url-${item.email}`, item.signupUrl!)
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-900 dark:text-slate-200 cursor-pointer"
                                >
                                  <Copy className="h-3 w-3" />
                                  {copiedKey === `url-${item.email}` ? 'Link Copied!' : 'Copy Login Link'}
                                </button>
                              )}
                              {item.temporaryPassword && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyText(
                                      `pw-${item.email}`,
                                      `Email: ${item.email} | Temp Password: ${item.temporaryPassword}`
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-mono font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-900 dark:text-slate-200 cursor-pointer"
                                >
                                  <Copy className="h-3 w-3" />
                                  {copiedKey === `pw-${item.email}`
                                    ? 'Credentials Copied!'
                                    : `Temp PW: ${item.temporaryPassword}`}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {summary.warnings.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-left text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200 space-y-1">
                  <div className="font-bold">Completed with {summary.warnings.length} warning(s):</div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {summary.warnings.slice(0, 6).map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                    {summary.warnings.length > 6 && (
                      <li>
                        ...and {summary.warnings.length - 6} more. You can safely run Populate again to retry remaining items.
                      </li>
                    )}
                  </ul>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                {onGoToClasses && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      onClose();
                      onGoToClasses();
                    }}
                  >
                    <Layers className="h-4 w-4" />
                    View Classes
                  </Button>
                )}
                {onGoToDepartments && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      onClose();
                      onGoToDepartments();
                    }}
                  >
                    <Building2 className="h-4 w-4" />
                    Manage Departments &amp; Heads
                  </Button>
                )}
                <Button type="button" onClick={onClose}>
                  Done
                </Button>
              </div>
            </Card>
          )}
        </div>
      </main>

      {/* Footer Actions */}
      {step !== 4 && (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 sm:px-8 py-3.5 dark:border-white/10 dark:bg-[#160d15] shrink-0">
          <div>
            {step === 2 ? (
              <Button
                type="button"
                variant="outline"
                disabled={populating}
                onClick={() => setStep(1)}
              >
                <ArrowLeft className="h-4 w-4" /> Back to Levels
              </Button>
            ) : step === 3 ? (
              <Button
                type="button"
                variant="outline"
                disabled={sendingHods}
                onClick={() => setStep(4)}
              >
                Skip for Now
              </Button>
            ) : (
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
            )}
          </div>

          <div className="flex items-center gap-3">
            {step === 1 ? (
              <Button type="button" onClick={() => setStep(2)}>
                Continue with {selectedTrack.title}
                <ArrowRight className="h-4 w-4" />
              </Button>
            ) : step === 2 ? (
              <Button
                type="button"
                disabled={populating || previewCounts.groupsCount === 0}
                onClick={handlePopulate}
              >
                {populating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Populating...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    Add {previewCounts.classesCount} Classes &amp; {previewCounts.subjectsCount} Subjects
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>
            ) : (
              <Button
                type="button"
                disabled={sendingHods}
                onClick={handleSubmitDepartmentHeads}
                className="bg-emerald-900 hover:bg-emerald-800 text-white dark:bg-emerald-700 dark:hover:bg-emerald-600"
              >
                {sendingHods ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Sending SMS...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    Save Heads &amp; Send Login SMS ({filledHodEntries.length})
                  </>
                )}
              </Button>
            )}
          </div>
        </footer>
      )}
    </div>
  );
};
