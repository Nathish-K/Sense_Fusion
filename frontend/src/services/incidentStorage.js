const DB_NAME = 'sensefusion-incident-recorder';
const DB_VERSION = 1;
const STORE_NAME = 'incidents';
const MAX_INCIDENTS = 100;
const RETENTION_DAYS = 90;

let databasePromise;

function openDatabase() {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error('Incident history requires IndexedDB, which is unavailable in this browser.'));
  }
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, {keyPath: 'id'});
        store.createIndex('startedAt', 'startedAt');
        store.createIndex('status', 'status');
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        databasePromise = null;
      };
      resolve(database);
    };
    request.onerror = () => {
      databasePromise = null;
      reject(request.error || new Error('Could not open browser incident storage.'));
    };
    request.onblocked = () => {
      databasePromise = null;
      reject(new Error('Incident storage is blocked by another open SenseFusion tab. Close older tabs and retry.'));
    };
  });
  return databasePromise;
}

function storageError(error) {
  if (error?.name === 'QuotaExceededError') {
    return new Error('Browser storage is full. Export or delete old incidents before recording more history.');
  }
  return error instanceof Error ? error : new Error('Incident storage failed unexpectedly.');
}

function transactionResult(database, mode, action) {
  return new Promise((resolve, reject) => {
    let result;
    const transaction = database.transaction(STORE_NAME, mode);
    const request = action(transaction.objectStore(STORE_NAME));
    if (request) {
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => reject(request.error || new Error('Incident storage request failed.'));
    }
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error || new Error('Incident storage transaction failed.'));
    transaction.onabort = () => reject(transaction.error || new Error('Incident storage transaction was aborted.'));
  });
}

export async function listIncidents() {
  try {
    const database = await openDatabase();
    const records = await transactionResult(database, 'readonly', store => store.getAll());
    return records.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  } catch (error) {
    throw storageError(error);
  }
}

export async function getIncident(id) {
  try {
    const database = await openDatabase();
    return await transactionResult(database, 'readonly', store => store.get(id));
  } catch (error) {
    throw storageError(error);
  }
}

export async function saveIncident(incident) {
  try {
    const database = await openDatabase();
    await transactionResult(database, 'readwrite', store => store.put(incident));
  } catch (error) {
    throw storageError(error);
  }
}

export async function deleteIncident(id) {
  try {
    const database = await openDatabase();
    await transactionResult(database, 'readwrite', store => store.delete(id));
  } catch (error) {
    throw storageError(error);
  }
}

export async function pruneIncidents(now = Date.now()) {
  const records = await listIncidents();
  const cutoff = now - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const retained = records.filter(record => record.status === 'active');
  const completed = records.filter(record => record.status !== 'active');
  const staleIds = completed
    .filter(record => Date.parse(record.updatedAt || record.startedAt) < cutoff)
    .map(record => record.id);
  const stale = new Set(staleIds);
  const remaining = completed.filter(record => !stale.has(record.id));
  const excess = Math.max(0, retained.length + remaining.length - MAX_INCIDENTS);
  const oldestFirst = remaining.slice().sort((a, b) =>
    String(a.startedAt).localeCompare(String(b.startedAt))
  );
  const excessIds = oldestFirst.slice(0, excess).map(record => record.id);
  const removeIds = [...new Set([...staleIds, ...excessIds])];
  if (!removeIds.length) return;
  try {
    const database = await openDatabase();
    await transactionResult(database, 'readwrite', store => {
      removeIds.forEach(id => store.delete(id));
      return null;
    });
  } catch (error) {
    throw storageError(error);
  }
}

export const INCIDENT_RETENTION = Object.freeze({
  maxIncidents: MAX_INCIDENTS,
  retentionDays: RETENTION_DAYS
});
