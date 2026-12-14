/**
 * API Module - Communication with Google Apps Script Web App
 */
(function (window) {
  'use strict';

  function checkConfigUrl() {
    const warning = document.getElementById("urlWarning");
    if (!warning) return;
    const url = getApiUrl();
    if (!url || url.includes("YOUR_") || url.includes("PASTE_")) {
      warning.classList.remove("hidden");
    } else {
      warning.classList.add("hidden");
    }
  }

  function getApiUrl() {
    let cfg = null;
    if (typeof window !== "undefined" && window.CONFIG) {
      cfg = window.CONFIG;
    } else if (typeof CONFIG !== "undefined") {
      cfg = CONFIG;
    }
    const url = (cfg && cfg.WEB_APP_URL ? cfg.WEB_APP_URL : "").trim();
    const cleanUrl = url.split("?")[0].split("#")[0];
    return cleanUrl;
  }

  const activeControllers = new Set();

  function updateGlobalLoadingBar() {
    let bar = document.getElementById("tbCreatorLoadingBar");
    if (!bar && document.body) {
      if (!document.getElementById("tbCreatorLoadingStyle")) {
        const st = document.createElement("style");
        st.id = "tbCreatorLoadingStyle";
        st.textContent = "@keyframes tbCreatorSweep{0%{left:-40%}100%{left:100%}}.tb-creator-loadbar{position:fixed;top:0;left:0;right:0;height:3px;z-index:99999;pointer-events:none;overflow:hidden;background:rgba(0,168,184,0.14);opacity:0;transition:opacity .15s ease;}.tb-creator-loadbar.active{opacity:1;}.tb-creator-loadbar::before{content:'';position:absolute;top:0;left:-40%;width:40%;height:100%;background:linear-gradient(90deg,transparent,#00a8b8,#0f766e,transparent);animation:tbCreatorSweep 1.05s cubic-bezier(.4,0,.2,1) infinite;}";
        document.head.appendChild(st);
      }
      bar = document.createElement("div");
      bar.id = "tbCreatorLoadingBar";
      bar.className = "tb-creator-loadbar";
      document.body.appendChild(bar);
    }
    if (bar) bar.classList.toggle("active", activeControllers.size > 0);
  }

  function abortAllRequests() {
    activeControllers.forEach(controller => {
      try {
        controller._manualAbort = true;
        controller.abort();
      } catch (e) {}
    });
    activeControllers.clear();
    updateGlobalLoadingBar();
  }

  /**
   * Universal POST request to Google Apps Script Web App
   * Uses text/plain to avoid CORS preflight options check
   */
  async function apiPost(payload, timeoutMs = 60000) {
    const apiUrl = getApiUrl();
    if (!apiUrl) {
      throw new Error("API URL is not configured. Please check config.js.");
    }

    const controller = new AbortController();
    activeControllers.add(controller);
    updateGlobalLoadingBar();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      let response;
      try {
        response = await fetch(apiUrl, {
          method: "POST",
          headers: {
            "Content-Type": "text/plain;charset=utf-8"
          },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
      } catch (firstErr) {
        if (firstErr && firstErr.name !== "AbortError") {
          await new Promise(r => setTimeout(r, 700));
          response = await fetch(apiUrl, {
            method: "POST",
            headers: {
              "Content-Type": "text/plain;charset=utf-8"
            },
            body: JSON.stringify(payload),
            signal: controller.signal
          });
        } else {
          throw firstErr;
        }
      }

      clearTimeout(timeoutId);
      activeControllers.delete(controller);
      updateGlobalLoadingBar();

      if (!response.ok) {
        throw new Error(`Server returned HTTP ${response.status}`);
      }

      const result = await response.json();
      return result;
    } catch (err) {
      clearTimeout(timeoutId);
      activeControllers.delete(controller);
      updateGlobalLoadingBar();
      if (err.name === 'AbortError') {
        if (controller._manualAbort) {
          const cancelledErr = new Error("Request cancelled.");
          cancelledErr.isCancelled = true;
          throw cancelledErr;
        }
        throw new Error("Request timed out. Please check your internet connection.");
      }
      throw err;
    }
  }

  window.AppApi = {
    checkConfigUrl,
    getApiUrl,
    apiPost,
    abortAllRequests
  };

  // Global fallbacks for backwards compatibility
  window.checkConfigUrl = checkConfigUrl;
  window.getApiUrl = getApiUrl;
})(window);
