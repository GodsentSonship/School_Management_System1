import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  Employee,
  Exam,
  Invoice,
  PaymentRecord,
  PayrollRun,
  School,
  Student,
  StudentMark,
  Subject,
} from '../types/edugap';
import { formatDate, formatMoney } from './utils';

function safeAddImage(doc: jsPDF, dataUrl: string | undefined, x: number, y: number, w: number, h: number): boolean {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return false;
  try {
    const format = dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
    doc.addImage(dataUrl, format, x, y, w, h);
    return true;
  } catch {
    return false;
  }
}

function addSchoolHeader(doc: jsPDF, school: School, documentTitle: string) {
  doc.setFillColor(6, 78, 59); // Deep green #064e3b
  doc.rect(0, 0, 210, 28, 'F');
  doc.setFillColor(217, 119, 6); // Gold accent #d97706
  doc.rect(0, 28, 210, 1.5, 'F');

  let textX = 14;
  if (school.logoUrl) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(14, 4, 20, 20, 2, 2, 'F');
    if (safeAddImage(doc, school.logoUrl, 15, 5, 18, 18)) {
      textX = 38;
    }
  }

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text(school.name.toUpperCase(), textX, 12);

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `${school.address || school.town}, ${school.country} | Tel: ${school.phone} | Code: ${school.schoolCode}`,
    textX,
    18
  );
  doc.text(school.email || '', textX, 23);

  doc.setFontSize(10.5);
  doc.setFont('helvetica', 'bold');
  doc.text(documentTitle, 196, 15, { align: 'right' });

  doc.setTextColor(15, 23, 42);
}

