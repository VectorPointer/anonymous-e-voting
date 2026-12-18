const DEFAULT_DB_NAME = "pti-crypto-core";
const DEFAULT_STORE_NAME = "sealed-identities";
const DEFAULT_DB_VERSION = 1;

function ensureIndexedDbAvailable() {
  if (typeof indexedDB === "undefined") {
    throw new Error("IndexedDB is only available in a browser context");
  }
}

function asUint8Array(value, label) {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  throw new TypeError(`${label} must be a Uint8Array, ArrayBuffer, or typed-array view`);
}

function openDatabase({ dbName = DEFAULT_DB_NAME, storeName = DEFAULT_STORE_NAME } = {}) {
  ensureIndexedDbAvailable();

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, DEFAULT_DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(storeName)) {
        db.createObjectStore(storeName, { keyPath: "id" });
      }
    };

    request.onerror = () => {
      reject(request.error ?? new Error("failed to open IndexedDB"));
    };

    request.onsuccess = () => {
      resolve(request.result);
    };
  });
}

function runRequest(request) {
  return new Promise((resolve, reject) => {
    request.onerror = () => {
      reject(request.error ?? new Error("IndexedDB request failed"));
    };
    request.onsuccess = () => {
      resolve(request.result);
    };
  });
}

function runTransaction(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => {
      reject(transaction.error ?? new Error("IndexedDB transaction failed"));
    };
    transaction.onabort = () => {
      reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
    };
  });
}

async function withStore(mode, options, action) {
  const { storeName = DEFAULT_STORE_NAME } = options ?? {};
  const db = await openDatabase(options);

  try {
    const transaction = db.transaction(storeName, mode);
    const store = transaction.objectStore(storeName);
    const result = await action(store);
    await runTransaction(transaction);
    return result;
  } finally {
    db.close();
  }
}

export async function saveSealedIdentity(
  identityId,
  sealedIdentity,
  options = {},
) {
  if (!identityId) {
    throw new Error("identityId is required");
  }

  const blob = asUint8Array(sealedIdentity, "sealedIdentity");
  const metadata = options.metadata ?? {};

  await withStore("readwrite", options, async (store) => {
    const record = {
      id: identityId,
      blob: blob.slice().buffer,
      metadata,
      updatedAt: Date.now(),
    };
    await runRequest(store.put(record));
  });
}

export async function loadSealedIdentity(identityId, options = {}) {
  if (!identityId) {
    throw new Error("identityId is required");
  }

  return withStore("readonly", options, async (store) => {
    const record = await runRequest(store.get(identityId));
    if (!record) {
      return null;
    }
    return {
      id: record.id,
      blob: new Uint8Array(record.blob),
      metadata: record.metadata ?? {},
      updatedAt: record.updatedAt ?? null,
    };
  });
}

export async function deleteSealedIdentity(identityId, options = {}) {
  if (!identityId) {
    throw new Error("identityId is required");
  }

  await withStore("readwrite", options, async (store) => {
    await runRequest(store.delete(identityId));
  });
}

export async function listSealedIdentities(options = {}) {
  return withStore("readonly", options, async (store) => {
    const records = await runRequest(store.getAll());
    return records.map((record) => ({
      id: record.id,
      metadata: record.metadata ?? {},
      updatedAt: record.updatedAt ?? null,
    }));
  });
}
