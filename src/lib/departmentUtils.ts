import type {
  AcademicDepartmentConfig,
  ClassRoom,
  Employee,
  School,
  SchoolType,
  TimetableSlot,
} from '../types/edugap';
import { normalizeExcelDateString, type ParsedExcelSheet } from './utils';

export const BASIC_SCHOOL_DEPARTMENT_NAMES = [
  'Pre School',
  'Lower Primary',
  'Upper Primary',
  'Junior High',
] as const;

export const BASIC_SCHOOL_DEPARTMENTS: AcademicDepartmentConfig[] = [
  {
    id: 'dept_preschool',
    name: 'Pre School',
    shortCode: 'PRE',
    description: 'Creche, Nursery 1–2 & Kindergarten (KG 1–2)',
    order: 1,
  },
  {
    id: 'dept_lower_primary',
    name: 'Lower Primary',
    shortCode: 'LP',
    description: 'Basic 1 – Basic 3 (Primary 1–3)',
    order: 2,
  },
  {
    id: 'dept_upper_primary',
    name: 'Upper Primary',
    shortCode: 'UP',
    description: 'Basic 4 – Basic 6 (Primary 4–6)',
    order: 3,
  },
  {
    id: 'dept_junior_high',
    name: 'Junior High',
    shortCode: 'JHS',
    description: 'JHS 1 – JHS 3 (Basic 7–9)',
    order: 4,
  },
];

export function normalizeDepartmentName(name?: string): string {
  const raw = String(name || '').trim();
  const clean = raw.toLowerCase().replace(/\s+/g, ' ');
  if (!clean) return '';
  if (/^(pre[- ]?school|preschool|kindergarten|nursery|creche|early childhood)$/.test(clean)) return 'Pre School';
  if (/^(lower\s*primary|lp)$/.test(clean)) return 'Lower Primary';
  if (/^(upper\s*primary|up)$/.test(clean)) return 'Upper Primary';
  if (/^(junior\s*high|junior\s*high\s*school|jhs|junior\s*secondary|jss)$/.test(clean)) return 'Junior High';
  return raw;
}

export function inferDepartmentForClass(
  className: string,
  schoolType?: SchoolType,
  availableDepts?: AcademicDepartmentConfig[]
): string {
  const norm = String(className || '').trim().toLowerCase();
  if (
    /creche|nursery|kg\s*\d*|kindergarten|pre[- ]?school|playgroup|daycare|reception/.test(norm)
  ) {
    return 'Pre School';
  }
  if (
    /\b(?:basic|primary|pry|grade|class|year|bs|b|p)\s*[123]\b/.test(norm) ||
    /^(?:b|p)[123]$/.test(norm)
  ) {
    return 'Lower Primary';
  }
  if (
    /\b(?:basic|primary|pry|grade|class|year|bs|b|p)\s*[456]\b/.test(norm) ||
    /^(?:b|p)[456]$/.test(norm)
  ) {
    return 'Upper Primary';
  }
  if (
    /jhs|junior\s*high|jss|\b(?:basic|bs|b)\s*[789]\b/.test(norm) ||
    /^(?:jhs|b)[123789]$/.test(norm) ||
    (/\bform\s*[123]\b/.test(norm) && schoolType === 'Basic School')
  ) {
    return 'Junior High';
  }
  if (schoolType === 'Basic School' || schoolType === 'Primary School' || schoolType === 'Nursery and Kindergarten') {
    if (schoolType === 'Nursery and Kindergarten') return 'Pre School';
    return 'Lower Primary';
  }
  if (availableDepts && availableDepts.length > 0) {
    return availableDepts[0].name;
  }
  return 'General Studies';
}

