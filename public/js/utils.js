export const $ = (id) => document.getElementById(id);

const PERSIAN_ZERO = 0x06f0;
const ARABIC_ZERO = 0x0660;

/** Converts Persian/Arabic digits to Latin and drops everything else. */
export const normalizeCode = (value) =>
    value
        .replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - PERSIAN_ZERO)
        .replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - ARABIC_ZERO)
        .replace(/\D/g, '')
        .slice(0, 6);

export const randomCode = () => String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));

export const formatDuration = (seconds) =>
    [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':');

/** sessionStorage can throw in private mode; the app must work without it. */
export const storage = {
    get(key) {
        try { return sessionStorage.getItem(key); } catch { return null; }
    },
    set(key, value) {
        try { sessionStorage.setItem(key, value); } catch { /* optional */ }
    },
};
