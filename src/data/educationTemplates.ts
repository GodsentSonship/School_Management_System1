import type { AcademicDepartmentConfig, SchoolType } from '../types/edugap';

export type EducationTrackId =
  | 'basic_full'
  | 'preschool_only'
  | 'preschool_primary'
  | 'jhs_only'
  | 'secondary'
  | 'tertiary'
  | 'tvet';

export interface TemplateSubjectDef {
  code: string;
  name: string;
  isCore: boolean;
}

export interface TemplateClassDef {
  name: string;
  defaultArms: string[];
  capacity: number;
  levelOrder: number;
}

export interface TemplateGroupDef {
  id: string;
  name: string;
  shortCode: string;
  description: string;
  classes: TemplateClassDef[];
  subjects: TemplateSubjectDef[];
}

export interface EducationTrackTemplate {
  id: EducationTrackId;
  title: string;
  badge: string;
  subtitle: string;
  description: string;
  suggestedSchoolType: SchoolType;
  groupLabel: string; // e.g., "Department / Section", "Course / Programme", "Faculty / Programme", "Trade / Department"
  groups: TemplateGroupDef[];
}

const PRE_SCHOOL_GROUP: TemplateGroupDef = {
  id: 'grp_preschool',
  name: 'Pre School',
  shortCode: 'PRE',
  description: 'Creche, Nursery 1–2 & Kindergarten (KG 1–2)',
  classes: [
    { name: 'Creche', defaultArms: ['A'], capacity: 25, levelOrder: 1 },
    { name: 'Nursery 1', defaultArms: ['A'], capacity: 25, levelOrder: 2 },
    { name: 'Nursery 2', defaultArms: ['A'], capacity: 25, levelOrder: 3 },
    { name: 'KG 1', defaultArms: ['A', 'B'], capacity: 30, levelOrder: 4 },
    { name: 'KG 2', defaultArms: ['A', 'B'], capacity: 30, levelOrder: 5 },
  ],
  subjects: [
    { code: 'PRE-LIT', name: 'Language and Literacy', isCore: true },
    { code: 'PRE-NUM', name: 'Numeracy', isCore: true },
    { code: 'PRE-OWP', name: 'Our World and Our People', isCore: true },
    { code: 'PRE-CRA', name: 'Creative Arts', isCore: true },
    { code: 'PRE-PHE', name: 'Physical and Health Development', isCore: true },
    { code: 'PRE-PHN', name: 'Phonics and Rhymes', isCore: true },
    { code: 'PRE-HWT', name: 'Handwriting / Pre-Writing', isCore: false },
  ],
};

const LOWER_PRIMARY_GROUP: TemplateGroupDef = {
  id: 'grp_lower_primary',
  name: 'Lower Primary',
  shortCode: 'LP',
  description: 'Basic 1 – Basic 3 (Primary 1–3)',
  classes: [
    { name: 'Basic 1', defaultArms: ['A', 'B'], capacity: 35, levelOrder: 6 },
    { name: 'Basic 2', defaultArms: ['A', 'B'], capacity: 35, levelOrder: 7 },
    { name: 'Basic 3', defaultArms: ['A', 'B'], capacity: 35, levelOrder: 8 },
  ],
  subjects: [
    { code: 'LP-ENG', name: 'English Language', isCore: true },
    { code: 'LP-MTH', name: 'Mathematics', isCore: true },
    { code: 'LP-SCI', name: 'Science', isCore: true },
    { code: 'LP-GHL', name: 'Ghanaian Language', isCore: true },
    { code: 'LP-OWP', name: 'Our World and Our People', isCore: true },
    { code: 'LP-HIS', name: 'History', isCore: true },
    { code: 'LP-RME', name: 'Religious and Moral Education', isCore: true },
    { code: 'LP-CRA', name: 'Creative Arts', isCore: true },
    { code: 'LP-PHE', name: 'Physical Education', isCore: false },
    { code: 'LP-ICT', name: 'Computing / ICT', isCore: false },
  ],
};

const UPPER_PRIMARY_GROUP: TemplateGroupDef = {
  id: 'grp_upper_primary',
  name: 'Upper Primary',
  shortCode: 'UP',
  description: 'Basic 4 – Basic 6 (Primary 4–6)',
  classes: [
    { name: 'Basic 4', defaultArms: ['A', 'B'], capacity: 38, levelOrder: 9 },
    { name: 'Basic 5', defaultArms: ['A', 'B'], capacity: 38, levelOrder: 10 },
    { name: 'Basic 6', defaultArms: ['A', 'B'], capacity: 38, levelOrder: 11 },
  ],
  subjects: [
    { code: 'UP-ENG', name: 'English Language', isCore: true },
    { code: 'UP-MTH', name: 'Mathematics', isCore: true },
    { code: 'UP-SCI', name: 'Science', isCore: true },
    { code: 'UP-GHL', name: 'Ghanaian Language', isCore: true },
    { code: 'UP-OWP', name: 'Our World and Our People', isCore: true },
    { code: 'UP-HIS', name: 'History', isCore: true },
    { code: 'UP-RME', name: 'Religious and Moral Education', isCore: true },
    { code: 'UP-CRA', name: 'Creative Arts', isCore: true },
    { code: 'UP-ICT', name: 'Computing / ICT', isCore: true },
    { code: 'UP-FRN', name: 'French', isCore: false },
    { code: 'UP-PHE', name: 'Physical Education', isCore: false },
  ],
};