export function downloadReportCardPdf(params: {
  school: School;
  student: Student;
  className: string;
  exam: Exam;
  academicYearName: string;
  termName: string;
  marks: StudentMark[];
  subjects: Subject[];
  attendanceSummary: { present: number; total: number };
  positionText?: string;
  headteacherComment?: string;
  classTeacherComment?: string;
}) {
  const {
    school,
    student,
    className,
    exam,
    academicYearName,
    termName,
    marks,
    subjects,
    attendanceSummary,
    positionText,
    headteacherComment,
    classTeacherComment,
  } = params;

  const doc = new jsPDF();
  addSchoolHeader(doc, school, 'TERMINAL REPORT CARD');

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text(`Student: ${student.firstName} ${student.lastName}`, 14, 38);
  doc.text(`Student ID: ${student.studentIdCode}`, 94, 38);

  doc.setFont('helvetica', 'normal');
  doc.text(`Class: ${className} (${student.classArm})`, 14, 44);
  doc.text(`Academic Year: ${academicYearName}`, 94, 44);
  doc.text(`Term / Exam: ${termName} — ${exam.title}`, 14, 50);
  doc.text(`Attendance: ${attendanceSummary.present} / ${attendanceSummary.total} days`, 94, 50);
  if (positionText && exam.showPosition) {
    doc.text(`Class Position: ${positionText}`, 14, 56);
  }

  // Student Passport Photo Frame
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.rect(170, 34, 26, 28, 'FD');
  if (!safeAddImage(doc, student.photoUrl, 170.5, 34.5, 25, 27)) {
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`${student.firstName[0] || ''}${student.lastName[0] || ''}`.toUpperCase(), 183, 49, { align: 'center' });
    doc.setTextColor(15, 23, 42);
  }

  const componentCols = school.assessmentComponents.map((c) => `${c.name} (${c.weight}%)`);
  const head = [['Subject', ...componentCols, 'Total (100%)', 'Grade', 'Remark']];

  const body = marks.map((m) => {
    const subj = subjects.find((s) => s.id === m.subjectId);
    const compVals = school.assessmentComponents.map((c) => String(m.componentScores[c.id] ?? 0));
    return [
      subj ? subj.name : m.subjectId,
      ...compVals,
      m.totalScore.toFixed(1),
      m.grade,
      m.remark,
    ];
  });

  const avg = marks.length
    ? (marks.reduce((acc, m) => acc + m.totalScore, 0) / marks.length).toFixed(1)
    : '0.0';

  autoTable(doc, {
    startY: 66,
    head,
    body,
    headStyles: { fillColor: [6, 78, 59], textColor: 255, fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 140;

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text(`Overall Average Score: ${avg}%`, 14, finalY + 10);
  if (school.reopeningDate) {
    doc.text(`Next Term Reopening Date: ${school.reopeningDate}`, 120, finalY + 10);
  }

  doc.setFont('helvetica', 'normal');
  doc.text(`Class Teacher's Remarks: ${classTeacherComment || 'Consistent effort demonstrated this term.'}`, 14, finalY + 18);
  doc.text(`Headteacher's Remarks: ${headteacherComment || `Approved by ${school.headteacherName}`}`, 14, finalY + 25);

  doc.line(14, finalY + 42, 74, finalY + 42);
  doc.line(130, finalY + 42, 190, finalY + 42);
  doc.setFontSize(8);
  doc.text('Class Teacher Signature', 14, finalY + 47);
  doc.text(`Headteacher (${school.headteacherName})`, 130, finalY + 47);

  doc.save(`ReportCard_${student.studentIdCode}_${termName.replace(/\s+/g, '_')}.pdf`);
}

export function downloadReceiptPdf(
  school: School,
  payment: PaymentRecord,
  invoice: Invoice | undefined,
  student: Student | undefined
) {
  const doc = new jsPDF();
  addSchoolHeader(doc, school, 'OFFICIAL PAYMENT RECEIPT');

  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text(`Receipt Reference: ${payment.reference}`, 14, 40);
  doc.text(`Status: ${payment.status.toUpperCase()}`, 145, 40);

  doc.setFont('helvetica', 'normal');
  doc.text(`Date Paid: ${formatDate(payment.paidAt)}`, 14, 47);
  doc.text(`Method: ${payment.method}`, 145, 47);
  doc.text(
    `Student: ${student ? `${student.firstName} ${student.lastName} (${student.studentIdCode})` : payment.studentId}`,
    14,
    54
  );
  doc.text(`Received By: ${payment.receivedBy}`, 14, 61);

  autoTable(doc, {
    startY: 70,
    head: [['Description', 'Invoice Ref', 'Amount Paid', 'Remaining Balance']],
    body: [
      [
        'School Fee Settlement',
        invoice ? invoice.invoiceNumber : payment.invoiceId,
        formatMoney(payment.amount, school.currency),
        invoice ? formatMoney(invoice.balance, school.currency) : '—',
      ],
    ],
    headStyles: { fillColor: [6, 78, 59], textColor: 255 },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 110;
  doc.setFontSize(8.5);
  doc.text(
    'Generated electronically by EDUGAP – Complete School Management System (G’GAP BUSINESS ENTERPRISE).',
    14,
    finalY + 14
  );

  doc.save(`Receipt_${payment.reference}.pdf`);
}

export function downloadInvoicePdf(school: School, invoice: Invoice, student: Student | undefined) {
  const doc = new jsPDF();
  addSchoolHeader(doc, school, 'STUDENT FEE INVOICE');

  doc.setFontSize(10);
  doc.text(`Invoice Number: ${invoice.invoiceNumber}`, 14, 40);
  doc.text(`Due Date: ${invoice.dueDate}`, 145, 40);
  doc.text(
    `Student: ${student ? `${student.firstName} ${student.lastName} (${student.studentIdCode})` : invoice.studentId}`,
    14,
    47
  );
  doc.text(`Status: ${invoice.status.toUpperCase()}`, 145, 47);

  autoTable(doc, {
    startY: 56,
    head: [['Fee Item', `Amount (${school.currency})`]],
    body: [
      ...invoice.items.map((item) => [item.label, formatMoney(item.amount, school.currency)]),
      ['Discount / Waiver', `-${formatMoney(invoice.discount, school.currency)}`],
      ['Scholarship Credit', `-${formatMoney(invoice.scholarship, school.currency)}`],
      ['Total Billed', formatMoney(invoice.totalAmount, school.currency)],
      ['Amount Paid', formatMoney(invoice.paidAmount, school.currency)],
      ['Outstanding Balance', formatMoney(invoice.balance, school.currency)],
    ],
    headStyles: { fillColor: [6, 78, 59], textColor: 255 },
  });

  doc.save(`Invoice_${invoice.invoiceNumber}.pdf`);
}

export function downloadStudentIdCardPdf(school: School, student: Student, className: string) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: [86, 54] });
  doc.setFillColor(6, 78, 59);
  doc.rect(0, 0, 86, 14, 'F');
  doc.setFillColor(217, 119, 6);
  doc.rect(0, 14, 86, 1, 'F');

  let headerX = 4;
  if (school.logoUrl) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(3, 2, 10, 10, 1.2, 1.2, 'F');
    if (safeAddImage(doc, school.logoUrl, 3.5, 2.5, 9, 9)) {
      headerX = 15;
    }
  }

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.text(school.name.slice(0, 28).toUpperCase(), headerX, 6.2);
  doc.setFontSize(5.8);
  doc.setFont('helvetica', 'normal');
  doc.text(`STUDENT IDENTITY CARD · ${school.schoolCode}`, headerX, 11);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(8.2);
  doc.setFont('helvetica', 'bold');
  doc.text(`${student.firstName} ${student.lastName}`.slice(0, 26), 4, 22);

  doc.setFontSize(6.8);
  doc.setFont('helvetica', 'normal');
  doc.text(`ID: ${student.studentIdCode}`, 4, 28);
  doc.text(`Class: ${className} (${student.classArm})`, 4, 33);
  doc.text(`Status: ${student.boardingStatus} · ${student.gender}`, 4, 38);
  doc.text(`Emergency: ${student.emergencyContactPhone}`, 4, 43);
  doc.text(`Valid: ${school.town}, ${school.country}`.slice(0, 34), 4, 48);

  // Student Photo on Right Side of ID Card
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(60.5, 18, 21.5, 25, 1.5, 1.5, 'FD');
  if (!safeAddImage(doc, student.photoUrl, 61, 18.5, 20.5, 24)) {
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(100, 116, 139);
    doc.text(`${student.firstName[0] || ''}${student.lastName[0] || ''}`.toUpperCase(), 71.2, 31.5, { align: 'center' });
  }
  doc.setFontSize(5.2);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text('AUTHORIZED ID', 71.2, 47.5, { align: 'center' });

  doc.save(`IDCard_${student.studentIdCode}.pdf`);
}

