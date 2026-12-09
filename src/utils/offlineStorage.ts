import { QrisScanRecord, WorkbookData } from '../types/spreadsheet';

const DB_NAME = 'SheetQROfflineDB';
const DB_VERSION = 1;
const STORE_WORKBOOKS = 'workbooks';
const STORE_META = 'meta';
const STORE_SCANS = 'scans';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_WORKBOOKS)) {
        db.createObjectStore(STORE_WORKBOOKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_SCANS)) {
        db.createObjectStore(STORE_SCANS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveActiveWorkbook(workbook: WorkbookData): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_WORKBOOKS, STORE_META], 'readwrite');
      tx.objectStore(STORE_WORKBOOKS).put(workbook);
      tx.objectStore(STORE_META).put({ key: 'activeWorkbookId', value: workbook.id });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback gracefully if private browsing restricts IndexedDB
  }
}

export async function saveWorkbookRecord(workbook: WorkbookData): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_WORKBOOKS, 'readwrite');
      tx.objectStore(STORE_WORKBOOKS).put(workbook);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function loadActiveWorkbook(): Promise<WorkbookData | null> {
  try {
    const db = await openDb();
    const activeId = await new Promise<string | null>((resolve) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get('activeWorkbookId');
      req.onsuccess = () => resolve(req.result?.value ?? null);
      req.onerror = () => resolve(null);
    });
    if (!activeId) return null;

    return await new Promise<WorkbookData | null>((resolve) => {
      const tx = db.transaction(STORE_WORKBOOKS, 'readonly');
      const req = tx.objectStore(STORE_WORKBOOKS).get(activeId);
      req.onsuccess = () => resolve((req.result as WorkbookData) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function listSavedWorkbooks(): Promise<WorkbookData[]> {
  try {
    const db = await openDb();
    return await new Promise<WorkbookData[]>((resolve) => {
      const tx = db.transaction(STORE_WORKBOOKS, 'readonly');
      const req = tx.objectStore(STORE_WORKBOOKS).getAll();
      req.onsuccess = () => {
        const list = (req.result as WorkbookData[]) || [];
        list.sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(list);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function deleteSavedWorkbook(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_WORKBOOKS, 'readwrite');
      tx.objectStore(STORE_WORKBOOKS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export async function saveScanRecord(record: QrisScanRecord): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_SCANS, 'readwrite');
      tx.objectStore(STORE_SCANS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export async function listScanRecords(): Promise<QrisScanRecord[]> {
  try {
    const db = await openDb();
    return await new Promise<QrisScanRecord[]>((resolve) => {
      const tx = db.transaction(STORE_SCANS, 'readonly');
      const req = tx.objectStore(STORE_SCANS).getAll();
      req.onsuccess = () => {
        const list = (req.result as QrisScanRecord[]) || [];
        list.sort((a, b) => b.timestamp - a.timestamp);
        resolve(list.slice(0, 50));
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}