export function getEffectiveSchoolDepartments(
  school?: Partial<School> | null,
  classes: ClassRoom[] = []
): AcademicDepartmentConfig[] {
  const saved = Array.isArray(school?.academicDepartments) ? school.academicDepartments : [];
  const byKey = new Map<string, AcademicDepartmentConfig>();
  // Only fall back to the 4 basic school departments when the school has no saved departments yet.
  // Once a school configures its own departments (e.g. Pre School Only, Pre School & Primary,
  // JHS Only, SHS courses, Tertiary faculties, or TVET trades), respect its explicit configuration.
  if (saved.length === 0) {
    BASIC_SCHOOL_DEPARTMENTS.forEach((d) => byKey.set(d.name.toLowerCase(), { ...d }));
  }

  saved.forEach((d, idx) => {
    const normalized = normalizeDepartmentName(d.name) || d.name.trim();
    if (!normalized) return;
    const key = normalized.toLowerCase();
    const base = byKey.get(key);
    byKey.set(key, {
      id: d.id || base?.id || `dept_${idx + 1}`,
      name: normalized,
      shortCode: d.shortCode || base?.shortCode || normalized.slice(0, 3).toUpperCase(),
      description: d.description ?? base?.description,
      headEmployeeId: d.headEmployeeId ?? base?.headEmployeeId,
      headName: d.headName ?? base?.headName,
      headEmail: d.headEmail ?? base?.headEmail,
      headPhone: d.headPhone ?? base?.headPhone,
      teachingMode: d.teachingMode ?? base?.teachingMode,
      timetablePeriods: d.timetablePeriods ?? base?.timetablePeriods,
      order: typeof d.order === 'number' ? d.order : base?.order ?? idx + 10,
    });
  });

  // Also include any class-assigned department names not yet listed
  classes.forEach((c) => {
    const dept = normalizeDepartmentName(c.department);
    if (!dept) return;
    const key = dept.toLowerCase();
    if (!byKey.has(key)) {
      byKey.set(key, {
        id: `dept_${key.replace(/[^a-z0-9]+/g, '_')}`,
        name: dept,
        shortCode: dept.slice(0, 3).toUpperCase(),
        order: byKey.size + 10,
      });
    }
  });

  return Array.from(byKey.values()).sort((a, b) => a.order - b.order);
}

export function getClassDepartment(
  cls?: Partial<ClassRoom> | null,
  school?: Partial<School> | null,
  departments?: AcademicDepartmentConfig[]
): string {
  if (!cls) return 'Lower Primary';
  const explicit = normalizeDepartmentName(cls.department);
  if (explicit) return explicit;
  return inferDepartmentForClass(cls.name || '', school?.schoolType, departments);
}

export function getHeadedDepartmentsForEmployee(
  school?: Partial<School> | null,
  employee?: Partial<Employee> | null,
  actorEmail?: string,
  memberRole?: string,
  classes: ClassRoom[] = []
): AcademicDepartmentConfig[] {
  const departments = getEffectiveSchoolDepartments(school, classes);
  const emailLower = String(actorEmail || employee?.email || '').trim().toLowerCase();
  const empId = String(employee?.id || '').trim();

  const directMatches = departments.filter((dept) => {
    if (empId && dept.headEmployeeId && dept.headEmployeeId === empId) return true;
    if (emailLower && dept.headEmail && dept.headEmail.trim().toLowerCase() === emailLower) return true;
    return false;
  });

  if (directMatches.length > 0) return directMatches;

  // Fallback: if portal role is explicitly Departmental Head and their employee department matches
  if (memberRole === 'Departmental Head' && employee?.department) {
    const empDeptNorm = normalizeDepartmentName(employee.department).toLowerCase();
    return departments.filter((d) => d.name.toLowerCase() === empDeptNorm);
  }
  return [];
}

function timesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function findTimetableConflicts(
  existingSlots: TimetableSlot[],
  candidate: {
    id?: string;
    classId: string;
    arm: string;
    day: string;
    startTime: string;
    endTime: string;
    teacherId?: string;
  }
): { classConflict?: TimetableSlot; teacherConflict?: TimetableSlot } {
  const dayLower = candidate.day.trim().toLowerCase();
  const armLower = (candidate.arm || 'A').trim().toLowerCase();
  let classConflict: TimetableSlot | undefined;
  let teacherConflict: TimetableSlot | undefined;

  for (const slot of existingSlots) {
    if (candidate.id && slot.id === candidate.id) continue;
    if (slot.day.trim().toLowerCase() !== dayLower) continue;
    if (!timesOverlap(candidate.startTime, candidate.endTime, slot.startTime, slot.endTime)) continue;

    if (
      slot.classId === candidate.classId &&
      (slot.arm || 'A').trim().toLowerCase() === armLower
    ) {
      classConflict = slot;
    }
    if (candidate.teacherId && slot.teacherId && slot.teacherId === candidate.teacherId) {
      teacherConflict = slot;
    }
  }
  return { classConflict, teacherConflict };
}

// ============================================================
// MULTI-SHEET EXCEL PARSERS (CLASSES+SUBJECTS & STUDENT ROSTER)
// ============================================================

export interface ParsedClassSubjectEntry {
  code: string;
  name: string;
  department: string;
  isCore: boolean;
  teacherEmail?: string;
  matchedTeacherId?: string;
  matchedTeacherName?: string;
}

export interface ParsedClassSubjectsSheet {
  sheetName: string;
  className: string;
  department: string;
  arms: string[];
  subjects: ParsedClassSubjectEntry[];
}

function findColumnValue(row: Record<string, unknown>, candidates: string[]): string {
  const entries = Object.entries(row);
  for (const cand of candidates) {
    const candNorm = cand.toLowerCase().replace(/[^a-z0-9]/g, '');
    const matched = entries.find(([k]) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === candNorm);
    if (matched && String(matched[1] ?? '').trim() !== '') {
      return String(matched[1]).trim();
    }
  }
  return '';
}

function isHeaderLikeSubjectText(val: string): boolean {
  const lower = val.trim().toLowerCase();
  return [
    'subject',
    'subjects',
    'subject name',
    'name',
    'code',
    'subject code',
    's/n',
    'sn',
    'no',
    'no.',
    '#',
    'department',
    'core',
    'teacher',
  ].includes(lower);
}