export function downloadAdmissionLetterPdf(school: School, student: Student, className: string) {
  const doc = new jsPDF();
  addSchoolHeader(doc, school, 'OFFICIAL ADMISSION LETTER');

  if (student.photoUrl) {
    doc.setDrawColor(203, 213, 225);
    doc.rect(170, 36, 26, 28);
    safeAddImage(doc, student.photoUrl, 170.5, 36.5, 25, 27);
  }

  doc.setFontSize(10.5);
  doc.text(`Date: ${formatDate(student.admissionDate)}`, 14, 42);
  doc.text(`Admission Number: ${student.studentIdCode}`, 14, 49);
  doc.setFont('helvetica', 'bold');
  doc.text(`Dear ${student.guardianName},`, 14, 60);

  doc.setFont('helvetica', 'normal');
  const paragraph = `We are pleased to inform you that ${student.firstName} ${student.lastName} has been offered admission to ${school.name} into ${className} (${student.classArm}) as a ${student.boardingStatus} student for the current academic session.`;
  doc.text(doc.splitTextToSize(paragraph, 180), 14, 70);

  doc.text(
    doc.splitTextToSize(
      `Please complete fee settlement using reference ${student.studentIdCode} via the Parent Portal or Bursar's office before school reopens.`,
      180
    ),
    14,
    92
  );

  doc.setFont('helvetica', 'bold');
  doc.text(school.headteacherName, 14, 124);
  doc.setFont('helvetica', 'normal');
  doc.text(`Headteacher / Principal, ${school.name}`, 14, 130);

  doc.save(`AdmissionLetter_${student.studentIdCode}.pdf`);
}

export function downloadBroadsheetPdf(
  school: School,
  title: string,
  headers: string[],
  rows: string[][]
) {
  const doc = new jsPDF({ orientation: 'landscape' });
  addSchoolHeader(doc, school, title);
  autoTable(doc, {
    startY: 36,
    head: [headers],
    body: rows,
    headStyles: { fillColor: [6, 78, 59], textColor: 255, fontSize: 8 },
    styles: { fontSize: 7.5 },
  });
  doc.save(`${title.replace(/\s+/g, '_')}.pdf`);
}

export function downloadFinancialStatementPdf(
  school: School,
  reportTitle: string,
  headers: string[],
  rows: string[][]
) {
  const doc = new jsPDF();
  addSchoolHeader(doc, school, reportTitle);
  autoTable(doc, {
    startY: 38,
    head: [headers],
    body: rows,
    headStyles: { fillColor: [6, 78, 59], textColor: 255, fontSize: 9 },
    styles: { fontSize: 8.5 },
  });
  doc.save(`${reportTitle.replace(/\s+/g, '_')}.pdf`);
}

export function downloadPayslipPdf(
  school: School,
  payroll: PayrollRun,
  item: PayrollRun['items'][number],
  employee?: Employee
) {
  const doc = new jsPDF();
  addSchoolHeader(doc, school, 'EMPLOYEE PAYSLIP');

  doc.setFontSize(10);
  doc.text(`Pay Period: ${payroll.month}`, 14, 40);
  doc.text(`Employee: ${item.employeeName}`, 14, 47);
  if (employee) {
    doc.text(`Staff ID: ${employee.employeeCode} · Department: ${employee.department}`, 14, 54);
  }
  doc.text(`Disbursement Method: ${item.paymentMethod}`, 14, 61);

  autoTable(doc, {
    startY: 70,
    head: [['Earnings & Deductions', `Amount (${school.currency})`]],
    body: [
      ['Basic Salary', formatMoney(item.basic, school.currency)],
      ['Allowances', formatMoney(item.allowances, school.currency)],
      ['Statutory & Other Deductions', `-${formatMoney(item.deductions, school.currency)}`],
      ['Net Payable Salary', formatMoney(item.netPay, school.currency)],
    ],
    headStyles: { fillColor: [6, 78, 59], textColor: 255 },
  });

  doc.save(`Payslip_${item.employeeName.replace(/\s+/g, '_')}_${payroll.month}.pdf`);
}
