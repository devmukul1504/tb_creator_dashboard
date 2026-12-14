/**
 * Dashboard Module - Main KPI metrics and remote sync
 */
(function (window) {
  'use strict';

  let allActiveCouponsList = [];
  let cachedOnboardingDetails = null;
  let isLoadingDashboardData = false;
  let hasLoadedDashboardOnce = false;
  let liveDashboardSnapshot = { transactions: [], summary: {} };

  function resetDashboardState() {
    allActiveCouponsList = [];
    cachedOnboardingDetails = null;
    isLoadingDashboardData = false;
    hasLoadedDashboardOnce = false;
    liveDashboardSnapshot = { transactions: [], summary: {} };
    if (window.AppDemo && window.AppDemo.resetDemoMode) {
      window.AppDemo.resetDemoMode();
    }
    const btnMyDetails = document.getElementById("btnMyDetails");
    if (btnMyDetails) btnMyDetails.classList.remove("hidden");
    const kpiTotalAmount = document.getElementById("kpiTotalAmount");
    const kpiTotalNetAmount = document.getElementById("kpiTotalNetAmount");
    const kpiTotalCommission = document.getElementById("kpiTotalCommission");
    const kpiCommissionRateBadge = document.getElementById("kpiCommissionRateBadge");
    const kpiCommissionSub = document.getElementById("kpiCommissionSub");
    const kpiTotalTransactions = document.getElementById("kpiTotalTransactions");
    const kpiCoupons = document.getElementById("kpiCoupons");
    const kpiCouponsSub = document.getElementById("kpiCouponsSub");

    if (kpiTotalAmount) kpiTotalAmount.textContent = "₹0.00";
    if (kpiTotalNetAmount) kpiTotalNetAmount.textContent = "₹0.00";
    if (kpiTotalCommission) kpiTotalCommission.textContent = "₹0.00";
    if (kpiCommissionRateBadge) {
      kpiCommissionRateBadge.textContent = "0%";
      kpiCommissionRateBadge.classList.remove("hidden");
    }
    if (kpiCommissionSub) kpiCommissionSub.textContent = "Earned across active deals";
    if (kpiTotalTransactions) kpiTotalTransactions.textContent = "0";
    if (kpiCoupons) kpiCoupons.textContent = "N/A";
    if (kpiCouponsSub) kpiCouponsSub.textContent = "Assigned to your profile (Click to copy)";

    const lastSyncedBadge = document.getElementById("lastSyncedBadge");
    if (lastSyncedBadge) lastSyncedBadge.classList.add("hidden");

    if (window.AppAnalytics && window.AppAnalytics.resetAnalytics) {
      window.AppAnalytics.resetAnalytics();
    }
  }

  async function loadFixedPayProfile(email, sessionToken) {
    if (window.renderPortalSidebar) window.renderPortalSidebar("profile");
    if (window.AppUI && window.AppUI.navigatePortalSection) {
      window.AppUI.navigatePortalSection("profile", document.getElementById("btnMyDetails"));
    }
    const cached = window.AppCache ? window.AppCache.loadCachedData(email) : null;
    if (cached && cached.data && cached.data.onboardingDetails) {
      cachedOnboardingDetails = cached.data.onboardingDetails;
      hasLoadedDashboardOnce = true;
      openMyDetailsModal();
    }
    try {
      const res = await window.AppApi.apiPost({
        action: "getPortalState",
        email: email,
        sessionToken: sessionToken,
        forceRefresh: true
      });
      hasLoadedDashboardOnce = true;
      if (res.status === "success") {
        if (res.onboardingStatus && res.onboardingStatus !== "COMPLETED") {
          const curU = window.AppAuth ? window.AppAuth.getCurrentUser() : null;
          if (curU) {
            curU.onboardingStatus = res.onboardingStatus;
            localStorage.setItem("influencer_user", JSON.stringify(curU));
          }
          if (window.AppCache && window.AppCache.clearCachedData) {
            window.AppCache.clearCachedData(email);
          }
          try {
            localStorage.setItem("influencer_portal_state", JSON.stringify({
              email: String(email).trim().toLowerCase(),
              creatorType: (curU && curU.creatorType) || "commission",
              onboardingStatus: res.onboardingStatus,
              statusMessage: res.statusMessage || "",
              fieldsToUpdate: res.fieldsToUpdate || null,
              requiresAgreementResign: res.requiresAgreementResign !== false,
              existingDetails: res.existingDetails || null,
              agreementUrl: res.agreementUrl || "",
              agreementDownloadUrl: res.agreementDownloadUrl || ""
            }));
          } catch (e) {}
          const path = window.location.pathname || "";
          window.location.replace(/\/dashboard(\/|$)/.test(path) ? "../onboard.html" : "onboard.html");
          return;
        }
        if (res.onboardingProfile) {
          cachedOnboardingDetails = res.onboardingProfile;
          if (window.AppCache && window.AppCache.saveCachedData) {
            window.AppCache.saveCachedData(email, { onboardingDetails: res.onboardingProfile });
          }
        }
        openMyDetailsModal();
      } else if (res.authFailed || res.accountInactive) {
        if (window.AppAuth && window.AppAuth.handleLogout) window.AppAuth.handleLogout();
      } else {
        openMyDetailsModal();
      }
    } catch (e) {
      hasLoadedDashboardOnce = true;
      openMyDetailsModal();
    }
  }

  function showDashboard() {
    const uCheck = window.AppAuth ? window.AppAuth.getCurrentUser() : null;
    resetDashboardState();
    if (window.AppTable && window.AppTable.resetTableState) {
      window.AppTable.resetTableState();
    }

    const loginSection = document.getElementById("loginSection");
    const dashboardSection = document.getElementById("dashboardSection");

    if (loginSection) {
      loginSection.classList.remove("active");
      loginSection.classList.add("hidden");
    }
    if (dashboardSection) {
      dashboardSection.classList.remove("hidden");
      dashboardSection.classList.add("active");
    }

    if (window.AppTable && window.AppTable.initDefaultMonthFilter) {
      window.AppTable.initDefaultMonthFilter(true);
    }

    const currentUser = window.AppAuth ? window.AppAuth.getCurrentUser() : null;
    const email = currentUser ? (currentUser.email || "") : "";
    const name = currentUser && currentUser.name ? currentUser.name : (email.split("@")[0] || "Creator");

    const userEmailDisplay = document.getElementById("userEmailDisplay");
    if (userEmailDisplay) userEmailDisplay.textContent = email;

    const userNameDisplay = document.getElementById("userNameDisplay");
    if (userNameDisplay) userNameDisplay.textContent = name;

    const avatarChar = document.getElementById("userAvatarChar");
    const avatarMobile = document.getElementById("userAvatarCharMobile");
    if (name || email) {
      const initial = (name || email).charAt(0).toUpperCase();
      if (avatarChar) avatarChar.textContent = initial;
      if (avatarMobile) avatarMobile.textContent = initial;
    }

    if (uCheck && uCheck.creatorType === "fixed") {
      const tok = window.AppAuth ? window.AppAuth.getCurrentSessionToken() : (localStorage.getItem("influencer_token") || sessionStorage.getItem("influencer_token"));
      loadFixedPayProfile(email, tok);
      maybeOpenTelegramPrompt(currentUser);
      return;
    }

    if (window.renderPortalSidebar) {
      window.renderPortalSidebar("overview");
    }

    maybeOpenTelegramPrompt(currentUser);

    // 1. Instant load from local cache if present and non-empty
    const cached = window.AppCache ? window.AppCache.loadCachedData(email) : null;
    const hasUsefulCache = cached && cached.data && (
      (cached.data.transactions && cached.data.transactions.length > 0) ||
      (cached.data.summary && parseFloat(cached.data.summary.totalAmount) > 0) ||
      !!cached.data.onboardingDetails
    );

    if (hasUsefulCache) {
      try {
        if (cached.data.onboardingDetails) {
          cachedOnboardingDetails = cached.data.onboardingDetails;
          hasLoadedDashboardOnce = true;
        }
        liveDashboardSnapshot = {
          transactions: cached.data.transactions || [],
          summary: cached.data.summary || {}
        };
        if (window.AppTable) {
          if (window.AppTable.setBaseSummary) {
            window.AppTable.setBaseSummary(cached.data.summary || {});
          }
          window.AppTable.setTransactionsData(cached.data.transactions || []);
        }
        updateKPIs(cached.data.summary || {});
        if (window.AppAnalytics) {
          window.AppAnalytics.updateAnalytics(cached.data.transactions || [], cached.data.summary || {});
        }
      } catch (cacheRenderErr) {
        console.warn("Cached render skipped:", cacheRenderErr);
      }
      // Always re-sync live from Google Sheet
      fetchDashboardData(true);
    } else {
      // First time load or empty cache: show loading spinner and fetch live
      fetchDashboardData(false);
    }

    // Handle deep links from Content Submission sidebar (#transactions / #profile)
    const hash = window.location.hash;
    if (hash === "#transactions") {
      const navTx = document.getElementById("navTransactions");
      if (window.navigatePortalSection) {
        setTimeout(() => window.navigatePortalSection("transactions", navTx), 80);
      }
    } else if (hash === "#profile") {
      const btnMyDetails = document.getElementById("btnMyDetails");
      if (window.navigatePortalSection) {
        setTimeout(() => window.navigatePortalSection("profile", btnMyDetails), 80);
      } else {
        setTimeout(() => openMyDetailsModal(), 80);
      }
    }
  }

  async function fetchDashboardData(isSilent = false) {
    const tbody = document.getElementById("transactionsTableBody");
    const mobileCards = document.getElementById("transactionsMobileCards");
    const emptyState = document.getElementById("emptyState");
    const refreshBtn = document.querySelector(".btn-refresh");

    isLoadingDashboardData = true;
    if (refreshBtn) refreshBtn.classList.add("is-spinning");

    const currentTx = window.AppTable ? window.AppTable.getTransactions() : [];

    // Only show shimmer skeleton loaders if there's no cached data already displayed
    if (!isSilent && (!currentTx || currentTx.length === 0)) {
      const kpiIds = ["kpiTotalAmount", "kpiTotalCommission", "kpiTotalTransactions", "kpiCoupons"];
      kpiIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.innerHTML = '<span class="skeleton-bar" style="width:96px;height:24px;display:inline-block;border-radius:6px;"></span>';
      });
      if (tbody) {
        let skRows = "";
        for (let s = 0; s < 4; s++) {
          skRows += `<tr>
            <td><span class="skeleton-bar" style="width:20px;"></span></td>
            <td><span class="skeleton-bar" style="width:82px;"></span></td>
            <td><span class="skeleton-bar" style="width:90px;"></span></td>
            <td><span class="skeleton-bar" style="width:74px;"></span></td>
            <td><span class="skeleton-bar" style="width:74px;"></span></td>
            <td><span class="skeleton-bar" style="width:48px;"></span></td>
            <td><span class="skeleton-bar" style="width:68px;"></span></td>
          </tr>`;
        }
        tbody.innerHTML = skRows;
      }
      if (mobileCards) {
        let skCards = "";
        for (let s = 0; s < 3; s++) {
          skCards += `<div class="skeleton-card">
            <div style="display:flex;justify-content:space-between;"><span class="skeleton-bar" style="width:90px;"></span><span class="skeleton-bar" style="width:64px;"></span></div>
            <div style="display:flex;justify-content:space-between;"><span class="skeleton-bar" style="width:110px;height:16px;"></span><span class="skeleton-bar" style="width:54px;"></span></div>
            <span class="skeleton-bar" style="width:100%;height:34px;border-radius:8px;"></span>
          </div>`;
        }
        mobileCards.innerHTML = skCards;
      }
      if (emptyState) emptyState.classList.add("hidden");
    }

    const currentUser = window.AppAuth ? window.AppAuth.getCurrentUser() : null;
    const sessionToken = window.AppAuth
      ? (window.AppAuth.getCurrentSessionToken ? window.AppAuth.getCurrentSessionToken() : window.AppAuth.getCurrentPassword())
      : null;

    if (!currentUser || !currentUser.email || !sessionToken) {
      if (refreshBtn) refreshBtn.classList.remove("is-spinning");
      return;
    }

    try {
      const result = await window.AppApi.apiPost({
        action: "getData",
        email: currentUser.email,
        sessionToken: sessionToken,
        forceRefresh: !isSilent
      }, 120000);

      if (result.status === "success") {
        const txList = result.transactions || [];
        const summaryObj = result.summary || {};
        liveDashboardSnapshot = { transactions: txList, summary: summaryObj };
        if (window.AppDemo && window.AppDemo.resetDemoMode) {
          window.AppDemo.resetDemoMode();
        }

        if (window.AppTable) {
          if (window.AppTable.setBaseSummary) {
            window.AppTable.setBaseSummary(summaryObj);
          }
          window.AppTable.setTransactionsData(txList);
        }
        
        // Update user name & Telegram prompt state from creator record
        if (typeof result.telegramPromptPending === "boolean") {
          currentUser.telegramPromptPending = result.telegramPromptPending;
          currentUser.usesTelegram = result.usesTelegram || "";
          currentUser.telegramUsername = result.telegramUsername || "";
          currentUser.telegramMobile = result.telegramMobile || "";
          localStorage.setItem("influencer_user", JSON.stringify(currentUser));
          if (result.telegramPromptPending) {
            maybeOpenTelegramPrompt(currentUser);
          }
        }
        if (result.creator && result.creator.name) {
          currentUser.name = result.creator.name;
          currentUser.commissionRate = result.creator.commissionRate;
          localStorage.setItem("influencer_user", JSON.stringify(currentUser));

          const userNameDisplay = document.getElementById("userNameDisplay");
          if (userNameDisplay) userNameDisplay.textContent = result.creator.name;

          const initial = result.creator.name.charAt(0).toUpperCase();
          const avatarChar = document.getElementById("userAvatarChar");
          const avatarMobile = document.getElementById("userAvatarCharMobile");
          if (avatarChar) avatarChar.textContent = initial;
          if (avatarMobile) avatarMobile.textContent = initial;
        }

        updateKPIs(summaryObj);
        if (window.AppAnalytics) {
          window.AppAnalytics.updateAnalytics(txList, summaryObj);
        }

        // Save onboarding read-only details if available (always keep My Profile tab visible)
        cachedOnboardingDetails = result.onboardingDetails || null;
        const btnMyDetails = document.getElementById("btnMyDetails");
        if (btnMyDetails) {
          btnMyDetails.classList.remove("hidden");
        }
        const myProfileSection = document.getElementById("myProfileSection");
        if (myProfileSection && !myProfileSection.classList.contains("hidden")) {
          hasLoadedDashboardOnce = true;
          isLoadingDashboardData = false;
          openMyDetailsModal();
        }

        // Save to cache
        if (window.AppCache) {
          window.AppCache.saveCachedData(currentUser.email, {
            transactions: txList,
            summary: summaryObj,
            onboardingDetails: cachedOnboardingDetails
          });
        }

        const lastSyncedBadge = document.getElementById("lastSyncedBadge");
        const lastSyncedText = document.getElementById("lastSyncedText");
        const overviewSyncedBadge = document.getElementById("overviewSyncedBadge");
        const overviewSyncedText = document.getElementById("overviewSyncedText");
        const nowTime = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
        if (lastSyncedBadge && lastSyncedText) {
          lastSyncedText.textContent = `Synced · ${nowTime}`;
          lastSyncedBadge.classList.remove("hidden");
        }
        if (overviewSyncedBadge && overviewSyncedText) {
          overviewSyncedText.textContent = `Synced · ${nowTime}`;
          overviewSyncedBadge.classList.remove("hidden");
        }

        if (!isSilent && window.AppUI && window.AppUI.showToast) {
          window.AppUI.showToast("Dashboard synchronized ✓", "success");
        }
      } else {
        if (result.fixedPayOnly) {
          if (currentUser) {
            currentUser.creatorType = "fixed";
            localStorage.setItem("influencer_user", JSON.stringify(currentUser));
          }
          try { localStorage.removeItem("influencer_portal_state"); sessionStorage.removeItem("influencer_portal_state"); } catch (e) {}
          loadFixedPayProfile(currentUser ? currentUser.email : "", sessionToken);
          return;
        }
        if (result.onboardingRequired) {
          if (currentUser) {
            currentUser.onboardingStatus = result.onboardingStatus || "PENDING_DETAILS";
            localStorage.setItem("influencer_user", JSON.stringify(currentUser));
            if (window.AppCache && window.AppCache.clearCachedData && currentUser.email) {
              window.AppCache.clearCachedData(currentUser.email);
            }
            try {
              localStorage.setItem("influencer_portal_state", JSON.stringify({
                email: String(currentUser.email || "").trim().toLowerCase(),
                creatorType: currentUser.creatorType || "commission",
                onboardingStatus: result.onboardingStatus || "PENDING_DETAILS",
                statusMessage: result.statusMessage || "",
                fieldsToUpdate: result.fieldsToUpdate || null,
                requiresAgreementResign: result.requiresAgreementResign !== false,
                existingDetails: result.existingDetails || null,
                agreementUrl: result.agreementUrl || "",
                agreementDownloadUrl: result.agreementDownloadUrl || ""
              }));
            } catch (e) {}
          }
          const path = window.location.pathname || "";
          window.location.replace(/\/dashboard(\/|$)/.test(path) ? "../onboard.html" : "onboard.html");
          return;
        }
        const escape = window.AppUI ? window.AppUI.escapeHtml : (s => s);
        const rawErrMsg = result.message || 'Unable to load records. Please try again.';
        const isAuthError = !!(result.accountInactive || result.authFailed || /authentication failed|log in again/i.test(rawErrMsg));
        if (isAuthError) {
          if (window.AppCache) {
            if (window.AppCache.clearAllCache) window.AppCache.clearAllCache();
            else window.AppCache.clearCachedData(currentUser.email);
          }
          if (window.AppAuth && window.AppAuth.handleLogout) window.AppAuth.handleLogout();
          const loginError = document.getElementById("loginError");
          if (loginError) {
            loginError.textContent = rawErrMsg;
            loginError.classList.remove("hidden");
          }
          if (window.AppUI && window.AppUI.showToast) {
            window.AppUI.showToast(rawErrMsg, "error");
          }
          return;
        }
        const errMsg = escape(rawErrMsg);
        if (!isSilent || (!currentTx || currentTx.length === 0)) {
          if (tbody) tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 40px; color: var(--color-error);">${errMsg}</td></tr>`;
          if (mobileCards) mobileCards.innerHTML = `<div style="text-align: center; padding: 30px 16px; color: var(--color-error); font-weight: 600;">${errMsg}</div>`;
        }
        if (window.AppUI && window.AppUI.showToast) {
          window.AppUI.showToast(rawErrMsg, "error");
        }
      }
    } catch (err) {
      if (err && err.isCancelled) return;
      console.error("Fetch Data Error:", err);
      const escape = window.AppUI ? window.AppUI.escapeHtml : (s => s);
      const errDetail = err && err.message ? err.message : "Connection error. Please try again later.";
      if (!isSilent || (!currentTx || currentTx.length === 0)) {
        if (tbody) tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 40px; color: var(--color-error);">${escape(errDetail)}</td></tr>`;
        if (mobileCards) mobileCards.innerHTML = `<div style="text-align: center; padding: 30px 16px; color: var(--color-error); font-weight: 600;">${escape(errDetail)}</div>`;
      }
      if (window.AppUI && window.AppUI.showToast) {
        window.AppUI.showToast(errDetail, "error");
      }
    } finally {
      isLoadingDashboardData = false;
      hasLoadedDashboardOnce = true;
      if (refreshBtn) refreshBtn.classList.remove("is-spinning");
    }
  }

  function animateMetricValue(el, targetVal, formatter) {
    if (!el) return;
    const end = Number(targetVal) || 0;
    if (end <= 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.textContent = formatter(end);
      return;
    }
    const duration = 520;
    const startTime = performance.now();
    function step(now) {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = formatter(end * eased);
      if (progress < 1) {
        requestAnimationFrame(step);
      } else {
        el.textContent = formatter(end);
      }
    }
    requestAnimationFrame(step);
  }

  function updateKPIs(summary) {
    const fmtCurrency = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2
    });

    const kpiTotalAmount = document.getElementById("kpiTotalAmount");
    const kpiCommissionCard = document.getElementById("kpiCommissionCard");
    const kpiTotalCommission = document.getElementById("kpiTotalCommission");
    const kpiCommissionRateBadge = document.getElementById("kpiCommissionRateBadge");
    const kpiCommissionSub = document.getElementById("kpiCommissionSub");
    const kpiTotalTransactions = document.getElementById("kpiTotalTransactions");
    const kpiCoupons = document.getElementById("kpiCoupons");

    const isFixedOnly = summary.dealType === "Fixed";

    // Total Gross Sales & Net Amount (After GST)
    if (kpiTotalAmount) animateMetricValue(kpiTotalAmount, summary.totalAmount || 0, (v) => fmtCurrency.format(v));
    const kpiTotalNetAmount = document.getElementById("kpiTotalNetAmount");
    if (kpiTotalNetAmount) {
      const netVal = typeof summary.totalNetAmount !== 'undefined' ? summary.totalNetAmount : (summary.totalAmount || 0);
      kpiTotalNetAmount.textContent = fmtCurrency.format(netVal);
    }

    // Hide Commission Card completely for Fixed creators; show for Commission & Fixed+Commission
    if (kpiCommissionCard) {
      if (isFixedOnly) {
        kpiCommissionCard.classList.add("hidden");
      } else {
        kpiCommissionCard.classList.remove("hidden");
      }
    }

    if (!isFixedOnly) {
      // Total Commission (calculated on gross sales)
      const fallbackRate = typeof summary.commissionRate === 'number' ? summary.commissionRate : 0;
      const commAmt = typeof summary.totalCommission !== 'undefined'
        ? summary.totalCommission
        : (summary.totalAmount || 0) * (fallbackRate / 100);

      if (kpiTotalCommission) animateMetricValue(kpiTotalCommission, commAmt, (v) => fmtCurrency.format(v));

      // Commission Rate Badge & Influencer Deal Type label
      if (kpiCommissionRateBadge) {
        const rateLabel = summary.commissionRateDisplay || (typeof summary.commissionRate === 'number' ? summary.commissionRate + "%" : "");
        if (rateLabel) {
          kpiCommissionRateBadge.textContent = rateLabel;
          kpiCommissionRateBadge.classList.remove("hidden");
        }
      }

      if (kpiCommissionSub) {
        if (summary.dealType === "Fixed+Commission") {
          kpiCommissionSub.textContent = "Fixed + Commission (on Gross Sales)";
        } else if (summary.dealType === "Commission") {
          kpiCommissionSub.textContent = "Commission on Gross Sales";
        } else {
          kpiCommissionSub.textContent = "Estimated commission share";
        }
      }
    }

    // Conversions & Coupons
    const totalTx = parseInt(summary.totalTransactions, 10) || 0;
    const totalSales = parseFloat(summary.totalAmount) || 0;
    const finalComm = typeof summary.totalCommission !== 'undefined' ? summary.totalCommission : 0;

    if (kpiTotalTransactions) animateMetricValue(kpiTotalTransactions, totalTx, (v) => Math.round(v).toLocaleString());

    // Smart Active Coupon Code(s) display (handles 1 to 100+ codes cleanly)
    const rawCouponsStr = summary.coupons || "";
    allActiveCouponsList = rawCouponsStr.split(/[,;]/).map(s => s.trim()).filter(Boolean);
    const kpiCouponsSub = document.getElementById("kpiCouponsSub");
    if (kpiCoupons) {
      if (allActiveCouponsList.length === 0) {
        kpiCoupons.textContent = "N/A";
        if (kpiCouponsSub) kpiCouponsSub.textContent = "No active coupon assigned";
      } else if (allActiveCouponsList.length === 1) {
        kpiCoupons.textContent = allActiveCouponsList[0];
        if (kpiCouponsSub) kpiCouponsSub.textContent = "Assigned to your profile (Click to copy)";
      } else if (allActiveCouponsList.length <= 3) {
        kpiCoupons.textContent = allActiveCouponsList.join(", ");
        if (kpiCouponsSub) kpiCouponsSub.textContent = `${allActiveCouponsList.length} codes • Click to view / copy`;
      } else {
        kpiCoupons.textContent = `${allActiveCouponsList.length} Active Codes`;
        if (kpiCouponsSub) kpiCouponsSub.textContent = `${allActiveCouponsList[0]} +${allActiveCouponsList.length - 1} more • Click to search`;
      }
    }

    // Quick Insights (AOV & Avg Commission per order)
    const insightAOV = document.getElementById("insightAOV");
    if (insightAOV) {
      const aov = totalTx > 0 ? (totalSales / totalTx) : 0;
      insightAOV.textContent = fmtCurrency.format(aov);
    }

    const insightAvgComm = document.getElementById("insightAvgComm");
    if (insightAvgComm) {
      const avgComm = totalTx > 0 ? (finalComm / totalTx) : 0;
      insightAvgComm.textContent = fmtCurrency.format(avgComm);
    }

    // Creator Name in Header
    const activeUser = window.AppAuth ? window.AppAuth.getCurrentUser() : null;
    const creatorNameVal = summary.creatorName || (activeUser ? activeUser.name : "Creator");
    if (creatorNameVal) {
      const userNameDisplay = document.getElementById("userNameDisplay");
      if (userNameDisplay) userNameDisplay.textContent = creatorNameVal;
    }

    // Update Last Synced Time
    const lastSyncEl = document.getElementById("lastSyncTimeText");
    if (lastSyncEl) {
      const now = new Date();
      lastSyncEl.textContent = `${now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })} IST`;
    }

    // Render Per-Coupon Performance Breakdown (Calculated Live in Sheet)
    renderCouponBreakdown(summary.couponBreakdown || [], isFixedOnly);
  }

  function handleCouponKpiClick() {
    if (allActiveCouponsList.length <= 1) {
      if (window.copyActiveCoupon) window.copyActiveCoupon();
      return;
    }
    openAllCouponsModal();
  }

  function openAllCouponsModal() {
    const modal = document.getElementById("allCouponsModal");
    const countEl = document.getElementById("allCouponsModalCount");
    const searchInput = document.getElementById("couponSearchInput");
    if (!modal) return;
    if (countEl) countEl.textContent = allActiveCouponsList.length;
    if (searchInput) searchInput.value = "";
    filterAllCouponsModal("");
    modal.classList.remove("hidden");
  }

  function closeAllCouponsModal() {
    const modal = document.getElementById("allCouponsModal");
    if (modal) modal.classList.add("hidden");
  }

  function filterAllCouponsModal(query) {
    const listEl = document.getElementById("allCouponsModalList");
    if (!listEl) return;
    const q = String(query || "").trim().toLowerCase();
    const escape = window.AppUI ? window.AppUI.escapeHtml : (s => s);
    const filtered = q
      ? allActiveCouponsList.filter(c => c.toLowerCase().includes(q))
      : allActiveCouponsList;

    if (filtered.length === 0) {
      listEl.innerHTML = '<div style="padding: 16px; color: var(--color-muted); text-align: center; font-size: 13px;">No matching coupon codes found.</div>';
      return;
    }

    if (!listEl.dataset.boundCouponClick) {
      listEl.dataset.boundCouponClick = "1";
      listEl.addEventListener("click", (e) => {
        const btn = e.target.closest(".coupon-modal-pill[data-coupon]");
        if (btn) copyCouponCode(btn.dataset.coupon);
      });
    }

    listEl.innerHTML = filtered.map(c => {
      const esc = escape(c);
      return `<button type="button" class="coupon-modal-pill" data-coupon="${esc}" title="Click to copy ${esc}">${esc}</button>`;
    }).join("");
  }

  function copyAllActiveCoupons() {
    if (allActiveCouponsList.length === 0) return;
    if (window.AppUI && window.AppUI.copyToClipboard) {
      window.AppUI.copyToClipboard(allActiveCouponsList.join(", "), `Copied all ${allActiveCouponsList.length} coupon codes! 🎉`);
    }
  }

  function renderCouponBreakdown(breakdownList) {
    if (!window.AppTable || !window.AppTable.renderCouponChips) return;

    if (!breakdownList || breakdownList.length <= 1) {
      window.AppTable.renderCouponChips([]);
      return;
    }

    // Sort by Sales desc, then Orders desc and pass directly to compact table filter
    const sortedList = [...breakdownList].sort((a, b) => {
      const salesDiff = (parseFloat(b.sales) || 0) - (parseFloat(a.sales) || 0);
      if (salesDiff !== 0) return salesDiff;
      return (parseInt(b.orders, 10) || 0) - (parseInt(a.orders, 10) || 0);
    });

    window.AppTable.renderCouponChips(sortedList);
  }

  function openMyDetailsModal() {
    const body = document.getElementById("myDetailsModalBody");
    if (!body) return;

    if (!cachedOnboardingDetails) {
      if (isLoadingDashboardData || !hasLoadedDashboardOnce) {
        const skFields = Array.from({ length: 4 }, (_, i) => `
          <div class="profile-field-box">
            <span class="skeleton-bar" style="width:74px;height:10px;display:block;margin-bottom:8px;"></span>
            <span class="skeleton-bar" style="width:${i % 2 === 0 ? '130px' : '105px'};height:14px;display:block;"></span>
          </div>`).join("");
        body.innerHTML = `
          <div class="profile-hero-card">
            <div class="profile-hero-left">
              <span class="skeleton-bar" style="width:52px;height:52px;border-radius:14px;display:block;"></span>
              <div>
                <span class="skeleton-bar" style="width:160px;height:18px;display:block;margin-bottom:8px;"></span>
                <span class="skeleton-bar" style="width:210px;height:12px;display:block;"></span>
              </div>
            </div>
            <span class="skeleton-bar" style="width:116px;height:26px;border-radius:999px;display:block;"></span>
          </div>
          <div class="profile-cards-grid">
            <div class="profile-section-card">
              <span class="skeleton-bar" style="width:150px;height:16px;display:block;"></span>
              <div class="profile-fields-grid">${skFields}</div>
            </div>
            <div class="profile-section-card">
              <span class="skeleton-bar" style="width:150px;height:16px;display:block;"></span>
              <div class="profile-fields-grid">${skFields}</div>
            </div>
          </div>`;
        return;
      }
      body.innerHTML = `
        <div class="profile-section-card" style="text-align:center;padding:36px 20px;color:#64748b;font-size:13.5px;">
          Profile &amp; KYC details are not available yet.
        </div>`;
      return;
    }

    const escape = window.AppUI ? window.AppUI.escapeHtml : (s => String(s || ""));
    const d = cachedOnboardingDetails;
    const initial = (d.fullName || d.email || "C").trim().charAt(0).toUpperCase();

    const formatProfileDate = (raw) => {
      if (!raw) return "—";
      const s = String(raw).trim();
      const parsed = new Date(s);
      if (!isNaN(parsed.getTime())) {
        return parsed.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
      }
      return s;
    };

    const pendingMap = {};
    (d.pendingChangeRequests || []).forEach(rq => {
      if (rq && rq.fieldName) pendingMap[rq.fieldName] = rq;
    });

    const renderField = ([lbl, val, opts = {}]) => {
      const pendingReq = pendingMap[opts.reqKey || lbl] || pendingMap[lbl];
      const safeVal = val || "—";
      const canCopy = !!(opts.copyable && val && val !== "—");
      return `
      <div class="profile-field-box ${opts.full ? 'is-full' : ''} ${pendingReq ? 'is-pending-change' : ''}">
        <div class="profile-field-head">
          <div class="profile-field-label">${escape(lbl)}</div>
          ${canCopy ? `<button type="button" class="profile-copy-btn" onclick="copyToClipboard('${escape(String(val).replace(/'/g, "\\'"))}', '${escape(lbl)} copied!')" title="Copy ${escape(lbl)}">Copy</button>` : ""}
        </div>
        <div class="profile-field-val ${opts.mono ? 'is-mono' : ''}">${escape(safeVal)}</div>
        ${pendingReq ? `<div class="profile-pending-pill">⏳ Pending Change: ${escape(pendingReq.newValue)}</div>` : ""}
      </div>`;
    };

    const couponListFromData = (allActiveCouponsList && allActiveCouponsList.length > 0)
      ? allActiveCouponsList
      : (d.couponCode && d.couponCode !== "N/A" ? String(d.couponCode).split(",").map(s => s.trim()).filter(Boolean) : []);
    const assignedCouponText = couponListFromData.length > 0 ? couponListFromData.join(", ") : "Not assigned any coupon";

    const personalFields = [
      ["Full Name", d.fullName],
      ["Date of Birth", formatProfileDate(d.dob)],
      ["Son / Daughter of", d.fatherName],
      ["Mobile Number", d.mobile, { mono: true, copyable: true }],
      ["Telegram Username", d.telegramUsername],
      ["Telegram Mobile No", d.telegramMobile, { mono: true }],
      ["Registered Email", d.email, { full: true }],
      ["Assigned Coupon Code(s)", assignedCouponText, { full: true }],
      ["Complete Address", d.address, { full: true }]
    ].map(renderField).join("");

    const bankFields = [
      ["Account Holder Name", d.accountHolderName, { full: true }],
      ["Bank Name", d.bankName],
      ["Branch Name", d.branchName],
      ["Account Number", d.accountNumber, { mono: true, reqKey: "Bank Account Number", copyable: true }],
      ["Account Type", d.bankAccountType, { reqKey: "Bank Account Type" }],
      ["IFSC Code", d.ifscCode, { mono: true, copyable: true }],
      ["PAN Number", d.panNumber, { mono: true, reqKey: "PAN Card Number", copyable: true }],
      ["GST No", d.gstNumber, { mono: true, reqKey: "GST No", copyable: true }]
    ].map(renderField).join("");

    const docItems = [];
    if (d.chequeUrl) {
      docItems.push({
        docType: "cheque",
        title: "Bank Proof / Cancelled Cheque",
        sub: "Uploaded KYC document",
        action: "Preview 👁",
        url: d.chequeUrl,
        preferImage: true
      });
    }
    if (d.panUrl) {
      docItems.push({
        docType: "pan",
        title: "PAN Card Copy",
        sub: "Uploaded tax verification",
        action: "Preview 👁",
        url: d.panUrl,
        preferImage: true
      });
    }
    if (d.signedAgreementUrl) {
      docItems.push({
        docType: "signedAgreement",
        title: "Signed Creator Agreement",
        sub: "✓ Signed & Verified",
        subColor: "#059669",
        action: "Preview PDF 👁",
        url: d.signedAgreementUrl,
        preferImage: false
      });
    }

    let docsHtml = "";
    if (docItems.length > 0) {
      const cardsHtml = docItems.map((doc) => `
        <button type="button" class="profile-doc-card" style="text-align:left;cursor:pointer;font-family:inherit;"
          data-doc-title="${escape(doc.title)}"
          data-doc-url="${escape(doc.url)}"
          data-doc-prefer-image="${doc.preferImage ? '1' : '0'}"
          data-doc-type="${escape(doc.docType)}">
          <div>
            <div style="font-size:13.5px;font-weight:700;">${escape(doc.title)}</div>
            <div style="font-size:11.5px;color:${doc.subColor || '#64748b'};font-weight:${doc.subColor ? '600' : '500'};margin-top:2px;">${escape(doc.sub)}</div>
          </div>
          <span class="profile-doc-action">${escape(doc.action)}</span>
        </button>
      `).join("");

      docsHtml = `
        <div class="profile-section-card">
          <div class="profile-card-head">
            <div class="profile-card-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                <polyline points="14 2 14 8 20 8"></polyline>
                <line x1="16" y1="13" x2="8" y2="13"></line>
                <line x1="16" y1="17" x2="8" y2="17"></line>
              </svg>
            </div>
            <div>
              <div class="profile-card-title">Uploaded KYC &amp; Agreements</div>
              <div class="profile-card-sub">Click any document to preview in popup</div>
            </div>
          </div>
          <div class="profile-docs-row">${cardsHtml}</div>
        </div>`;
    }

    let couponPillsHtml = "";
    if (couponListFromData.length > 0) {
      if (couponListFromData.length <= 3) {
        couponPillsHtml = couponListFromData
          .map(c => `<span class="profile-coupon-pill">${escape(c)}</span>`)
          .join("");
      } else {
        couponPillsHtml = `<button type="button" class="profile-coupon-pill" style="cursor:pointer;font-family:inherit;" onclick="handleCouponKpiClick()">${couponListFromData.length} Active Coupons · View All</button>`;
      }
    } else {
      couponPillsHtml = `<span class="profile-coupon-pill" style="background:#f1f5f9;color:#64748b;border-color:#e2e8f0;">Not assigned any coupon</span>`;
    }

    const verStatusLower = String(d.verificationStatus || "").trim().toLowerCase();
    const isVerifiedApproved = verStatusLower.includes("approv") || verStatusLower.includes("verif");
    const verBadgeHtml = isVerifiedApproved
      ? `<div class="security-badge" style="margin:0;"><span class="security-dot"></span>Approved &amp; Verified</div>`
      : `<div class="security-badge" style="margin:0;background:#fffbeb;border-color:#fde68a;color:#92400e;"><span class="security-dot" style="background:#f59e0b;"></span>Verification Pending</div>`;

    const changeHistoryList = Array.isArray(d.changeHistory) ? d.changeHistory : [];
    const pendingCount = (d.pendingChangeRequests || []).length;
    const approvedCount = changeHistoryList.filter(c => String(c.status || "").toLowerCase() === "approved").length;

    const historyItems = [];
    changeHistoryList.forEach(c => {
      const stLower = String(c.status || "Pending").toLowerCase();
      historyItems.push({
        statusKey: stLower === "approved" ? "approved" : (stLower === "rejected" ? "rejected" : "pending"),
        statusLabel: c.status || "Pending",
        title: c.fieldName || "Profile Field",
        oldVal: c.currentValue || "",
        newVal: c.newValue || "—",
        meta: c.processedAt ? formatProfileDate(c.processedAt) : (c.submittedAt ? formatProfileDate(c.submittedAt) : "—"),
        adminNotes: c.adminNotes || ""
      });
    });

    if (historyItems.length === 0 && (d.pendingChangeRequests || []).length > 0) {
      d.pendingChangeRequests.forEach(p => {
        historyItems.push({
          statusKey: "pending",
          statusLabel: "Pending",
          title: p.fieldName || "Profile Field",
          oldVal: p.currentValue || "",
          newVal: p.newValue || "—",
          meta: p.submittedAt ? formatProfileDate(p.submittedAt) : "Just now",
          adminNotes: ""
        });
      });
    }

    const historyHtmlRows = historyItems.length > 0
      ? historyItems.map(item => {
          const badgeCls = item.statusKey === "approved"
            ? "hist-badge-approved"
            : (item.statusKey === "rejected"
              ? "hist-badge-rejected"
              : "hist-badge-pending");
          const diffHtml = (item.oldVal || item.newVal)
            ? `<div class="profile-diff-row">
                ${item.oldVal ? `<span class="diff-old">${escape(item.oldVal)}</span><span class="diff-arrow">→</span>` : ""}
                <span class="diff-new">${escape(item.newVal)}</span>
              </div>`
            : "";
          return `
          <div class="profile-history-item" data-history-type="${escape(item.statusKey)}">
            <div class="profile-history-top">
              <div class="profile-history-title-wrap">
                <span class="profile-history-badge ${badgeCls}">${escape(item.statusLabel)}</span>
                <strong class="profile-history-field">${escape(item.title)}</strong>
              </div>
              <span class="profile-history-time">${escape(item.meta)}</span>
            </div>
            ${diffHtml}
            ${item.adminNotes ? `<div class="profile-history-notes">Note: ${escape(item.adminNotes)}</div>` : ""}
          </div>`;
        }).join("")
      : `<div class="profile-history-empty">No profile change requests yet. Use <strong>Raise Change Request</strong> above to update locked details.</div>`;

    const historyCardHtml = `
      <div class="profile-section-card profile-history-card">
        <div class="profile-card-head" style="justify-content:space-between;flex-wrap:wrap;gap:10px;">
          <div style="display:flex;align-items:center;gap:10px;">
            <div class="profile-card-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="10"></circle>
                <polyline points="12 6 12 12 16 14"></polyline>
              </svg>
            </div>
            <div>
              <div class="profile-card-title">Profile Change History</div>
              <div class="profile-card-sub">Field updates &amp; approval status</div>
            </div>
          </div>
          <div class="profile-history-filters" id="profileHistoryFilters">
            <button type="button" class="trend-pill-btn active" onclick="filterProfileHistory('all', this)">All (${historyItems.length})</button>
            <button type="button" class="trend-pill-btn" onclick="filterProfileHistory('approved', this)">Approved (${approvedCount})</button>
            <button type="button" class="trend-pill-btn" onclick="filterProfileHistory('pending', this)">Pending (${pendingCount})</button>
          </div>
        </div>
        <div class="profile-history-list" id="profileHistoryList">${historyHtmlRows}</div>
      </div>`;

    body.innerHTML = `
      <div class="profile-hero-card">
        <div class="profile-hero-left">
          <div class="profile-avatar-lg">${escape(initial)}</div>
          <div style="min-width:0;">
            <div class="profile-hero-name">${escape(d.fullName || "Creator Partner")}</div>
            <div class="profile-hero-meta">
              <span>${escape(d.email || "")}</span>
              ${couponPillsHtml}
            </div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;flex-shrink:0;">
          ${verBadgeHtml}
          <button type="button" class="btn-card-action" style="padding:7px 13px;font-size:12px;font-weight:700;border-radius:9px;cursor:pointer;" onclick="openChangeRequestModal()">
            ✎ Raise Change Request
          </button>
        </div>
      </div>

      <div class="profile-stats-strip">
        <div class="profile-stat-tile">
          <span class="profile-stat-lbl">KYC Verification</span>
          <span class="profile-stat-val ${isVerifiedApproved ? 'text-emerald' : ''}">${isVerifiedApproved ? '✓ Verified' : '⏳ Pending'}</span>
        </div>
        <div class="profile-stat-tile">
          <span class="profile-stat-lbl">Onboarding Submitted</span>
          <span class="profile-stat-val">${escape(formatProfileDate(d.submittedAt) || '—')}</span>
        </div>
        <div class="profile-stat-tile">
          <span class="profile-stat-lbl">Agreement Status</span>
          <span class="profile-stat-val ${d.signedAgreementUrl ? 'text-emerald' : ''}">${d.signedAgreementUrl ? '✓ Signed & Active' : 'Pending Sign'}</span>
        </div>
        <div class="profile-stat-tile">
          <span class="profile-stat-lbl">Change Requests</span>
          <span class="profile-stat-val">${changeHistoryList.length} total${pendingCount > 0 ? ` · ${pendingCount} pending` : ''}</span>
        </div>
      </div>

      <div class="profile-cards-grid">
        <div class="profile-section-card">
          <div class="profile-card-head">
            <div class="profile-card-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                <circle cx="12" cy="7" r="4"></circle>
              </svg>
            </div>
            <div>
              <div class="profile-card-title">Personal &amp; Contact Details</div>
              <div class="profile-card-sub">Identity &amp; communication records</div>
            </div>
          </div>
          <div class="profile-fields-grid">${personalFields}</div>
        </div>

        <div class="profile-section-card">
          <div class="profile-card-head">
            <div class="profile-card-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="2" y="5" width="20" height="14" rx="2"></rect>
                <line x1="2" y1="10" x2="22" y2="10"></line>
              </svg>
            </div>
            <div>
              <div class="profile-card-title">Bank &amp; KYC Details</div>
              <div class="profile-card-sub">Account &amp; tax verification</div>
            </div>
          </div>
          <div class="profile-fields-grid">${bankFields}</div>
        </div>
      </div>

      ${docsHtml}
      ${historyCardHtml}
    `;

    body.querySelectorAll(".profile-doc-card[data-doc-url]").forEach((btn) => {
      btn.addEventListener("click", () => {
        openDocPreviewModal(
          btn.dataset.docTitle || "",
          btn.dataset.docUrl || "",
          btn.dataset.docPreferImage === "1",
          btn.dataset.docType || ""
        );
      });
    });
  }

  function closeMyDetailsModal() {
    if (window.navigatePortalSection) {
      window.navigatePortalSection("overview", document.querySelector('.sidebar-nav-item[onclick*="overview"]'));
    }
  }

  function extractDriveFileId(url) {
    if (!url) return "";
    const s = String(url);
    const m1 = s.match(/\/d\/([a-zA-Z0-9_-]+)/);
    if (m1) return m1[1];
    const m2 = s.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (m2) return m2[1];
    return "";
  }

  let activeDocBlobUrl = null;

  async function openDocPreviewModal(title, url, preferImage, docType) {
    const modal = document.getElementById("docPreviewModal");
    const titleEl = document.getElementById("docPreviewTitle");
    const bodyEl = document.getElementById("docPreviewBody");
    if (!modal || !bodyEl || (!url && !docType)) return;

    if (activeDocBlobUrl) {
      try { URL.revokeObjectURL(activeDocBlobUrl); } catch (e) {}
      activeDocBlobUrl = null;
    }

    if (titleEl) titleEl.textContent = title || "Document Preview";
    const escape = window.AppUI ? window.AppUI.escapeHtml : (s => String(s || ""));
    bodyEl.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:center;gap:10px;padding:40px 16px;color:#64748b;font-size:13px;font-weight:600;">
        <div class="spinner" style="border-color:rgba(0,140,153,0.2);border-top-color:#008c99;width:28px;height:28px;"></div>
        <span>Loading document preview...</span>
      </div>`;
    modal.classList.remove("hidden");

    const currentUser = window.AppAuth ? window.AppAuth.getCurrentUser() : null;
    const sessionToken = window.AppAuth
      ? (window.AppAuth.getCurrentSessionToken ? window.AppAuth.getCurrentSessionToken() : window.AppAuth.getCurrentPassword())
      : null;

    if (docType && currentUser && currentUser.email && sessionToken && window.AppApi) {
      try {
        const res = await window.AppApi.apiPost({
          action: "getOnboardingDocument",
          email: currentUser.email,
          sessionToken: sessionToken,
          docType: docType
        });
        if (res && res.status === "success" && res.base64) {
          const bin = atob(res.base64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const mime = res.mimeType || (preferImage ? "image/jpeg" : "application/pdf");
          const blob = new Blob([bytes], { type: mime });
          activeDocBlobUrl = URL.createObjectURL(blob);

          if (mime.indexOf("image/") === 0) {
            bodyEl.innerHTML = `<img src="${activeDocBlobUrl}" alt="${escape(title)}" style="max-width:100%;max-height:70vh;object-fit:contain;border-radius:8px;box-shadow:0 4px 16px rgba(15,23,42,0.08);">`;
          } else {
            bodyEl.innerHTML = `<iframe src="${activeDocBlobUrl}" style="width:100%;height:68vh;border:none;border-radius:8px;background:#fff;" title="${escape(title)}"></iframe>`;
          }
          return;
        }
      } catch (e) {
        console.warn("Direct document fetch failed, using embed fallback:", e);
      }
    }

    const fileId = extractDriveFileId(url);
    if (!fileId) {
      bodyEl.innerHTML = `<div style="padding:32px;color:#64748b;font-size:13.5px;">Unable to load preview in web app.</div>`;
      return;
    }

    const previewUrl = `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`;
    const thumbUrl = `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w1600`;

    if (preferImage) {
      bodyEl.innerHTML = "";
      const imgEl = document.createElement("img");
      imgEl.src = thumbUrl;
      imgEl.alt = title || "";
      imgEl.style.cssText = "max-width:100%;max-height:70vh;object-fit:contain;border-radius:8px;box-shadow:0 4px 16px rgba(15,23,42,0.08);";
      imgEl.addEventListener("error", () => {
        const frameEl = document.createElement("iframe");
        frameEl.src = previewUrl;
        frameEl.title = title || "";
        frameEl.style.cssText = "width:100%;height:68vh;border:none;border-radius:8px;background:#fff;";
        imgEl.replaceWith(frameEl);
      });
      bodyEl.appendChild(imgEl);
    } else {
      bodyEl.innerHTML = "";
      const frameEl = document.createElement("iframe");
      frameEl.src = previewUrl;
      frameEl.title = title || "";
      frameEl.style.cssText = "width:100%;height:68vh;border:none;border-radius:8px;background:#fff;";
      bodyEl.appendChild(frameEl);
    }
  }

  function closeDocPreviewModal() {
    const modal = document.getElementById("docPreviewModal");
    const bodyEl = document.getElementById("docPreviewBody");
    if (activeDocBlobUrl) {
      try { URL.revokeObjectURL(activeDocBlobUrl); } catch (e) {}
      activeDocBlobUrl = null;
    }
    if (bodyEl) bodyEl.innerHTML = "";
    if (modal) modal.classList.add("hidden");
  }

  const CHANGE_REQUEST_FIELDS = {
    "Personal & Contact Details": [
      { value: "Full Name", key: "fullName", type: "text", placeholder: "Enter full name as per Govt ID", resign: true },
      { value: "Date of Birth", key: "dob", type: "date", resign: false },
      { value: "Son / Daughter of", key: "fatherName", type: "text", placeholder: "Father / Mother full name", resign: true },
      { value: "Mobile Number", key: "mobile", type: "tel", placeholder: "10-digit mobile number", resign: false },
      { value: "Telegram Username", key: "telegramUsername", type: "text", placeholder: "e.g. @creator_handle", resign: false },
      { value: "Telegram Mobile No", key: "telegramMobile", type: "tel", placeholder: "10-digit Telegram number", resign: false },
      { value: "Complete Address", key: "address", type: "textarea", placeholder: "Enter complete updated address", resign: true }
    ],
    "Bank & Payout Details": [
      { value: "Account Holder Name", key: "accountHolderName", type: "text", placeholder: "As per Bank & PAN", resign: true },
      { value: "Bank Name", key: "bankName", type: "text", placeholder: "e.g. HDFC Bank, SBI", resign: true },
      { value: "Branch Name", key: "branchName", type: "text", placeholder: "e.g. Connaught Place", resign: false },
      { value: "Bank Account Number", key: "accountNumber", type: "text", placeholder: "#0123456789", resign: true },
      { value: "Bank Account Type", key: "bankAccountType", type: "select", options: ["Savings Account", "Current Account", "Salary Account", "Other"], resign: false },
      { value: "IFSC Code", key: "ifscCode", type: "upper", maxLength: 11, placeholder: "e.g. HDFC0001102", resign: true }
    ],
    "PAN & Tax KYC": [
      { value: "PAN Card Number", key: "panNumber", type: "upper", maxLength: 10, placeholder: "e.g. ABCDE1234F", resign: true },
      { value: "GST No", key: "gstNumber", type: "upper", maxLength: 15, placeholder: "e.g. 22AAAAA0000A1Z5", resign: true }
    ],
    "Other": [
      { value: "Other", key: "", type: "text", placeholder: "Enter requested change", resign: false }
    ]
  };

  let crSelectedFields = []; // [{ category, meta, customName, newValue }]

  function getFieldCurrentValueDisplay(meta) {
    const d = cachedOnboardingDetails || {};
    let currentVal = meta && meta.key && d[meta.key] ? String(d[meta.key]) : "";
    if (meta && meta.key === "dob" && currentVal) {
      const parsed = new Date(currentVal);
      if (!isNaN(parsed.getTime())) {
        currentVal = parsed.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
      }
    }
    return currentVal || "—";
  }

  function syncDraftValuesFromDom() {
    crSelectedFields.forEach((item, idx) => {
      const valEl = document.getElementById(`crFieldInput_${idx}`);
      if (valEl) item.newValue = valEl.value;
      const customEl = document.getElementById(`crCustomInput_${idx}`);
      if (customEl) item.customName = customEl.value;
    });
  }

  function renderMultiFieldPicker() {
    const picker = document.getElementById("crMultiFieldPicker");
    const badge = document.getElementById("crSelectedCountBadge");
    if (badge) badge.textContent = `${crSelectedFields.length} selected`;
    if (!picker) return;

    const escape = window.AppUI ? window.AppUI.escapeHtml : (s => String(s || ""));
    picker.innerHTML = Object.keys(CHANGE_REQUEST_FIELDS).map(cat => {
      const pills = CHANGE_REQUEST_FIELDS[cat].map(meta => {
        const isSel = crSelectedFields.some(s => s.category === cat && s.meta.value === meta.value);
        return `<button type="button" class="cr-field-pill ${isSel ? 'is-selected' : ''}"
          onclick="toggleChangeRequestField('${escape(cat)}', '${escape(meta.value)}')">
          <span class="cr-pill-check">${isSel ? '✓' : '+'}</span>
          <span>${escape(meta.value)}</span>
        </button>`;
      }).join("");
      return `<div class="cr-picker-group">
        <div class="cr-picker-group-title">${escape(cat)}</div>
        <div class="cr-picker-pills">${pills}</div>
      </div>`;
    }).join("");
  }

  function renderSelectedFieldsInputs() {
    const container = document.getElementById("crSelectedFieldsContainer");
    const resignChk = document.getElementById("crRequiresAgreement");
    if (!container) return;

    if (resignChk) {
      resignChk.checked = crSelectedFields.some(item => !!item.meta.resign);
    }

    if (crSelectedFields.length === 0) {
      container.classList.add("hidden");
      container.innerHTML = "";
      return;
    }

    const escape = window.AppUI ? window.AppUI.escapeHtml : (s => String(s || ""));
    container.classList.remove("hidden");

    container.innerHTML = crSelectedFields.map((item, idx) => {
      const meta = item.meta;
      const currVal = getFieldCurrentValueDisplay(meta);
      const safeVal = escape(item.newValue || "");
      const safePlaceholder = escape(meta.placeholder || "Enter updated value");
      let inputHtml = "";

      if (meta.type === "textarea") {
        inputHtml = `<textarea id="crFieldInput_${idx}" class="cr-textarea" rows="2" required placeholder="${safePlaceholder}">${safeVal}</textarea>`;
      } else if (meta.type === "select") {
        const opts = (meta.options || []).map(o => `<option value="${escape(o)}" ${item.newValue === o ? 'selected' : ''}>${escape(o)}</option>`).join("");
        inputHtml = `<select id="crFieldInput_${idx}" class="cr-input" required>${opts}</select>`;
      } else if (meta.type === "date") {
        inputHtml = `<input type="date" id="crFieldInput_${idx}" class="cr-input" value="${safeVal}" required>`;
      } else if (meta.type === "tel") {
        inputHtml = `<input type="tel" id="crFieldInput_${idx}" class="cr-input" maxlength="10" inputmode="numeric" value="${safeVal}" oninput="this.value=this.value.replace(/\\D/g,'').slice(0,10)" required placeholder="${safePlaceholder}">`;
      } else if (meta.type === "upper") {
        const safeMax = Number(meta.maxLength) || 20;
        inputHtml = `<input type="text" id="crFieldInput_${idx}" class="cr-input" maxlength="${safeMax}" value="${safeVal}" style="text-transform:uppercase;" oninput="this.value=this.value.toUpperCase()" required placeholder="${safePlaceholder}">`;
      } else {
        inputHtml = `<input type="text" id="crFieldInput_${idx}" class="cr-input" value="${safeVal}" required placeholder="${safePlaceholder}">`;
      }

      const customFieldHtml = meta.value === "Other"
        ? `<input type="text" id="crCustomInput_${idx}" class="cr-input" style="margin-bottom:8px;" value="${escape(item.customName || '')}" required placeholder="Specify field name...">`
        : "";

      return `<div class="cr-selected-card">
        <div class="cr-selected-card-head">
          <div>
            <span class="cr-selected-name">${escape(meta.value)}</span>
            ${meta.key ? `<span class="cr-selected-curr">Current: <strong>${escape(currVal)}</strong></span>` : ""}
          </div>
          <button type="button" class="cr-queued-remove" onclick="toggleChangeRequestField('${escape(item.category)}', '${escape(meta.value)}')" title="Remove field">&times;</button>
        </div>
        ${customFieldHtml}
        ${inputHtml}
      </div>`;
    }).join("");
  }

  function toggleChangeRequestField(category, fieldValue) {
    syncDraftValuesFromDom();
    const existingIdx = crSelectedFields.findIndex(s => s.category === category && s.meta.value === fieldValue);
    if (existingIdx >= 0) {
      crSelectedFields.splice(existingIdx, 1);
    } else {
      const fields = CHANGE_REQUEST_FIELDS[category] || [];
      const meta = fields.find(f => f.value === fieldValue);
      if (!meta) return;
      crSelectedFields.push({
        category,
        meta,
        customName: "",
        newValue: meta.type === "select" && meta.options ? meta.options[0] : ""
      });
    }
    renderMultiFieldPicker();
    renderSelectedFieldsInputs();
  }

  function openChangeRequestModal() {
    const modal = document.getElementById("changeRequestModal");
    const form = document.getElementById("changeRequestForm");
    const errEl = document.getElementById("crError");
    crSelectedFields = [];
    if (form) form.reset();
    renderMultiFieldPicker();
    renderSelectedFieldsInputs();
    if (errEl) errEl.classList.add("hidden");
    if (modal) modal.classList.remove("hidden");
  }

  function closeChangeRequestModal() {
    const modal = document.getElementById("changeRequestModal");
    if (modal) modal.classList.add("hidden");
  }

  async function handleChangeRequestSubmit(e) {
    if (e) e.preventDefault();
    syncDraftValuesFromDom();
    const reason = (document.getElementById("crReason")?.value || "").trim();
    const requiresAgreement = !!document.getElementById("crRequiresAgreement")?.checked;
    const errEl = document.getElementById("crError");
    const submitBtn = document.getElementById("crSubmitBtn");

    if (crSelectedFields.length === 0) {
      if (errEl) {
        errEl.textContent = "Please select at least one field to update.";
        errEl.classList.remove("hidden");
      }
      return;
    }

    const changes = [];
    for (let i = 0; i < crSelectedFields.length; i++) {
      const item = crSelectedFields[i];
      const fName = item.meta.value === "Other"
        ? (item.customName || "").trim()
        : item.meta.value;
      const newVal = (item.newValue || "").trim();
      if (!fName || !newVal) {
        if (errEl) {
          errEl.textContent = `Please enter the requested new value for "${item.meta.value}".`;
          errEl.classList.remove("hidden");
        }
        return;
      }
      changes.push({
        category: item.category,
        fieldName: fName,
        currentValue: getFieldCurrentValueDisplay(item.meta),
        newValue: newVal,
        requiresAgreement: requiresAgreement || !!item.meta.resign
      });
    }

    if (changes.length === 0 || !reason) {
      if (errEl) {
        errEl.textContent = "Please enter at least one field change and a reason.";
        errEl.classList.remove("hidden");
      }
      return;
    }

    const currentUser = window.AppAuth ? window.AppAuth.getCurrentUser() : null;
    const sessionToken = window.AppAuth
      ? (window.AppAuth.getCurrentSessionToken ? window.AppAuth.getCurrentSessionToken() : window.AppAuth.getCurrentPassword())
      : null;

    if (!currentUser || !currentUser.email || !sessionToken) {
      if (errEl) {
        errEl.textContent = "Session expired. Please log in again.";
        errEl.classList.remove("hidden");
      }
      return;
    }

    if (errEl) errEl.classList.add("hidden");
    if (window.AppUI) window.AppUI.setButtonLoading(submitBtn, true);

    try {
      const res = await window.AppApi.apiPost({
        action: "submitProfileChangeRequest",
        email: currentUser.email,
        sessionToken: sessionToken,
        reason,
        changes
      });

      if (res && res.status === "success") {
        if (cachedOnboardingDetails) {
          const existing = Array.isArray(cachedOnboardingDetails.pendingChangeRequests)
            ? cachedOnboardingDetails.pendingChangeRequests.slice()
            : [];
          changes.forEach(ch => {
            const idx = existing.findIndex(x => x.fieldName === ch.fieldName);
            const entry = {
              requestId: res.requestId || "",
              category: ch.category,
              fieldName: ch.fieldName,
              newValue: ch.newValue,
              requiresAgreement: ch.requiresAgreement
            };
            if (idx >= 0) existing[idx] = entry;
            else existing.push(entry);
          });
          cachedOnboardingDetails.pendingChangeRequests = existing;
          const chHist = Array.isArray(cachedOnboardingDetails.changeHistory)
            ? cachedOnboardingDetails.changeHistory.slice()
            : [];
          changes.forEach(ch => {
            chHist.unshift({
              requestId: res.requestId || "",
              submittedAt: new Date().toISOString().slice(0, 10),
              category: ch.category,
              fieldName: ch.fieldName,
              currentValue: ch.currentValue,
              newValue: ch.newValue,
              status: "Pending",
              processedAt: "",
              adminNotes: ""
            });
          });
          cachedOnboardingDetails.changeHistory = chHist;
          if (window.AppCache) {
            const cachedObj = window.AppCache.loadCachedData(currentUser.email);
            if (cachedObj && cachedObj.data) {
              cachedObj.data.onboardingDetails = cachedOnboardingDetails;
              window.AppCache.saveCachedData(currentUser.email, cachedObj.data);
            }
          }
          openMyDetailsModal();
        }
        closeChangeRequestModal();
        if (window.AppUI && window.AppUI.showToast) {
          window.AppUI.showToast(res.message || "Change request submitted! Pending manual approval ✓", "success");
        }
      } else {
        if (errEl) {
          errEl.textContent = (res && res.message) || "Unable to submit request. Please try again.";
          errEl.classList.remove("hidden");
        }
      }
    } catch (err) {
      if (errEl) {
        errEl.textContent = (err && err.message) || "Connection error. Please try again.";
        errEl.classList.remove("hidden");
      }
    } finally {
      if (window.AppUI) window.AppUI.setButtonLoading(submitBtn, false);
    }
  }

  function filterProfileHistory(filterType, btn) {
    if (btn && btn.parentElement) {
      btn.parentElement.querySelectorAll('.trend-pill-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    }
    const list = document.getElementById("profileHistoryList");
    if (!list) return;
    const items = list.querySelectorAll(".profile-history-item");
    items.forEach(el => {
      const t = el.getAttribute("data-history-type") || "";
      const show = (filterType === "all") || (t === filterType);
      el.classList.toggle("hidden", !show);
    });
  }

  function getLiveSnapshot() {
    return liveDashboardSnapshot;
  }

  window.AppDashboard = {
    showDashboard,
    resetDashboardState,
    fetchDashboardData,
    updateKPIs,
    renderCouponBreakdown,
    handleCouponKpiClick,
    openAllCouponsModal,
    closeAllCouponsModal,
    filterAllCouponsModal,
    copyAllActiveCoupons,
    openMyDetailsModal,
    closeMyDetailsModal,
    getLiveSnapshot
  };

  // Global functions for inline HTML event handlers
  window.filterProfileHistory = filterProfileHistory;
  window.openMyDetailsModal = openMyDetailsModal;
  window.closeMyDetailsModal = closeMyDetailsModal;
  window.openDocPreviewModal = openDocPreviewModal;
  window.closeDocPreviewModal = closeDocPreviewModal;
  window.openChangeRequestModal = openChangeRequestModal;
  window.closeChangeRequestModal = closeChangeRequestModal;
  window.handleChangeRequestSubmit = handleChangeRequestSubmit;
  window.toggleChangeRequestField = toggleChangeRequestField;
  window.showDashboard = showDashboard;
  window.fetchDashboardData = fetchDashboardData;
  window.updateKPIs = updateKPIs;
  window.renderCouponBreakdown = renderCouponBreakdown;
  window.handleCouponKpiClick = handleCouponKpiClick;
  function maybeOpenTelegramPrompt(user) {
    if (!user || !user.telegramPromptPending) return;
    if (sessionStorage.getItem("tg_prompt_dismissed") === "1") return;
    const modal = document.getElementById("telegramPromptModal");
    if (!modal) return;
    const errBox = document.getElementById("tgPromptError");
    if (errBox) errBox.classList.add("hidden");
    modal.classList.remove("hidden");
  }

  function dismissTelegramPrompt() {
    const modal = document.getElementById("telegramPromptModal");
    if (modal) modal.classList.add("hidden");
    try { sessionStorage.setItem("tg_prompt_dismissed", "1"); } catch (e) {}
  }

  function toggleTelegramInputs() {
    const selected = document.querySelector('input[name="tgUsesRadio"]:checked');
    const usesYes = !selected || selected.value === "Yes";
    const group = document.getElementById("tgInputsGroup");
    if (group) group.style.display = usesYes ? "flex" : "none";
  }

  function switchTelegramInputMode(mode) {
    const isMobile = mode === "mobile";
    const userWrap = document.getElementById("tgUsernameWrap");
    const mobWrap = document.getElementById("tgMobileWrap");
    const userBtn = document.getElementById("tgModeUserBtn");
    const mobBtn = document.getElementById("tgModeMobileBtn");
    if (userWrap) userWrap.classList.toggle("hidden", isMobile);
    if (mobWrap) mobWrap.classList.toggle("hidden", !isMobile);
    if (userBtn) {
      userBtn.style.background = isMobile ? "transparent" : "#008c99";
      userBtn.style.color = isMobile ? "#475569" : "#ffffff";
    }
    if (mobBtn) {
      mobBtn.style.background = isMobile ? "#008c99" : "transparent";
      mobBtn.style.color = isMobile ? "#ffffff" : "#475569";
    }
  }

  async function handleTelegramPromptSubmit(event) {
    if (event) event.preventDefault();
    const errBox = document.getElementById("tgPromptError");
    const submitBtn = document.getElementById("tgPromptSubmitBtn");
    if (errBox) errBox.classList.add("hidden");

    const selected = document.querySelector('input[name="tgUsesRadio"]:checked');
    const usesTelegram = selected ? selected.value : "Yes";
    const tgUser = (document.getElementById("tgPromptUsername")?.value || "").trim();
    const tgMobile = (document.getElementById("tgPromptMobile")?.value || "").trim();

    if (usesTelegram === "Yes" && !tgUser && !tgMobile) {
      if (errBox) {
        errBox.textContent = "Please enter either your Telegram username or Telegram mobile number.";
        errBox.classList.remove("hidden");
      }
      return;
    }

    const user = window.AppAuth ? window.AppAuth.getCurrentUser() : null;
    const token = window.AppAuth ? window.AppAuth.getCurrentSessionToken() : sessionStorage.getItem("influencer_token");
    if (!user || !user.email || !token) {
      dismissTelegramPrompt();
      return;
    }

    if (window.AppUI) window.AppUI.setButtonLoading(submitBtn, true);
    try {
      const res = await window.AppApi.apiPost({
        action: "saveTelegramDetails",
        email: user.email,
        sessionToken: token,
        usesTelegram,
        telegramUsername: tgUser,
        telegramMobile: tgMobile
      });
      if (res && res.status === "success") {
        user.telegramPromptPending = false;
        user.usesTelegram = res.usesTelegram || usesTelegram;
        user.telegramUsername = res.telegramUsername || "";
        user.telegramMobile = res.telegramMobile || "";
        try { localStorage.setItem("influencer_user", JSON.stringify(user)); } catch (e) {}
        const modal = document.getElementById("telegramPromptModal");
        if (modal) modal.classList.add("hidden");
        if (window.AppUI && window.AppUI.showToast) {
          window.AppUI.showToast("Telegram details saved!");
        }
      } else if (errBox) {
        errBox.textContent = (res && res.message) || "Unable to save right now. Please try again.";
        errBox.classList.remove("hidden");
      }
    } catch (e) {
      if (errBox) {
        errBox.textContent = "Unable to save right now. Please try again.";
        errBox.classList.remove("hidden");
      }
    } finally {
      if (window.AppUI) window.AppUI.setButtonLoading(submitBtn, false);
    }
  }

  window.openAllCouponsModal = openAllCouponsModal;
  window.closeAllCouponsModal = closeAllCouponsModal;
  window.filterAllCouponsModal = filterAllCouponsModal;
  window.copyAllActiveCoupons = copyAllActiveCoupons;
  window.dismissTelegramPrompt = dismissTelegramPrompt;
  window.toggleTelegramInputs = toggleTelegramInputs;
  window.switchTelegramInputMode = switchTelegramInputMode;
  window.handleTelegramPromptSubmit = handleTelegramPromptSubmit;
})(window);
