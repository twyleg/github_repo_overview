const storeName = "snapshots";

function openDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open("github-repo-overview", 1);
        request.onupgradeneeded = () => request.result.createObjectStore(storeName);
        request.onerror = request.onblocked = () => reject(new Error("Cannot open local cache"));
        request.onsuccess = () => resolve(request.result);
    });
}

async function transaction(mode, operation) {
    const db = await openDatabase();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, mode);
            tx.onabort = () => reject(tx.error);
            const result = operation(tx.objectStore(storeName));
            tx.oncomplete = () => resolve(result?.result);
        });
    } finally {
        db.close();
    }
}

export function read(key) {
    return transaction("readonly", store => store.get(key));
}

// Issue a new ticket before downloading, without touching the previous snapshot.
// A later refresh (even in another tab) or a clear invalidates outstanding writes.
export async function begin(key) {
    const ticket = crypto.randomUUID();
    await transaction("readwrite", store => store.put(ticket, ["pending", key]));
    return ticket;
}

export function commit(key, ticket, record) {
    return transaction("readwrite", store => {
        const pending = store.get(["pending", key]);
        pending.onsuccess = () => {
            if (pending.result !== ticket) return;
            store.put({ ...record, ticket }, key);
            store.delete(["pending", key]);
        };
    });
}

// Never repair a stale snapshot over a newer successful refresh.
export function replaceIfCurrent(key, ticket, record) {
    return transaction("readwrite", store => {
        const current = store.get(key);
        current.onsuccess = () => {
            if (current.result?.ticket !== ticket) return;
            if (record) store.put({ ...record, ticket }, key);
            else store.delete(key);
        };
    });
}

export function clearCache() {
    return transaction("readwrite", store => store.clear());
}
