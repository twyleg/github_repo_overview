import { datasets } from "../config.js";
import { createCipher } from "./encryption.js";
import * as db from "./indexed-db.js";

export function createCache(account, token, warn) {
    const ready = createCipher(account, token).catch(() => null);

    function forDataset(name) {
        const { version } = datasets[name];
        let cipher;
        let key;
        let ticket;

        async function read() {
            try {
                cipher = await ready;
                if (!cipher) return warn();
                key = await cipher.slot(name);
                const record = await db.read(key);
                if (!record) return;
                ticket = record.ticket;
                try {
                    const snapshot = await cipher.decrypt(name, version, record);
                    if (Array.isArray(snapshot.items) && snapshot.items.length === snapshot.count
                        && Number.isSafeInteger(snapshot.syncedAt) && snapshot.syncedAt <= Date.now()) {
                        return snapshot;
                    }
                } catch {
                    // Damaged or incompatible data is a miss for this dataset alone.
                }
                await db.replaceIfCurrent(key, ticket, null);
                ticket = null;
            } catch {
                warn();
            }
        }

        async function begin(signal) {
            if (!key || signal.aborted) return;
            try {
                return await db.begin(key);
            } catch {
                warn();
            }
        }

        function encrypt(items, syncedAt) {
            return cipher.encrypt(name, version, { items, syncedAt, count: items.length });
        }

        async function save(items, syncedAt, pending, signal) {
            if (!pending) return;
            try {
                const record = await encrypt(items, syncedAt);
                if (signal.aborted) return;
                await db.commit(key, pending, record);
                ticket = pending;
            } catch {
                warn();
            }
        }

        // Concurrent invitation accepts must persist in the order they were applied.
        let repairs = Promise.resolve();
        function repair(items, syncedAt) {
            if (!ticket) return;
            const current = ticket;
            repairs = repairs.then(async () => {
                await db.replaceIfCurrent(key, current, await encrypt(items, syncedAt));
            }).catch(warn);
            return repairs;
        }

        return { read, begin, save, repair };
    }

    return { forDataset, clear: db.clearCache };
}
