const encoder = new TextEncoder();
const context = "github-repo-overview";

export async function createCipher(account, token) {
    const key = await crypto.subtle.importKey("raw", encoder.encode(token), "HKDF", false,
        ["deriveKey", "deriveBits"]);
    const hkdf = (salt, purpose) => ({
        name: "HKDF", hash: "SHA-256", salt,
        info: encoder.encode(`${context}/${account}/${purpose}`),
    });

    // A separate derivation gives each account, token and dataset an opaque lookup key.
    async function slot(dataset) {
        return crypto.subtle.deriveBits(hkdf(new Uint8Array(), "lookup/" + dataset), key, 256);
    }

    async function parameters(dataset, version, salt, iv) {
        const aes = await crypto.subtle.deriveKey(hkdf(salt, "encryption"), key,
            { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
        const additionalData = encoder.encode(JSON.stringify([context, account, dataset, version]));
        return [{ name: "AES-GCM", iv, additionalData }, aes];
    }

    async function encrypt(dataset, version, snapshot) {
        const salt = crypto.getRandomValues(new Uint8Array(32));
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const params = await parameters(dataset, version, salt, iv);
        const data = await crypto.subtle.encrypt(...params, encoder.encode(JSON.stringify(snapshot)));
        return { version, salt, iv, data };
    }

    async function decrypt(dataset, version, record) {
        if (record.version !== version) throw new Error("Incompatible cache");
        const params = await parameters(dataset, version, record.salt, record.iv);
        const data = await crypto.subtle.decrypt(...params, record.data);
        return JSON.parse(new TextDecoder().decode(data));
    }

    return { slot, encrypt, decrypt };
}
