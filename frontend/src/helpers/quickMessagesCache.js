const MEMORY_CACHE = new Map();
const SESSION_SYNCED = new Set();

const buildCacheKey = (companyId, userId) =>
  `clezapp_quick_messages_${companyId || "0"}_${userId || "0"}`;

export const getCachedQuickMessages = (companyId, userId) => {
  const key = buildCacheKey(companyId, userId);
  if (MEMORY_CACHE.has(key)) {
    return MEMORY_CACHE.get(key);
  }
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      MEMORY_CACHE.set(key, parsed);
      return parsed;
    }
  } catch (e) {}
  return null;
};

export const setCachedQuickMessages = (companyId, userId, items) => {
  const key = buildCacheKey(companyId, userId);
  const normalized = Array.isArray(items) ? items : [];
  MEMORY_CACHE.set(key, normalized);
  SESSION_SYNCED.add(key);
  try {
    localStorage.setItem(key, JSON.stringify(normalized));
  } catch (e) {}
  try {
    window.dispatchEvent(
      new CustomEvent("quick-messages-cache-update", {
        detail: { companyId, userId, items: normalized },
      })
    );
  } catch (e) {}
  return normalized;
};

export const invalidateQuickMessagesCache = (companyId, userId) => {
  if (companyId && userId) {
    const key = buildCacheKey(companyId, userId);
    MEMORY_CACHE.delete(key);
    SESSION_SYNCED.delete(key);
    try {
      localStorage.removeItem(key);
    } catch (e) {}
  } else {
    MEMORY_CACHE.clear();
    SESSION_SYNCED.clear();
    try {
      Object.keys(localStorage).forEach((k) => {
        if (k.startsWith("clezapp_quick_messages_")) {
          localStorage.removeItem(k);
        }
      });
    } catch (e) {}
  }
};

export const isQuickMessagesSessionSynced = (companyId, userId) =>
  SESSION_SYNCED.has(buildCacheKey(companyId, userId));