const JHS_GROUP: TemplateGroupDef = {
  id: 'grp_junior_high',
  name: 'Junior High',
  shortCode: 'JHS',
  description: 'JHS 1 – JHS 3 (Basic 7–9)',
  classes: [
    { name: 'JHS 1', defaultArms: ['A', 'B'], capacity: 40, levelOrder: 12 },
    { name: 'JHS 2', defaultArms: ['A', 'B'], capacity: 40, levelOrder: 13 },
    { name: 'JHS 3', defaultArms: ['A', 'B'], capacity: 40, levelOrder: 14 },
  ],
  subjects: [
    { code: 'JHS-ENG', name: 'English Language', isCore: true },
    { code: 'JHS-MTH', name: 'Mathematics', isCore: true },
    { code: 'JHS-SCI', name: 'Integrated Science', isCore: true },
    { code: 'JHS-SOC', name: 'Social Studies', isCore: true },
    { code: 'JHS-RME', name: 'Religious and Moral Education', isCore: true },
    { code: 'JHS-ICT', name: 'Computing', isCore: true },
    { code: 'JHS-CTK', name: 'Career Technology', isCore: true },
    { code: 'JHS-CAD', name: 'Creative Arts and Design', isCore: true },
    { code: 'JHS-GHL', name: 'Ghanaian Language', isCore: true },
    { code: 'JHS-FRN', name: 'French', isCore: false },
    { code: 'JHS-ARA', name: 'Arabic', isCore: false },
  ],
};

const SHS_CORE_SUBJECTS: TemplateSubjectDef[] = [
  { code: 'SHS-ENG', name: 'Core English Language', isCore: true },
  { code: 'SHS-MTH', name: 'Core Mathematics', isCore: true },
  { code: 'SHS-SCI', name: 'Integrated Science', isCore: true },
  { code: 'SHS-SOC', name: 'Social Studies', isCore: true },
  { code: 'SHS-ICT', name: 'ICT (Core)', isCore: true },
  { code: 'SHS-PHE', name: 'Physical Education', isCore: true },
];