export function parseMultiSheetClassesAndSubjects(
  sheets: ParsedExcelSheet[],
  employees: Employee[],
  schoolType?: SchoolType
): ParsedClassSubjectsSheet[] {
  const result: ParsedClassSubjectsSheet[] = [];

  sheets.forEach((sheet, sheetIdx) => {
    const className = sheet.sheetName.trim();
    if (!className) return;

    let sheetDept = inferDepartmentForClass(className, schoolType);
    const detectedArms = new Set<string>();
    const subjects: ParsedClassSubjectEntry[] = [];
    const seenSubjectKeys = new Set<string>();

    // Check metadata rows in grid (e.g., "Department: Lower Primary" or "Arms: A, B")
    for (const rowCells of sheet.grid.slice(0, 6)) {
      const textCells = rowCells.map((c) => String(c ?? '').trim()).filter(Boolean);
      for (let i = 0; i < textCells.length; i += 1) {
        const cell = textCells[i];
        const deptMatch = cell.match(/^department\s*[:=-]\s*(.+)$/i);
        if (deptMatch && deptMatch[1]) {
          sheetDept = normalizeDepartmentName(deptMatch[1]) || sheetDept;
        } else if (/^department$/i.test(cell) && textCells[i + 1]) {
          sheetDept = normalizeDepartmentName(textCells[i + 1]) || sheetDept;
        }
        const armsMatch = cell.match(/^(?:arms?|streams?)\s*[:=-]\s*(.+)$/i);
        if (armsMatch && armsMatch[1]) {
          armsMatch[1]
            .split(/[,;|]/)
            .map((a) => a.trim())
            .filter(Boolean)
            .forEach((a) => detectedArms.add(a));
        }
      }
    }

    // Attempt standard object rows first
    const hasRecognizedHeaders = sheet.rows.some((r) =>
      Boolean(
        findColumnValue(r, [
          'Subject Name',
          'SubjectName',
          'Subject',
          'Name',
          'Title',
          'Course',
          'Subject Title',
        ])
      )
    );

    if (hasRecognizedHeaders) {
      sheet.rows.forEach((row, idx) => {
        const name = findColumnValue(row, [
          'Subject Name',
          'SubjectName',
          'Subject',
          'Name',
          'Title',
          'Course',
          'Subject Title',
        ]);
        if (!name || isHeaderLikeSubjectText(name)) return;

        const rowDept = findColumnValue(row, ['Department', 'Dept', 'Division']);
        if (rowDept) {
          sheetDept = normalizeDepartmentName(rowDept) || sheetDept;
        }
        const rowArms = findColumnValue(row, ['Arm', 'Arms', 'Stream', 'Streams']);
        if (rowArms) {
          rowArms
            .split(/[,;|]/)
            .map((a) => a.trim())
            .filter(Boolean)
            .forEach((a) => detectedArms.add(a));
        }

        const rawCode = findColumnValue(row, ['Code', 'Subject Code', 'SubjectCode', 'Course Code']);
        const code =
          rawCode.toUpperCase() ||
          `${name.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase() || 'SUB'}${101 + idx + sheetIdx * 20}`;

        const rawCore = findColumnValue(row, ['Core', 'IsCore', 'Type', 'Compulsory']).toLowerCase();
        const isCore = !['no', 'false', '0', 'elective', 'optional'].includes(rawCore);

        const teacherLookup = findColumnValue(row, [
          'TeacherEmail',
          'Teacher Email',
          'Teacher',
          'Instructor',
          'Staff',
        ]).toLowerCase();
        const matchedTeacher = teacherLookup
          ? employees.find(
              (emp) =>
                emp.email.toLowerCase() === teacherLookup ||
                emp.fullName.toLowerCase() === teacherLookup ||
                emp.employeeCode.toLowerCase() === teacherLookup
            )
          : undefined;

        const dedupeKey = `${code.toLowerCase()}::${name.toLowerCase()}`;
        if (seenSubjectKeys.has(dedupeKey)) return;
        seenSubjectKeys.add(dedupeKey);

        subjects.push({
          code,
          name,
          department: normalizeDepartmentName(rowDept) || sheetDept,
          isCore,
          teacherEmail: matchedTeacher?.email || (teacherLookup.includes('@') ? teacherLookup : undefined),
          matchedTeacherId: matchedTeacher?.id,
          matchedTeacherName: matchedTeacher?.fullName,
        });
      });
    } else {
      // Fallback: raw cell grid parsing (e.g. 1 column of subject names or [S/N, Subject] or [Code, Subject])
      sheet.grid.forEach((cells, rowIdx) => {
        const nonEmpty = cells.map((c) => String(c ?? '').trim()).filter(Boolean);
        if (nonEmpty.length === 0) return;
        if (nonEmpty.some((c) => /^(?:class|department|arms?|streams?)\s*[:=-]/i.test(c))) return;

        // Skip leading index number like "1", "2.", etc.
        let parts = nonEmpty;
        if (parts.length > 1 && /^\d+\.?$/.test(parts[0])) {
          parts = parts.slice(1);
        }
        if (parts.length === 0) return;

        let code = '';
        let name = '';
        if (parts.length >= 2 && /^[A-Za-z]{2,5}\d{0,4}$/.test(parts[0]) && parts[1].length > 2) {
          code = parts[0].toUpperCase();
          name = parts[1];
        } else {
          name = parts[0];
        }
        if (!name || /^\d+$/.test(name) || isHeaderLikeSubjectText(name)) return;
        if (!code) {
          code = `${name.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase() || 'SUB'}${101 + rowIdx + sheetIdx * 20}`;
        }

        const dedupeKey = `${code.toLowerCase()}::${name.toLowerCase()}`;
        if (seenSubjectKeys.has(dedupeKey)) return;
        seenSubjectKeys.add(dedupeKey);

        subjects.push({
          code,
          name,
          department: sheetDept,
          isCore: true,
        });
      });
    }

    if (subjects.length > 0) {
      result.push({
        sheetName: sheet.sheetName,
        className,
        department: sheetDept,
        arms: detectedArms.size > 0 ? Array.from(detectedArms) : ['A'],
        subjects,
      });
    }
  });

  return result;
}

