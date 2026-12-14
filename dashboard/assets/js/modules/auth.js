/**
 * Auth Module - Email OTP Authentication & Session Management
 */
(function (window) {
  'use strict';

  let currentUser = null;
  let currentSessionToken = null;
  let otpStep = 'email'; // 'email' | 'otp'
  let resendTimer = null;

  function getCurrentUser() {
    return currentUser;
  }

  function getCurrentSessionToken() {
    return currentSessionToken;
  }

  function setCurrentUser(user, token) {
    currentUser = user;
    currentSessionToken = token;
  }

  function setLoginButtonText(text) {
    const btnText = document.querySelector("#loginSubmitBtn .btn-text");
    if (btnText) btnText.textContent = text;
  }

  function startResendCooldown(seconds = 30) {
    const resendBtn = document.getElementById("resendOtpBtn");
    if (!resendBtn) return;
    if (resendTimer) clearInterval(resendTimer);

    let remaining = seconds;
    resendBtn.disabled = true;
    resendBtn.textContent = `Resend OTP (${remaining}s)`;

    resendTimer = setInterval(() => {
      remaining--;
      if (remaining <= 0) {
        clearInterval(resendTimer);
        resendTimer = null;
        resendBtn.disabled = false;
        resendBtn.textContent = "Resend OTP";
      } else {
        resendBtn.textContent = `Resend OTP (${remaining}s)`;
      }
    }, 1000);
  }

  function resetOtpLoginStep() {
    otpStep = 'email';
    if (resendTimer) {
      clearInterval(resendTimer);
      resendTimer = null;
    }

    const emailInput = document.getElementById("loginEmail");
    const otpInput = document.getElementById("loginOtp");
    const otpGroup = document.getElementById("otpStepGroup");
    const errorBox = document.getElementById("loginError");
    const successBox = document.getElementById("loginSuccess");
    const resendBtn = document.getElementById("resendOtpBtn");

    if (emailInput) emailInput.readOnly = false;
    if (otpInput) {
      otpInput.value = "";
      otpInput.required = false;
    }
    if (otpGroup) otpGroup.classList.add("hidden");
    if (errorBox) errorBox.classList.add("hidden");
    if (successBox) successBox.classList.add("hidden");
    if (resendBtn) {
      resendBtn.disabled = false;
      resendBtn.textContent = "Resend OTP";
    }
    setLoginButtonText("Send OTP to Email");
  }

  async function requestOtpForEmail(email) {
    const errorBox = document.getElementById("loginError");
    const successBox = document.getElementById("loginSuccess");
    const submitBtn = document.getElementById("loginSubmitBtn");

    if (errorBox) errorBox.classList.add("hidden");
    if (successBox) successBox.classList.add("hidden");
    if (window.AppUI) window.AppUI.setButtonLoading(submitBtn, true);

    try {
      const result = await window.AppApi.apiPost({
        action: "requestOtp",
        email: email
      });

      if (result.status === "success") {
        otpStep = 'otp';
        const emailInput = document.getElementById("loginEmail");
        const otpGroup = document.getElementById("otpStepGroup");
        const otpInput = document.getElementById("loginOtp");

        if (emailInput) emailInput.readOnly = true;
        if (otpGroup) otpGroup.classList.remove("hidden");
        if (otpInput) {
          otpInput.required = true;
          otpInput.value = "";
          otpInput.focus();
        }
        setLoginButtonText("Verify & Sign In");

        if (successBox) {
          successBox.textContent = result.message || `OTP sent to ${email}`;
          successBox.classList.remove("hidden");
        }
        startResendCooldown(60);
      } else {
        if (errorBox) {
          errorBox.textContent = result.message || "Unable to send OTP. Please try again.";
          errorBox.classList.remove("hidden");
        }
      }
    } catch (err) {
      console.error("Request OTP Error:", err);
      if (errorBox) {
        errorBox.textContent = "Unable to connect right now. Please try again.";
        errorBox.classList.remove("hidden");
      }
    } finally {
      if (window.AppUI) window.AppUI.setButtonLoading(submitBtn, false);
    }
  }

  async function handleLoginSubmit(event) {
    if (event) event.preventDefault();

    const emailInput = document.getElementById("loginEmail");
    const otpInput = document.getElementById("loginOtp");
    const errorBox = document.getElementById("loginError");
    const successBox = document.getElementById("loginSuccess");
    const submitBtn = document.getElementById("loginSubmitBtn");

    const email = emailInput ? emailInput.value.trim().toLowerCase() : "";
    if (!email) {
      if (errorBox) {
        errorBox.textContent = "Please enter your registered email address.";
        errorBox.classList.remove("hidden");
      }
      return;
    }

    if (otpStep === 'email') {
      await requestOtpForEmail(email);
      return;
    }

    const otp = otpInput ? otpInput.value.trim() : "";
    if (!otp) {
      if (errorBox) {
        errorBox.textContent = "Please enter the 6-digit OTP sent to your email.";
        errorBox.classList.remove("hidden");
      }
      return;
    }

    if (errorBox) errorBox.classList.add("hidden");
    if (successBox) successBox.classList.add("hidden");
    if (window.AppUI) window.AppUI.setButtonLoading(submitBtn, true);

    try {
      const result = await window.AppApi.apiPost({
        action: "verifyOtp",
        email: email,
        otp: otp
      });

      if (result.status === "success" && result.sessionToken) {
        currentUser = result.user;
        currentSessionToken = result.sessionToken;
        localStorage.setItem("influencer_user", JSON.stringify(currentUser));
        localStorage.setItem("influencer_token", currentSessionToken);

        resetOtpLoginStep();
        routeAuthenticatedUser(result);
      } else {
        if (errorBox) {
          errorBox.textContent = result.message || "Invalid or expired OTP.";
          errorBox.classList.remove("hidden");
        }
      }
    } catch (err) {
      console.error("Verify OTP Error:", err);
      if (errorBox) {
        errorBox.textContent = "Unable to verify right now. Please try again.";
        errorBox.classList.remove("hidden");
      }
    } finally {
      if (window.AppUI) window.AppUI.setButtonLoading(submitBtn, false);
    }
  }

  async function resendLoginOtp() {
    const emailInput = document.getElementById("loginEmail");
    const email = emailInput ? emailInput.value.trim().toLowerCase() : "";
    if (!email) return;
    await requestOtpForEmail(email);
  }

  function handleLogout() {
    const tokenToRevoke = currentSessionToken || localStorage.getItem("influencer_token") || sessionStorage.getItem("influencer_token");
    if (window.AppApi && window.AppApi.abortAllRequests) {
      window.AppApi.abortAllRequests();
    }
    if (tokenToRevoke && window.AppApi && window.AppApi.apiPost) {
      try {
        window.AppApi.apiPost({ action: "logout", sessionToken: tokenToRevoke }).catch(() => {});
      } catch (e) {}
    }
    if (window.AppUI) window.AppUI.closeMobileMenu();
    if (window.AppTable && window.AppTable.resetTableState) {
      window.AppTable.resetTableState();
    }
    if (window.AppDashboard && window.AppDashboard.resetDashboardState) {
      window.AppDashboard.resetDashboardState();
    }
    if (window.AppAnalytics && window.AppAnalytics.resetAnalytics) {
      window.AppAnalytics.resetAnalytics();
    }
    if (window.AppCache && window.AppCache.clearAllCache) {
      window.AppCache.clearAllCache();
    }
    currentUser = null;
    currentSessionToken = null;
    try {
      localStorage.removeItem("influencer_user");
      localStorage.removeItem("influencer_token");
      localStorage.removeItem("influencer_portal_state");
    } catch (e) {}
    try { sessionStorage.clear(); } catch (e) {
      sessionStorage.removeItem("influencer_user");
      sessionStorage.removeItem("influencer_token");
      sessionStorage.removeItem("influencer_portal_state");
    }

    resetOtpLoginStep();

    const dashSection = document.getElementById("dashboardSection");
    const onboardingSection = document.getElementById("onboardingSection");
    const loginSection = document.getElementById("loginSection");

    if (dashSection) {
      dashSection.classList.remove("active");
      dashSection.classList.add("hidden");
    }
    if (onboardingSection) {
      onboardingSection.classList.remove("active");
      onboardingSection.classList.add("hidden");
    }
    if (document.body && document.body.dataset.portalMode === "onboarding") {
      window.location.replace("dashboard/");
      return;
    }

    if (loginSection) {
      loginSection.classList.remove("hidden");
      loginSection.classList.add("active");
    }
  }

  function getOnboardingPortalUrl() {
    const path = window.location.pathname || "";
    if (/\/dashboard(\/|$)/.test(path)) return "../onboard.html";
    return "onboard.html";
  }

  function getDashboardPortalUrl() {
    const path = window.location.pathname || "";
    if (path.indexOf("onboard.html") !== -1) return "dashboard/index.html";
    return "index.html";
  }

  function saveCachedPortalState(payload) {
    try {
      if (!payload || !currentUser || !currentUser.email) return;
      const cacheObj = {
        email: String(currentUser.email).trim().toLowerCase(),
        creatorType: payload.creatorType || (payload.user && payload.user.creatorType) || currentUser.creatorType || "commission",
        onboardingStatus: payload.onboardingStatus || currentUser.onboardingStatus || "COMPLETED",
        statusMessage: payload.statusMessage || "",
        fieldsToUpdate: payload.fieldsToUpdate || null,
        requiresAgreementResign: payload.requiresAgreementResign !== false,
        existingDetails: payload.existingDetails || null,
        agreementUrl: payload.agreementUrl || "",
        agreementDownloadUrl: payload.agreementDownloadUrl || ""
      };
      localStorage.setItem("influencer_portal_state", JSON.stringify(cacheObj));
    } catch (e) {}
  }

  function loadCachedPortalState(email) {
    try {
      const raw = localStorage.getItem("influencer_portal_state") || sessionStorage.getItem("influencer_portal_state");
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !email || parsed.email !== String(email).trim().toLowerCase()) return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function routeAuthenticatedUser(result) {
    const creatorType = (result && (result.creatorType || (result.user && result.user.creatorType))) || (currentUser && currentUser.creatorType) || "commission";
    const isOnboardingPortal = !!(document.body && document.body.dataset.portalMode === "onboarding");
    const obStatus = (result && result.onboardingStatus) || (currentUser && currentUser.onboardingStatus) || "COMPLETED";

    if (result && (result.onboardingStatus || result.fieldsToUpdate || result.existingDetails)) {
      saveCachedPortalState(result);
    }

    if (obStatus !== "COMPLETED") {
      if (!isOnboardingPortal) {
        window.location.replace(getOnboardingPortalUrl());
        return;
      }
      if (window.AppOnboarding) {
        window.AppOnboarding.showOnboarding({
          onboardingStatus: obStatus,
          statusMessage: (result && result.statusMessage) || "",
          fieldsToUpdate: (result && result.fieldsToUpdate) || null,
          requiresAgreementResign: result ? result.requiresAgreementResign !== false : true,
          existingDetails: (result && result.existingDetails) || null,
          agreementUrl: (result && result.agreementUrl) || "",
          agreementDownloadUrl: (result && result.agreementDownloadUrl) || ""
        }, currentUser);
      }
      return;
    }

    if (isOnboardingPortal) {
      const targetUrl = creatorType === "fixed" ? (getDashboardPortalUrl() + "#profile") : getDashboardPortalUrl();
      window.location.replace(targetUrl);
      return;
    }

    if (window.AppDashboard) {
      window.AppDashboard.showDashboard();
    }
  }

  async function handleRequestOtp(event) {
    if (event) event.preventDefault();
    const emailInput = document.getElementById("loginEmail");
    const errorBox = document.getElementById("loginError");
    const reqBtn = document.getElementById("requestOtpBtn");
    const email = emailInput ? emailInput.value.trim().toLowerCase() : "";
    if (!email) return;
    if (errorBox) errorBox.classList.add("hidden");
    if (window.AppUI) window.AppUI.setButtonLoading(reqBtn, true);
    try {
      const result = await window.AppApi.apiPost({ action: "requestOtp", email });
      if (result.status === "success") {
        otpStep = "otp";
        const emailForm = document.getElementById("loginEmailForm");
        const otpForm = document.getElementById("loginOtpForm");
        const disp = document.getElementById("otpTargetEmailDisplay");
        const info = document.getElementById("otpSuccessInfo");
        if (emailForm) emailForm.classList.add("hidden");
        if (otpForm) otpForm.classList.remove("hidden");
        if (disp) disp.textContent = email;
        if (info) {
          info.textContent = result.message || "OTP sent! Check your registered email.";
          info.classList.remove("hidden");
        }
        startResendCooldown(30);
      } else if (errorBox) {
        errorBox.textContent = result.message || "Unable to send OTP.";
        errorBox.classList.remove("hidden");
      }
    } catch (err) {
      console.error("Resend OTP Error:", err);
      if (errorBox) {
        errorBox.textContent = "Unable to connect right now. Please try again.";
        errorBox.classList.remove("hidden");
      }
    } finally {
      if (window.AppUI) window.AppUI.setButtonLoading(reqBtn, false);
    }
  }

  async function handleVerifyOtp(event) {
    if (event) event.preventDefault();
    const emailInput = document.getElementById("loginEmail");
    const otpInput = document.getElementById("loginOtp");
    const errBox = document.getElementById("otpError") || document.getElementById("loginError");
    const btn = document.getElementById("verifyOtpBtn");
    const email = emailInput ? emailInput.value.trim().toLowerCase() : "";
    const otp = otpInput ? otpInput.value.trim() : "";
    if (!email || !otp) return;
    if (errBox) errBox.classList.add("hidden");
    if (window.AppUI) window.AppUI.setButtonLoading(btn, true);
    try {
      const result = await window.AppApi.apiPost({ action: "verifyOtp", email, otp });
      if (result.status === "success" && result.sessionToken) {
        currentUser = result.user;
        currentSessionToken = result.sessionToken;
        localStorage.setItem("influencer_user", JSON.stringify(currentUser));
        localStorage.setItem("influencer_token", currentSessionToken);
        if (result.onboardingProfile && window.AppCache && window.AppCache.saveCachedData && currentUser && currentUser.email) {
          window.AppCache.saveCachedData(currentUser.email, { onboardingDetails: result.onboardingProfile });
        }
        routeAuthenticatedUser(result);
      } else if (errBox) {
        errBox.textContent = result.message || "Invalid or expired OTP.";
        errBox.classList.remove("hidden");
      }
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message || "Network error. Please try again.";
        errBox.classList.remove("hidden");
      }
    } finally {
      if (window.AppUI) window.AppUI.setButtonLoading(btn, false);
    }
  }

  async function initOnboardingPortalAuth() {
    const isOnboardingPortal = !!(document.body && document.body.dataset.portalMode === "onboarding");
    const params = new URLSearchParams(window.location.search);
    const inviteToken = params.get("invite") || "";

    if (inviteToken) {
      const banner = document.getElementById("inviteLoadingBanner");
      const errBox = document.getElementById("loginError");
      const revealLoginOnFail = () => {
        if (banner) banner.classList.add("hidden");
        const errActions = document.getElementById("inviteErrorActions");
        if (errActions) errActions.classList.remove("hidden");
        const hideStyle = document.getElementById("inviteHideLoginStyle");
        if (hideStyle) hideStyle.remove();
      };
      if (banner) banner.classList.remove("hidden");
      try {
        const res = await window.AppApi.apiPost({ action: "verifyInviteToken", inviteToken });
        if (res.status === "success" && res.sessionToken) {
          revealLoginOnFail();
          currentUser = res.user;
          currentSessionToken = res.sessionToken;
          localStorage.setItem("influencer_user", JSON.stringify(currentUser));
          localStorage.setItem("influencer_token", currentSessionToken);
          try { window.history.replaceState({}, document.title, window.location.pathname); } catch (e) {}
          routeAuthenticatedUser(res);
          return;
        } else {
          revealLoginOnFail();
          if (errBox) {
            errBox.textContent = res.message || "This temporary link is invalid or expired. Please sign in with OTP.";
            errBox.classList.remove("hidden");
          }
        }
      } catch (err) {
        revealLoginOnFail();
        if (errBox) {
          errBox.textContent = "Unable to verify link. Please sign in with OTP.";
          errBox.classList.remove("hidden");
        }
      }
      return;
    }

    if (!isOnboardingPortal) return;

    const savedUserRaw = localStorage.getItem("influencer_user") || sessionStorage.getItem("influencer_user");
    const savedToken = localStorage.getItem("influencer_token") || sessionStorage.getItem("influencer_token");
    if (savedUserRaw && savedToken) {
      try {
        currentUser = JSON.parse(savedUserRaw);
        currentSessionToken = savedToken;
        const cachedStatus = (currentUser && currentUser.onboardingStatus) || "PENDING_DETAILS";
        const cachedState = loadCachedPortalState(currentUser && currentUser.email);
        let renderedFromCache = false;
        if (cachedState && cachedState.onboardingStatus === "COMPLETED") {
          renderedFromCache = true;
          routeAuthenticatedUser(cachedState);
        } else if (cachedState && cachedState.onboardingStatus !== "PENDING_DETAILS") {
          // Instant render from non-form cached portal state, then silently revalidate in background
          renderedFromCache = true;
          routeAuthenticatedUser(cachedState);
        } else if (cachedStatus === "COMPLETED") {
          renderedFromCache = true;
          routeAuthenticatedUser({
            user: currentUser,
            creatorType: currentUser.creatorType,
            onboardingStatus: "COMPLETED"
          });
        } else if (window.AppOnboarding && window.AppOnboarding.showOnboardingSkeleton) {
          // First load or PENDING_DETAILS: show skeleton loader while fetching fresh prefill/state
          window.AppOnboarding.showOnboardingSkeleton(currentUser);
        }

        const stateRes = await window.AppApi.apiPost({
          action: "getPortalState",
          email: currentUser.email,
          sessionToken: currentSessionToken
        });
        if (stateRes.status === "success") {
          currentUser = stateRes.user || currentUser;
          localStorage.setItem("influencer_user", JSON.stringify(currentUser));
          const changed = !cachedState ||
            cachedState.onboardingStatus !== stateRes.onboardingStatus ||
            cachedState.statusMessage !== (stateRes.statusMessage || "") ||
            cachedState.agreementUrl !== (stateRes.agreementUrl || "") ||
            JSON.stringify(cachedState.fieldsToUpdate || null) !== JSON.stringify(stateRes.fieldsToUpdate || null);
          if (!renderedFromCache || changed) {
            routeAuthenticatedUser(stateRes);
          } else {
            saveCachedPortalState(stateRes);
          }
        } else if (stateRes.authFailed || stateRes.accountInactive) {
          handleLogout();
        } else if (!renderedFromCache) {
          routeAuthenticatedUser(cachedState || { user: currentUser, creatorType: currentUser.creatorType, onboardingStatus: cachedStatus });
        }
      } catch (e) {
        try {
          const fallbackUser = currentUser || JSON.parse(savedUserRaw);
          const fallbackStatus = (fallbackUser && fallbackUser.onboardingStatus) || "PENDING_DETAILS";
          const fallbackCache = loadCachedPortalState(fallbackUser && fallbackUser.email);
          routeAuthenticatedUser(fallbackCache || { user: fallbackUser, creatorType: fallbackUser && fallbackUser.creatorType, onboardingStatus: fallbackStatus });
        } catch (e2) {}
      }
    }
  }

  document.addEventListener("DOMContentLoaded", initOnboardingPortalAuth);

  window.AppAuth = {
    getCurrentUser,
    getCurrentSessionToken,
    getCurrentPassword: getCurrentSessionToken,
    setCurrentUser,
    routeAuthenticatedUser,
    handleLoginSubmit,
    handleRequestOtp,
    handleVerifyOtp,
    resendLoginOtp,
    resetOtpLoginStep,
    handleLogout
  };

  // Global functions for inline HTML event handlers
  window.handleLoginSubmit = handleLoginSubmit;
  window.handleRequestOtp = handleRequestOtp;
  window.handleVerifyOtp = handleVerifyOtp;
  window.resendLoginOtp = resendLoginOtp;
  window.resetOtpLoginStep = resetOtpLoginStep;
  window.handleLogout = handleLogout;
})(window);
