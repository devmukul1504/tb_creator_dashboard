/**
 * Cache Module - Local caching of dashboard transactions and summary
 */
(function (window) {
  'use strict';

  const CACHE_KEY_PREFIX = "testbook_influencer_cache_v2_";
  const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes local TTL for instant UI, always re-synced live

  function getCacheKey(email) {
    return CACHE_KEY_PREFIX + (email || "").toLowerCase().trim();
  }

  function loadCachedData(email) {
    try {
      const raw = localStorage.getItem(getCacheKey(email));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (Date.now() - parsed.timestamp > CACHE_TTL_MS) {
        localStorage.removeItem(getCacheKey(email));
        return null;
      }
      return parsed;
    } catch (e) {
      console.warn("Error reading cache", e);
      return null;
    }
  }

  function saveCachedData(email, data) {
    try {
      const obj = {
        timestamp: Date.now(),
        data: data
      };
      localStorage.setItem(getCacheKey(email), JSON.stringify(obj));
    } catch (e) {
      console.warn("Error saving cache", e);
    }
  }

  function clearCachedData(email) {
    try {
      localStorage.removeItem(getCacheKey(email));
    } catch (e) {}
  }

  function clearAllCache() {
    try {
      const keysToRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith("testbook_influencer_cache_")) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach(k => localStorage.removeItem(k));
    } catch (e) {}
  }

  window.AppCache = {
    loadCachedData,
    saveCachedData,
    clearCachedData,
    clearAllCache
  };

  // Global fallbacks
  window.loadCachedData = loadCachedData;
  window.saveCachedData = saveCachedData;
})(window);