export const EDUCATION_TRACK_TEMPLATES: EducationTrackTemplate[] = [
  {
    id: 'basic_full',
    title: 'Basic School (Full)',
    badge: 'Pre School → JHS',
    subtitle: 'Pre School, Lower Primary, Upper Primary & Junior High',
    description:
      'Complete basic education setup with Creche/Nursery/KG, Basic 1–6, and JHS 1–3 along with standard departments and subjects.',
    suggestedSchoolType: 'Basic School',
    groupLabel: 'Department',
    groups: [PRE_SCHOOL_GROUP, LOWER_PRIMARY_GROUP, UPPER_PRIMARY_GROUP, JHS_GROUP],
  },
  {
    id: 'preschool_only',
    title: 'Pre School Only',
    badge: 'Early Years',
    subtitle: 'Creche, Nursery 1–2 & Kindergarten (KG 1–2)',
    description:
      'Dedicated early childhood setup without Primary or JHS levels. Only Pre School classes, subjects, and department are created.',
    suggestedSchoolType: 'Nursery and Kindergarten',
    groupLabel: 'Department',
    groups: [PRE_SCHOOL_GROUP],
  },
  {
    id: 'preschool_primary',
    title: 'Pre School & Primary',
    badge: 'Pre School → B6',
    subtitle: 'Pre School, Lower Primary & Upper Primary',
    description:
      'For schools running early years through Primary 6 (Basic 6) without Junior High School.',
    suggestedSchoolType: 'Primary School',
    groupLabel: 'Department',
    groups: [PRE_SCHOOL_GROUP, LOWER_PRIMARY_GROUP, UPPER_PRIMARY_GROUP],
  },
  {
    id: 'jhs_only',
    title: 'Junior High School Only',
    badge: 'JHS 1 – JHS 3',
    subtitle: 'Junior High School (Basic 7–9)',
    description:
      'Focused setup for standalone Junior High Schools running JHS 1, JHS 2, and JHS 3.',
    suggestedSchoolType: 'Junior High School',
    groupLabel: 'Department',
    groups: [JHS_GROUP],
  },
  {
    id: 'secondary',
    title: 'Secondary Education (SHS)',
    badge: 'Courses & Subjects',
    subtitle: 'Select each course / programme and its core & elective subjects',
    description:
      'Senior High School setup grouped by programme (General Science, General Arts, Business, Visual Arts, Home Economics, Agriculture, Technical).',
    suggestedSchoolType: 'Senior High School',
    groupLabel: 'Course / Programme',
    groups: [
      {
        id: 'grp_shs_science',
        name: 'General Science',
        shortCode: 'SCI',
        description: 'SHS 1–3 General Science (Physics, Chemistry, Biology, Elective Maths)',
        classes: [
          { name: 'SHS 1 General Science', defaultArms: ['A', 'B'], capacity: 45, levelOrder: 1 },
          { name: 'SHS 2 General Science', defaultArms: ['A', 'B'], capacity: 45, levelOrder: 2 },
          { name: 'SHS 3 General Science', defaultArms: ['A', 'B'], capacity: 45, levelOrder: 3 },
        ],
        subjects: [
          ...SHS_CORE_SUBJECTS,
          { code: 'SCI-PHY', name: 'Physics', isCore: false },
          { code: 'SCI-CHM', name: 'Chemistry', isCore: false },
          { code: 'SCI-BIO', name: 'Biology', isCore: false },
          { code: 'SCI-EMH', name: 'Elective Mathematics', isCore: false },
          { code: 'SCI-GEO', name: 'Geography', isCore: false },
          { code: 'SCI-EIC', name: 'Elective ICT', isCore: false },
        ],
      },
      {
        id: 'grp_shs_arts',
        name: 'General Arts',
        shortCode: 'ART',
        description: 'SHS 1–3 General Arts (Literature, History, Government, Economics, Geography)',
        classes: [
          { name: 'SHS 1 General Arts', defaultArms: ['A', 'B'], capacity: 45, levelOrder: 4 },
          { name: 'SHS 2 General Arts', defaultArms: ['A', 'B'], capacity: 45, levelOrder: 5 },
          { name: 'SHS 3 General Arts', defaultArms: ['A', 'B'], capacity: 45, levelOrder: 6 },
        ],
        subjects: [
          ...SHS_CORE_SUBJECTS,
          { code: 'ART-LIT', name: 'Literature-in-English', isCore: false },
          { code: 'ART-HIS', name: 'History', isCore: false },
          { code: 'ART-GOV', name: 'Government', isCore: false },
          { code: 'ART-ECO', name: 'Economics', isCore: false },
          { code: 'ART-GEO', name: 'Geography', isCore: false },
          { code: 'ART-CRS', name: 'Christian Religious Studies', isCore: false },
          { code: 'ART-FRN', name: 'French', isCore: false },
          { code: 'ART-GHL', name: 'Ghanaian Language (Elective)', isCore: false },
        ],
      },
      {
        id: 'grp_shs_business',
        name: 'Business',
        shortCode: 'BUS',
        description: 'SHS 1–3 Business (Financial Accounting, Costing, Business Management)',
        classes: [
          { name: 'SHS 1 Business', defaultArms: ['A'], capacity: 45, levelOrder: 7 },
          { name: 'SHS 2 Business', defaultArms: ['A'], capacity: 45, levelOrder: 8 },
          { name: 'SHS 3 Business', defaultArms: ['A'], capacity: 45, levelOrder: 9 },
        ],
        subjects: [
          ...SHS_CORE_SUBJECTS,
          { code: 'BUS-ACC', name: 'Financial Accounting', isCore: false },
          { code: 'BUS-CST', name: 'Cost Accounting', isCore: false },
          { code: 'BUS-MGT', name: 'Business Management', isCore: false },
          { code: 'BUS-ECO', name: 'Economics', isCore: false },
          { code: 'BUS-EMH', name: 'Elective Mathematics', isCore: false },
        ],
      },
      {
        id: 'grp_shs_visual_arts',
        name: 'Visual Arts',
        shortCode: 'VAR',
        description: 'SHS 1–3 Visual Arts (GKA, Graphic Design, Picture Making, Textiles, Sculpture)',
        classes: [
          { name: 'SHS 1 Visual Arts', defaultArms: ['A'], capacity: 40, levelOrder: 10 },
          { name: 'SHS 2 Visual Arts', defaultArms: ['A'], capacity: 40, levelOrder: 11 },
          { name: 'SHS 3 Visual Arts', defaultArms: ['A'], capacity: 40, levelOrder: 12 },
        ],
        subjects: [
          ...SHS_CORE_SUBJECTS,
          { code: 'VAR-GKA', name: 'General Knowledge in Art', isCore: false },
          { code: 'VAR-GRD', name: 'Graphic Design', isCore: false },
          { code: 'VAR-PKM', name: 'Picture Making', isCore: false },
          { code: 'VAR-TEX', name: 'Textiles', isCore: false },
          { code: 'VAR-SCL', name: 'Sculpture', isCore: false },
          { code: 'VAR-CER', name: 'Ceramics', isCore: false },
        ],
      },
      {
        id: 'grp_shs_home_econ',
        name: 'Home Economics',
        shortCode: 'HEC',
        description: 'SHS 1–3 Home Economics (Management in Living, Food & Nutrition, Clothing)',
        classes: [
          { name: 'SHS 1 Home Economics', defaultArms: ['A'], capacity: 40, levelOrder: 13 },
          { name: 'SHS 2 Home Economics', defaultArms: ['A'], capacity: 40, levelOrder: 14 },
          { name: 'SHS 3 Home Economics', defaultArms: ['A'], capacity: 40, levelOrder: 15 },
        ],
        subjects: [
          ...SHS_CORE_SUBJECTS,
          { code: 'HEC-MIL', name: 'Management in Living', isCore: false },
          { code: 'HEC-FNT', name: 'Food and Nutrition', isCore: false },
          { code: 'HEC-CLT', name: 'Clothing and Textiles', isCore: false },
          { code: 'HEC-BIO', name: 'Biology', isCore: false },
          { code: 'HEC-GKA', name: 'General Knowledge in Art', isCore: false },
        ],
      },
      {
        id: 'grp_shs_agric',
        name: 'Agricultural Science',
        shortCode: 'AGR',
        description: 'SHS 1–3 Agriculture (General Agric, Animal Husbandry, Crop Science)',
        classes: [
          { name: 'SHS 1 Agriculture', defaultArms: ['A'], capacity: 40, levelOrder: 16 },
          { name: 'SHS 2 Agriculture', defaultArms: ['A'], capacity: 40, levelOrder: 17 },
          { name: 'SHS 3 Agriculture', defaultArms: ['A'], capacity: 40, levelOrder: 18 },
        ],
        subjects: [
          ...SHS_CORE_SUBJECTS,
          { code: 'AGR-GEN', name: 'General Agriculture', isCore: false },
          { code: 'AGR-ANH', name: 'Animal Husbandry', isCore: false },
          { code: 'AGR-CRH', name: 'Crop Husbandry and Horticulture', isCore: false },
          { code: 'AGR-CHM', name: 'Chemistry', isCore: false },
          { code: 'AGR-EMH', name: 'Elective Mathematics', isCore: false },
        ],
      },
      {
        id: 'grp_shs_technical',
        name: 'Technical Studies',
        shortCode: 'TEC',
        description: 'SHS 1–3 Technical (Technical Drawing, Building, Woodwork, Metalwork, Electronics)',
        classes: [
          { name: 'SHS 1 Technical', defaultArms: ['A'], capacity: 40, levelOrder: 19 },
          { name: 'SHS 2 Technical', defaultArms: ['A'], capacity: 40, levelOrder: 20 },
          { name: 'SHS 3 Technical', defaultArms: ['A'], capacity: 40, levelOrder: 21 },
        ],
        subjects: [
          ...SHS_CORE_SUBJECTS,
          { code: 'TEC-TDR', name: 'Technical Drawing', isCore: false },
          { code: 'TEC-BCT', name: 'Building Construction', isCore: false },
          { code: 'TEC-WDW', name: 'Woodwork', isCore: false },
          { code: 'TEC-MTW', name: 'Metalwork', isCore: false },
          { code: 'TEC-AEL', name: 'Applied Electricity / Electronics', isCore: false },
          { code: 'TEC-PHY', name: 'Physics', isCore: false },
        ],
      },
    ],
  },
  {
    id: 'tertiary',
    title: 'Tertiary Education',
    badge: 'Faculties & Levels',
    subtitle: 'Select faculties / programmes (Level 100–400) & courses',
    description:
      'College, Polytechnic & University setup with academic faculties, Level 100–400 cohorts, and programme courses.',
    suggestedSchoolType: 'College and University',
    groupLabel: 'Faculty / Department',
    groups: [
      {
        id: 'grp_ter_cs',
        name: 'Computer Science & IT',
        shortCode: 'CS',
        description: 'BSc / HND Computer Science & Information Technology',
        classes: [
          { name: 'Level 100 CS & IT', defaultArms: ['A'], capacity: 60, levelOrder: 1 },
          { name: 'Level 200 CS & IT', defaultArms: ['A'], capacity: 60, levelOrder: 2 },
          { name: 'Level 300 CS & IT', defaultArms: ['A'], capacity: 60, levelOrder: 3 },
          { name: 'Level 400 CS & IT', defaultArms: ['A'], capacity: 60, levelOrder: 4 },
        ],
        subjects: [
          { code: 'CS101', name: 'Introduction to Programming', isCore: true },
          { code: 'CS102', name: 'Computer Architecture & Systems', isCore: true },
          { code: 'CS201', name: 'Data Structures & Algorithms', isCore: true },
          { code: 'CS202', name: 'Database Management Systems', isCore: true },
          { code: 'CS301', name: 'Software Engineering', isCore: true },
          { code: 'CS302', name: 'Computer Networks & Security', isCore: true },
          { code: 'CS303', name: 'Web & Mobile Application Development', isCore: false },
          { code: 'CS401', name: 'Artificial Intelligence & Data Science', isCore: false },
          { code: 'CS402', name: 'Final Year Project', isCore: true },
        ],
      },
      {
        id: 'grp_ter_bus',
        name: 'Business Administration',
        shortCode: 'BBA',
        description: 'Accounting, Finance, Marketing & Human Resource Management',
        classes: [
          { name: 'Level 100 Business', defaultArms: ['A'], capacity: 70, levelOrder: 5 },
          { name: 'Level 200 Business', defaultArms: ['A'], capacity: 70, levelOrder: 6 },
          { name: 'Level 300 Business', defaultArms: ['A'], capacity: 70, levelOrder: 7 },
          { name: 'Level 400 Business', defaultArms: ['A'], capacity: 70, levelOrder: 8 },
        ],
        subjects: [
          { code: 'BUS101', name: 'Principles of Management', isCore: true },
          { code: 'BUS102', name: 'Financial Accounting I', isCore: true },
          { code: 'BUS103', name: 'Business Communication', isCore: true },
          { code: 'BUS201', name: 'Microeconomics & Macroeconomics', isCore: true },
          { code: 'BUS202', name: 'Business Statistics', isCore: true },
          { code: 'BUS301', name: 'Corporate Finance', isCore: true },
          { code: 'BUS302', name: 'Human Resource Management', isCore: false },
          { code: 'BUS303', name: 'Marketing Management', isCore: false },
          { code: 'BUS401', name: 'Strategic Management & Ethics', isCore: true },
        ],
      },
      {
        id: 'grp_ter_health',
        name: 'Nursing & Health Sciences',
        shortCode: 'NHS',
        description: 'General Nursing, Midwifery & Allied Health Programmes',
        classes: [
          { name: 'Level 100 Nursing', defaultArms: ['A'], capacity: 50, levelOrder: 9 },
          { name: 'Level 200 Nursing', defaultArms: ['A'], capacity: 50, levelOrder: 10 },
          { name: 'Level 300 Nursing', defaultArms: ['A'], capacity: 50, levelOrder: 11 },
          { name: 'Level 400 Nursing', defaultArms: ['A'], capacity: 50, levelOrder: 12 },
        ],
        subjects: [
          { code: 'NUR101', name: 'Anatomy and Physiology', isCore: true },
          { code: 'NUR102', name: 'Fundamentals of Nursing', isCore: true },
          { code: 'NUR103', name: 'Microbiology & Infection Control', isCore: true },
          { code: 'NUR201', name: 'Pharmacology & Therapeutics', isCore: true },
          { code: 'NUR202', name: 'Medical-Surgical Nursing', isCore: true },
          { code: 'NUR301', name: 'Maternal & Child Health Nursing', isCore: true },
          { code: 'NUR302', name: 'Community Health Nursing', isCore: true },
          { code: 'NUR401', name: 'Nursing Research & Leadership', isCore: true },
        ],
      },
      {
        id: 'grp_ter_edu',
        name: 'Education Studies',
        shortCode: 'EDU',
        description: 'BEd / Diploma in Basic & Secondary Education',
        classes: [
          { name: 'Level 100 Education', defaultArms: ['A'], capacity: 60, levelOrder: 13 },
          { name: 'Level 200 Education', defaultArms: ['A'], capacity: 60, levelOrder: 14 },
          { name: 'Level 300 Education', defaultArms: ['A'], capacity: 60, levelOrder: 15 },
          { name: 'Level 400 Education', defaultArms: ['A'], capacity: 60, levelOrder: 16 },
        ],
        subjects: [
          { code: 'EDU101', name: 'Foundations of Education', isCore: true },
          { code: 'EDU102', name: 'Child Development & Psychology', isCore: true },
          { code: 'EDU201', name: 'Curriculum Studies & Design', isCore: true },
          { code: 'EDU202', name: 'Educational Measurement & Assessment', isCore: true },
          { code: 'EDU301', name: 'Pedagogy & Classroom Management', isCore: true },
          { code: 'EDU302', name: 'Educational Technology', isCore: false },
          { code: 'EDU401', name: 'Supported Teaching in Schools', isCore: true },
        ],
      },
      {
        id: 'grp_ter_eng',
        name: 'Engineering',
        shortCode: 'ENG',
        description: 'Civil, Electrical & Mechanical Engineering',
        classes: [
          { name: 'Level 100 Engineering', defaultArms: ['A'], capacity: 55, levelOrder: 17 },
          { name: 'Level 200 Engineering', defaultArms: ['A'], capacity: 55, levelOrder: 18 },
          { name: 'Level 300 Engineering', defaultArms: ['A'], capacity: 55, levelOrder: 19 },
          { name: 'Level 400 Engineering', defaultArms: ['A'], capacity: 55, levelOrder: 20 },
        ],
        subjects: [
          { code: 'ENG101', name: 'Engineering Mathematics I', isCore: true },
          { code: 'ENG102', name: 'Engineering Drawing & CAD', isCore: true },
          { code: 'ENG103', name: 'Applied Mechanics', isCore: true },
          { code: 'ENG201', name: 'Thermodynamics & Fluid Mechanics', isCore: true },
          { code: 'ENG202', name: 'Electrical Circuit Theory', isCore: true },
          { code: 'ENG301', name: 'Materials Science & Strength', isCore: true },
          { code: 'ENG302', name: 'Project Management for Engineers', isCore: false },
          { code: 'ENG401', name: 'Capstone Design Project', isCore: true },
        ],
      },
      {
        id: 'grp_ter_hum',
        name: 'Humanities & Social Sciences',
        shortCode: 'HSS',
        description: 'Economics, Sociology, Communication & Political Science',
        classes: [
          { name: 'Level 100 Humanities', defaultArms: ['A'], capacity: 65, levelOrder: 21 },
          { name: 'Level 200 Humanities', defaultArms: ['A'], capacity: 65, levelOrder: 22 },
          { name: 'Level 300 Humanities', defaultArms: ['A'], capacity: 65, levelOrder: 23 },
          { name: 'Level 400 Humanities', defaultArms: ['A'], capacity: 65, levelOrder: 24 },
        ],
        subjects: [
          { code: 'HSS101', name: 'Academic Writing & Rhetoric', isCore: true },
          { code: 'HSS102', name: 'Introduction to Sociology', isCore: true },
          { code: 'HSS201', name: 'Development Economics', isCore: true },
          { code: 'HSS202', name: 'Research Methods in Social Sciences', isCore: true },
          { code: 'HSS301', name: 'Public Policy & Governance', isCore: false },
          { code: 'HSS401', name: 'Dissertation / Long Essay', isCore: true },
        ],
      },
    ],
  },
  {
    id: 'tvet',
    title: 'Vocational & Technical (TVET)',
    badge: 'Trades & Modules',
    subtitle: 'Select trade departments & practical training modules',
    description:
      'TVET / Technical Institute setup organized by hands-on trades (Electrical, Building, Auto Mechanics, Hospitality, Fashion, ICT, Welding, Plumbing).',
    suggestedSchoolType: 'Technical and Vocational',
    groupLabel: 'Trade / Department',
    groups: [
      {
        id: 'grp_tvet_elec',
        name: 'Electrical Engineering',
        shortCode: 'ELT',
        description: 'Domestic & Industrial Electrical Installation and Solar PV',
        classes: [
          { name: 'Year 1 Electrical', defaultArms: ['A'], capacity: 35, levelOrder: 1 },
          { name: 'Year 2 Electrical', defaultArms: ['A'], capacity: 35, levelOrder: 2 },
          { name: 'Year 3 Electrical', defaultArms: ['A'], capacity: 35, levelOrder: 3 },
        ],
        subjects: [
          { code: 'TVET-MAT', name: 'Technical Mathematics', isCore: true },
          { code: 'TVET-ENG', name: 'English & Communication Skills', isCore: true },
          { code: 'TVET-ENT', name: 'Entrepreneurship', isCore: true },
          { code: 'ELT-INS', name: 'Electrical Installation & Wiring', isCore: true },
          { code: 'ELT-THR', name: 'Electrical Principles & Circuit Theory', isCore: true },
          { code: 'ELT-SOL', name: 'Solar PV Systems Installation', isCore: false },
          { code: 'ELT-MCH', name: 'Electrical Machines & Controls', isCore: false },
        ],
      },
      {
        id: 'grp_tvet_build',
        name: 'Building Construction',
        shortCode: 'BLD',
        description: 'Masonry, Blockwork, Plastering, Tiling & Architectural Drafting',
        classes: [
          { name: 'Year 1 Building Tech', defaultArms: ['A'], capacity: 35, levelOrder: 4 },
          { name: 'Year 2 Building Tech', defaultArms: ['A'], capacity: 35, levelOrder: 5 },
          { name: 'Year 3 Building Tech', defaultArms: ['A'], capacity: 35, levelOrder: 6 },
        ],
        subjects: [
          { code: 'TVET-MAT', name: 'Technical Mathematics', isCore: true },
          { code: 'TVET-ENT', name: 'Entrepreneurship', isCore: true },
          { code: 'BLD-DRW', name: 'Building & Technical Drawing', isCore: true },
          { code: 'BLD-MSN', name: 'Masonry & Blockwork Practice', isCore: true },
          { code: 'BLD-QSV', name: 'Quantity Surveying & Estimating', isCore: false },
          { code: 'BLD-TIL', name: 'Plastering & Tiling Technology', isCore: false },
        ],
      },
      {
        id: 'grp_tvet_auto',
        name: 'Auto Mechanics',
        shortCode: 'AUT',
        description: 'Automotive Engine, Transmission, Diagnostics & Auto-Electrical',
        classes: [
          { name: 'Year 1 Auto Mechanics', defaultArms: ['A'], capacity: 30, levelOrder: 7 },
          { name: 'Year 2 Auto Mechanics', defaultArms: ['A'], capacity: 30, levelOrder: 8 },
          { name: 'Year 3 Auto Mechanics', defaultArms: ['A'], capacity: 30, levelOrder: 9 },
        ],
        subjects: [
          { code: 'TVET-MAT', name: 'Technical Mathematics', isCore: true },
          { code: 'TVET-SAF', name: 'Workshop Safety & Tools', isCore: true },
          { code: 'AUT-ENG', name: 'Engine Mechanics & Servicing', isCore: true },
          { code: 'AUT-ELE', name: 'Auto-Electrical & Electronics', isCore: true },
          { code: 'AUT-TRN', name: 'Transmission, Brakes & Suspension', isCore: true },
          { code: 'AUT-DGN', name: 'Computerized Vehicle Diagnostics', isCore: false },
        ],
      },
      {
        id: 'grp_tvet_fashion',
        name: 'Fashion & Tailoring',
        shortCode: 'FSH',
        description: 'Garment Construction, Pattern Drafting & Textile Design',
        classes: [
          { name: 'Year 1 Fashion Design', defaultArms: ['A'], capacity: 35, levelOrder: 10 },
          { name: 'Year 2 Fashion Design', defaultArms: ['A'], capacity: 35, levelOrder: 11 },
          { name: 'Year 3 Fashion Design', defaultArms: ['A'], capacity: 35, levelOrder: 12 },
        ],
        subjects: [
          { code: 'TVET-ENT', name: 'Entrepreneurship', isCore: true },
          { code: 'FSH-PAT', name: 'Pattern Drafting & Cutting', isCore: true },
          { code: 'FSH-GRM', name: 'Garment Construction', isCore: true },
          { code: 'FSH-ILL', name: 'Fashion Illustration & Design', isCore: true },
          { code: 'FSH-TEX', name: 'Textile Science & Selection', isCore: false },
          { code: 'FSH-MIL', name: 'Millinery & Accessories', isCore: false },
        ],
      },
      {
        id: 'grp_tvet_hosp',
        name: 'Hospitality & Catering',
        shortCode: 'HSP',
        description: 'Food Preparation, Pastry, Baking & Hotel Operations',
        classes: [
          { name: 'Year 1 Hospitality', defaultArms: ['A'], capacity: 35, levelOrder: 13 },
          { name: 'Year 2 Hospitality', defaultArms: ['A'], capacity: 35, levelOrder: 14 },
          { name: 'Year 3 Hospitality', defaultArms: ['A'], capacity: 35, levelOrder: 15 },
        ],
        subjects: [
          { code: 'TVET-ENT', name: 'Entrepreneurship', isCore: true },
          { code: 'HSP-FPR', name: 'Food Preparation & Cookery', isCore: true },
          { code: 'HSP-BAK', name: 'Baking & Pastry Arts', isCore: true },
          { code: 'HSP-HYG', name: 'Food Safety & Hygiene', isCore: true },
          { code: 'HSP-FBS', name: 'Food & Beverage Service', isCore: false },
          { code: 'HSP-HSK', name: 'Housekeeping & Front Office', isCore: false },
        ],
      },
      {
        id: 'grp_tvet_carpentry',
        name: 'Carpentry & Joinery',
        shortCode: 'CRJ',
        description: 'Furniture Making, Woodwork Machines & Cabinet Construction',
        classes: [
          { name: 'Year 1 Carpentry', defaultArms: ['A'], capacity: 30, levelOrder: 16 },
          { name: 'Year 2 Carpentry', defaultArms: ['A'], capacity: 30, levelOrder: 17 },
          { name: 'Year 3 Carpentry', defaultArms: ['A'], capacity: 30, levelOrder: 18 },
        ],
        subjects: [
          { code: 'TVET-MAT', name: 'Technical Mathematics', isCore: true },
          { code: 'CRJ-DRW', name: 'Woodwork Drawing & Design', isCore: true },
          { code: 'CRJ-JNT', name: 'Joinery & Hand Tools Practice', isCore: true },
          { code: 'CRJ-CAB', name: 'Cabinet & Furniture Making', isCore: true },
          { code: 'CRJ-FIN', name: 'Wood Finishing & Polishing', isCore: false },
        ],
      },
      {
        id: 'grp_tvet_welding',
        name: 'Welding & Fabrication',
        shortCode: 'WLD',
        description: 'Arc Welding, MIG/TIG Fabrication & Metal Construction',
        classes: [
          { name: 'Year 1 Welding', defaultArms: ['A'], capacity: 30, levelOrder: 19 },
          { name: 'Year 2 Welding', defaultArms: ['A'], capacity: 30, levelOrder: 20 },
          { name: 'Year 3 Welding', defaultArms: ['A'], capacity: 30, levelOrder: 21 },
        ],
        subjects: [
          { code: 'TVET-SAF', name: 'Workshop Safety & Tools', isCore: true },
          { code: 'WLD-ARC', name: 'Manual Metal Arc Welding', isCore: true },
          { code: 'WLD-FAB', name: 'Sheet Metal & Structural Fabrication', isCore: true },
          { code: 'WLD-DRW', name: 'Metalwork Drawing & Blueprint Reading', isCore: true },
          { code: 'WLD-TIG', name: 'MIG / TIG Welding Practice', isCore: false },
        ],
      },
      {
        id: 'grp_tvet_plumbing',
        name: 'Plumbing & Gas Technology',
        shortCode: 'PLB',
        description: 'Water Supply, Sanitary Systems, Drainage & Pipefitting',
        classes: [
          { name: 'Year 1 Plumbing', defaultArms: ['A'], capacity: 30, levelOrder: 22 },
          { name: 'Year 2 Plumbing', defaultArms: ['A'], capacity: 30, levelOrder: 23 },
          { name: 'Year 3 Plumbing', defaultArms: ['A'], capacity: 30, levelOrder: 24 },
        ],
        subjects: [
          { code: 'TVET-MAT', name: 'Technical Mathematics', isCore: true },
          { code: 'PLB-PIP', name: 'Pipefitting & Water Supply Systems', isCore: true },
          { code: 'PLB-SAN', name: 'Sanitary Appliances & Drainage', isCore: true },
          { code: 'PLB-GAS', name: 'Gas Installation & Safety', isCore: false },
        ],
      },
      {
        id: 'grp_tvet_ict',
        name: 'ICT & Graphic Design',
        shortCode: 'ICT',
        description: 'Hardware Maintenance, Networking, Software & Multimedia Design',
        classes: [
          { name: 'Year 1 ICT & Design', defaultArms: ['A'], capacity: 40, levelOrder: 25 },
          { name: 'Year 2 ICT & Design', defaultArms: ['A'], capacity: 40, levelOrder: 26 },
          { name: 'Year 3 ICT & Design', defaultArms: ['A'], capacity: 40, levelOrder: 27 },
        ],
        subjects: [
          { code: 'TVET-ENG', name: 'English & Communication Skills', isCore: true },
          { code: 'ICT-HDW', name: 'Computer Hardware & Maintenance', isCore: true },
          { code: 'ICT-NET', name: 'Computer Networking Essentials', isCore: true },
          { code: 'ICT-GRD', name: 'Graphic Design & Multimedia', isCore: true },
          { code: 'ICT-WEB', name: 'Web Design & Digital Marketing', isCore: false },
        ],
      },
    ],
  },
];

