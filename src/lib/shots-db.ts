export type Shot = {
  id: string;
  createdAt: number;
  blob: Blob;
  markCount: number;
};

const DB_NAME = "punto";
const STORE = "shots";
const MAX_SHOTS = 24;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error ?? new Error("No se pudo abrir la galería"));
  });
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Error de galería"));
  });
}

export async function listShots(): Promise<Shot[]> {
  const db = await openDb();
  try {
    const rows = await request(db.transaction(STORE, "readonly").objectStore(STORE).getAll());
    return (rows as Shot[]).sort((a, b) => b.createdAt - a.createdAt);
  } finally {
    db.close();
  }
}

export async function addShot(shot: Shot): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      store.put(shot);
      const getReq = store.getAll();
      getReq.onsuccess = () => {
        const all = (getReq.result as Shot[]).sort((a, b) => b.createdAt - a.createdAt);
        for (const row of all.slice(MAX_SHOTS)) store.delete(row.id);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("No se pudo guardar"));
      tx.onabort = () => reject(tx.error ?? new Error("Guardado cancelado"));
    });
  } finally {
    db.close();
  }
}

export async function deleteShot(id: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("No se pudo borrar"));
      tx.onabort = () => reject(tx.error ?? new Error("No se pudo borrar"));
    });
  } finally {
    db.close();
  }
}
