import type { LearningMaterial } from '../types/edugap';
import { fetchProtectedMaterialBlob } from './pdfCanvasRenderer';

const DB_NAME = 'edugap_offline_vault_v1';
const DB_VERSION = 1;
const STORE_NAME = 'lessons';

export interface OfflineSavedLesson {
  id: string;
  schoolId: string;
  studentId: string;
  materialId: string;
  subjectName: string;
  className: string;
  teacherName: string;
  material: LearningMaterial;
  attachmentBlob?: Blob;
  slideImageBlobs: Record<string, Blob>;
  savedAt: string;
  totalBytes: number;
}

function buildKey(schoolId: string, studentId: string, materialId: string): string {
  return `${schoolId}::${studentId || 'shared'}::${materialId}`;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Offline app storage is not supported on this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('by_school_student', ['schoolId', 'studentId'], { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open offline lesson vault.'));
  });
}

async function fetchBlobSafely(
  url?: string,
  schoolId?: string,
  materialId?: string
): Promise<Blob | undefined> {
  if (!url) return undefined;
  try {
    return await fetchProtectedMaterialBlob({ url, schoolId, materialId });
  } catch {
    return undefined;
  }
}

export async function saveLessonForOfflineInApp(params: {
  schoolId: string;
  studentId: string;
  material: LearningMaterial;
  subjectName: string;
  className: string;
  teacherName?: string;
}): Promise<OfflineSavedLesson> {
  const { schoolId, studentId, material, subjectName, className, teacherName } = params;
  const key = buildKey(schoolId, studentId, material.id);

  // Strip other students' submissions before persisting into local student offline vault
  const safeMaterial: LearningMaterial = {
    ...material,
    submissions: undefined,
  };

  let totalBytes = new Blob([JSON.stringify(safeMaterial)]).size;

  const attachmentBlob = await fetchBlobSafely(material.attachmentUrl, schoolId, material.id);
  if (attachmentBlob) {
    totalBytes += attachmentBlob.size;
  }

  const slideSources =
    material.recordedTeaching?.slides && material.recordedTeaching.slides.length > 0
      ? material.recordedTeaching.slides
      : material.slides || [];

  const slideImageBlobs: Record<string, Blob> = {};
  for (const slide of slideSources) {
    if (slide.imageUrl) {
      const blob = await fetchBlobSafely(slide.imageUrl, schoolId, material.id);
      if (blob) {
        slideImageBlobs[slide.id] = blob;
        totalBytes += blob.size;
      }
    }
  }

  const entry: OfflineSavedLesson = {
    id: key,
    schoolId,
    studentId: studentId || 'shared',
    materialId: material.id,
    subjectName,
    className,
    teacherName: teacherName || material.createdBy || 'Teacher',
    material: safeMaterial,
    ...(attachmentBlob ? { attachmentBlob } : {}),
    slideImageBlobs,
    savedAt: new Date().toISOString(),
    totalBytes,
  };

  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to save lesson to app vault.'));
  });
  db.close();

  return entry;
}

export async function getOfflineLesson(
  schoolId: string,
  studentId: string,
  materialId: string
): Promise<OfflineSavedLesson | null> {
  const db = await openVaultDb();
  const key = buildKey(schoolId, studentId, materialId);
  const result = await new Promise<OfflineSavedLesson | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve((req.result as OfflineSavedLesson | undefined) || null);
    req.onerror = () => reject(req.error || new Error('Failed to read offline lesson.'));
  });
  db.close();
  return result;
}

export async function listOfflineLessons(
  schoolId: string,
  studentId?: string
): Promise<OfflineSavedLesson[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openVaultDb();
  const entries = await new Promise<OfflineSavedLesson[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const all = (req.result as OfflineSavedLesson[]) || [];
      const filtered = all.filter(
        (item) =>
          item.schoolId === schoolId &&
          (!studentId || item.studentId === studentId || item.studentId === 'shared')
      );
      filtered.sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
      resolve(filtered);
    };
    req.onerror = () => reject(req.error || new Error('Failed to list offline lessons.'));
  });
  db.close();
  return entries;
}

export async function removeOfflineLesson(
  schoolId: string,
  studentId: string,
  materialId: string
): Promise<void> {
  const db = await openVaultDb();
  const key = buildKey(schoolId, studentId, materialId);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to remove offline lesson.'));
  });
  db.close();
}