export function getSuggestedTrackForSchoolType(schoolType?: SchoolType): EducationTrackId {
  switch (schoolType) {
    case 'Nursery and Kindergarten':
      return 'preschool_only';
    case 'Primary School':
      return 'preschool_primary';
    case 'Junior High School':
      return 'jhs_only';
    case 'Senior High School':
      return 'secondary';
    case 'College and University':
      return 'tertiary';
    case 'Technical and Vocational':
      return 'tvet';
    case 'Basic School':
    default:
      return 'basic_full';
  }
}

export function buildDepartmentsFromGroups(
  groups: TemplateGroupDef[],
  existingDepartments: AcademicDepartmentConfig[]
): AcademicDepartmentConfig[] {
  const byName = new Map<string, AcademicDepartmentConfig>();
  existingDepartments.forEach((d) => {
    const key = d.name.trim().toLowerCase();
    if (key) byName.set(key, { ...d });
  });

  groups.forEach((g, idx) => {
    const key = g.name.trim().toLowerCase();
    const existing = byName.get(key);
    if (existing) {
      byName.set(key, {
        ...existing,
        shortCode: existing.shortCode || g.shortCode,
        description: existing.description || g.description,
      });
    } else {
      byName.set(key, {
        id: `dept_${g.shortCode.toLowerCase()}_${idx + 1}`,
        name: g.name,
        shortCode: g.shortCode,
        description: g.description,
        order: byName.size + 1,
      });
    }
  });

  return Array.from(byName.values()).map((d, idx) => ({ ...d, order: idx + 1 }));
}