export interface ParsedStudentRosterRow {
  studentIdCode?: string;
  firstName: string;
  lastName: string;
  otherNames?: string;
  gender: 'Male' | 'Female';
  dateOfBirth: string;
  classArm: string;
  boardingStatus: 'Day' | 'Boarding';
  guardianName: string;
  guardianPhone: string;
  guardianEmail?: string;
  guardianRelationship: string;
  address: string;
  nationality: string;
}

export interface ParsedStudentSheetGroup {
  sheetName: string;
  className: string;
  department: string;
  matchedClassId?: string;
  willCreateClass: boolean;
  students: ParsedStudentRosterRow[];
}

function splitFullName(fullName: string): { firstName: string; otherNames?: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) {
    return { firstName: parts[0] || '', lastName: parts[0] || 'Student' };
  }
  if (parts.length === 2) {
    return { firstName: parts[0], lastName: parts[1] };
  }
  return {
    firstName: parts[0],
    otherNames: parts.slice(1, -1).join(' '),
    lastName: parts[parts.length - 1],
  };
}

export function parseMultiSheetStudentRoster(
  sheets: ParsedExcelSheet[],
  existingClasses: ClassRoom[],
  defaultAddress: string,
  schoolType?: SchoolType
): ParsedStudentSheetGroup[] {
  const findMatchedClass = (className: string): ClassRoom | undefined => {
    const clean = className.trim().toLowerCase();
    const compact = clean.replace(/\s+/g, '');
    return existingClasses.find((c) => {
      const cClean = c.name.trim().toLowerCase();
      return cClean === clean || cClean.replace(/\s+/g, '') === compact;
    });
  };

  const groupsByClassKey = new Map<string, ParsedStudentSheetGroup>();

  sheets.forEach((sheet) => {
    const rawSheetName = sheet.sheetName.trim();
    if (!rawSheetName) return;
    const isGenericSingleSheet =
      sheets.length === 1 &&
      /^(sheet\s*1|students?|roster|master|all\s*students?)$/i.test(rawSheetName);

    // Build rows from sheet.rows, or fallback from grid if row 0 wasn't standard header
    const rowObjects: Record<string, unknown>[] =
      sheet.rows.length > 0
        ? sheet.rows
        : sheet.grid.slice(1).map((cells) => ({
            FullName: cells[0] ?? '',
            Gender: cells[1] ?? '',
            GuardianName: cells[2] ?? '',
            GuardianPhone: cells[3] ?? '',
          }));

    rowObjects.forEach((row) => {
      const explicitFirst = findColumnValue(row, ['FirstName', 'First Name', 'Given Name', 'GivenName']);
      const explicitLast = findColumnValue(row, ['LastName', 'Last Name', 'Surname', 'Family Name']);
      const explicitOther = findColumnValue(row, ['OtherNames', 'Other Names', 'Middle Name', 'MiddleName']);
      const combinedName = findColumnValue(row, [
        'FullName',
        'Full Name',
        'StudentName',
        'Student Name',
        'Name',
        'Learner Name',
      ]);

      let firstName = explicitFirst;
      let lastName = explicitLast;
      let otherNames = explicitOther || undefined;

      if ((!firstName || !lastName) && combinedName) {
        const split = splitFullName(combinedName);
        firstName = firstName || split.firstName;
        lastName = lastName || split.lastName;
        otherNames = otherNames || split.otherNames;
      }

      if (!firstName || !lastName) return;
      if (/^(first\s*name|student\s*name|full\s*name|name)$/i.test(firstName)) return;

      const rowClass = findColumnValue(row, ['Class', 'ClassName', 'Class Name', 'Form', 'Grade', 'Level']);
      const effectiveClassName =
        isGenericSingleSheet && rowClass
          ? rowClass
          : rawSheetName;

      const matchedCls = findMatchedClass(effectiveClassName);
      const classKey = (matchedCls?.name || effectiveClassName).toLowerCase();

      if (!groupsByClassKey.has(classKey)) {
        groupsByClassKey.set(classKey, {
          sheetName: rawSheetName,
          className: matchedCls?.name || effectiveClassName,
          department: matchedCls?.department || inferDepartmentForClass(effectiveClassName, schoolType),
          matchedClassId: matchedCls?.id,
          willCreateClass: !matchedCls,
          students: [],
        });
      }

      const rawGender = findColumnValue(row, ['Gender', 'Sex']).toLowerCase();
      const gender: 'Male' | 'Female' = rawGender.startsWith('f') || rawGender === 'girl' ? 'Female' : 'Male';

      const rawDob =
        row.DOB ??
        row.dob ??
        row['Date of Birth'] ??
        row['DateOfBirth'] ??
        findColumnValue(row, ['DOB', 'DateOfBirth', 'Date of Birth', 'BirthDate']);
      const dateOfBirth = normalizeExcelDateString(rawDob, '2014-01-01');

      const classArm =
        findColumnValue(row, ['Arm', 'ClassArm', 'Class Arm', 'Stream', 'Section']) ||
        matchedCls?.arms?.[0] ||
        'A';

      const rawBoarding = findColumnValue(row, ['Boarding', 'BoardingStatus', 'Boarding Status', 'Residency']).toLowerCase();
      const boardingStatus: 'Day' | 'Boarding' = rawBoarding.includes('board') ? 'Boarding' : 'Day';

      const guardianName =
        findColumnValue(row, [
          'GuardianName',
          'Guardian Name',
          'Guardian',
          'ParentName',
          'Parent Name',
          'Parent',
          'FatherName',
          'MotherName',
        ]) || 'Parent / Guardian';

      const guardianPhone =
        findColumnValue(row, [
          'GuardianPhone',
          'Guardian Phone',
          'ParentPhone',
          'Parent Phone',
          'Phone',
          'PhoneNumber',
          'Contact',
          'Mobile',
        ]) || '0240000000';

      const guardianEmail = findColumnValue(row, [
        'GuardianEmail',
        'Guardian Email',
        'ParentEmail',
        'Parent Email',
        'Email',
      ]);

      const guardianRelationship =
        findColumnValue(row, ['Relationship', 'GuardianRelationship', 'Guardian Relationship']) || 'Parent';

      const address =
        findColumnValue(row, ['Address', 'Residence', 'HomeAddress', 'Home Address', 'Town']) ||
        defaultAddress ||
        'Accra';

      const nationality = findColumnValue(row, ['Nationality', 'Country']) || 'Ghanaian';
      const studentIdCode = findColumnValue(row, [
        'StudentID',
        'Student ID',
        'StudentIdCode',
        'AdmissionNo',
        'Admission No',
        'Admission Number',
      ]);

      groupsByClassKey.get(classKey)!.students.push({
        ...(studentIdCode ? { studentIdCode } : {}),
        firstName,
        lastName,
        ...(otherNames ? { otherNames } : {}),
        gender,
        dateOfBirth,
        classArm,
        boardingStatus,
        guardianName,
        guardianPhone,
        ...(guardianEmail ? { guardianEmail } : {}),
        guardianRelationship,
        address,
        nationality,
      });
    });
  });

  return Array.from(groupsByClassKey.values()).filter((g) => g.students.length > 0);
}
