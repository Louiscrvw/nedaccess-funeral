const VAULT_NAME = "NedAccessFuneralVault";
const VAULT_VERSION = 1;
const STORE_APPS = "applications";
const STORE_FILES = "pending_files";

function openVault() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(VAULT_NAME, VAULT_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_APPS)) {
        const apps = db.createObjectStore(STORE_APPS, { keyPath: "id" });
        apps.createIndex("updatedAt", "updatedAt", { unique: false });
        apps.createIndex("syncState", "syncState", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        const files = db.createObjectStore(STORE_FILES, { keyPath: "id" });
        files.createIndex("applicationId", "applicationId", { unique: false });
        files.createIndex("syncState", "syncState", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txComplete(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Transaction aborted"));
  });
}

async function saveApplication(record) {
  const db = await openVault();
  const tx = db.transaction(STORE_APPS, "readwrite");
  tx.objectStore(STORE_APPS).put(record);
  await txComplete(tx);
}

async function getApplication(id) {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_APPS, "readonly");
    const req = tx.objectStore(STORE_APPS).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function listApplications() {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_APPS, "readonly");
    const req = tx.objectStore(STORE_APPS).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function deleteApplication(id) {
  const db = await openVault();
  const tx = db.transaction(STORE_APPS, "readwrite");
  tx.objectStore(STORE_APPS).delete(id);
  await txComplete(tx);
}

async function queueFile(record) {
  const db = await openVault();
  const tx = db.transaction(STORE_FILES, "readwrite");
  tx.objectStore(STORE_FILES).put(record);
  await txComplete(tx);
}

async function listPendingFiles(applicationId) {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, "readonly");
    const store = tx.objectStore(STORE_FILES);
    const req = store.index("applicationId").getAll(applicationId);
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function markFileSynced(id) {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, "readwrite");
    const store = tx.objectStore(STORE_FILES);
    const req = store.get(id);
    req.onsuccess = () => {
      const row = req.result;
      if (!row) return resolve(null);
      row.syncState = "synced";
      store.put(row);
    };
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

window.NedVault = {
  saveApplication,
  getApplication,
  listApplications,
  deleteApplication,
  queueFile,
  listPendingFiles,
  markFileSynced,
};
