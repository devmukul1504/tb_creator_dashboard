/**
 * Table Module - Transaction activity rendering, date filtering, and pagination
 */
(function (window) {
  'use strict';

  let allTransactions = [];
  let filteredTransactions = [];
  let baseSummary = null;
  let currentPage = 1;
  let pageSize = 10;
  let activeCouponFilter = 'all';
  let cachedCouponBreakdown = [];
  let currentActivityTab = 'transactions';

  function setBaseSummary(summary) {
    baseSummary = summary || null;
  }

  const MAX_LOOKBACK_DAYS = 60;

  function toYmd(d) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function getDateBounds() {
    const now = new Date();
    const todayStr = toYmd(now);
    const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - MAX_LOOKBACK_DAYS);
    const cutoff60Str = toYmd(cutoff);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthStartRaw = toYmd(monthStart);
    const monthStartStr = monthStartRaw < cutoff60Str ? cutoff60Str : monthStartRaw;
    return { todayStr, cutoff60Str, monthStartStr };
  }

  function normalizeDateStr(rawDate) {
    const txDateStr = String(rawDate || "").trim();
    if (!txDateStr) return "";
    if (/^\d{2}[-/]\d{2}[-/]\d{4}$/.test(txDateStr)) {
      const parts = txDateStr.split(/[-/]/);
      return `${parts[2]}-${parts[1]}-${parts[0]}`;
    }
    return txDateStr.substring(0, 10);
  }

  function syncDateInputBounds() {
    const { todayStr, cutoff60Str } = getDateBounds();
    const start = document.getElementById("startDateFilter");
    const end = document.getElementById("endDateFilter");
    if (start) {
      start.min = cutoff60Str;
      start.max = todayStr;
    }
    if (end) {
      end.min = cutoff60Str;
      end.max = todayStr;
    }
  }

  function initDefaultMonthFilter(forceReset = false) {
    syncDateInputBounds();
    const { todayStr, monthStartStr } = getDateBounds();
    const start = document.getElementById("startDateFilter");
    const end = document.getElementById("endDateFilter");
    if (start && end && (forceReset || (!start.value && !end.value))) {
      start.value = monthStartStr;
      end.value = todayStr;
      document.querySelectorAll(".date-preset-btn").forEach(btn => btn.classList.remove("active"));
      const monthBtn = document.getElementById("preset_month");
      if (monthBtn) monthBtn.classList.add("active");
    }
  }

  function resetTableState() {
    allTransactions = [];
    filteredTransactions = [];
    baseSummary = null;
    currentPage = 1;
    activeCouponFilter = 'all';
    cachedCouponBreakdown = [];
    currentActivityTab = 'transactions';

    const tbody = document.getElementById("transactionsTableBody");
    const filteredKpis = document.getElementById("filteredSummaryKpis");
    const mobileCards = document.getElementById("transactionsMobileCards");
    const tableWrap = document.getElementById("tableResponsiveWrap");
    const lbBody = document.getElementById("leaderboardTableBody");
    const lbMobile = document.getElementById("leaderboardMobileCards");
    const chipsBar = document.getElementById("couponChipsBar");
    const modeSwitcher = document.getElementById("tableModeSwitcher");
    const txView = document.getElementById("transactionsView");
    const lbView = document.getElementById("leaderboardView");
    const paginationBar = document.getElementById("paginationBar");
    const emptyState = document.getElementById("emptyState");

    if (tbody) tbody.innerHTML = "";
    if (filteredKpis) filteredKpis.classList.add("hidden");
    if (tableWrap) tableWrap.style.display = "none";
    if (mobileCards) { mobileCards.innerHTML = ""; mobileCards.style.display = "none"; }
    if (lbBody) lbBody.innerHTML = "";
    if (lbMobile) lbMobile.innerHTML = "";
    if (chipsBar) {
      chipsBar.innerHTML = "";
      chipsBar.classList.add("hidden");
    }
    if (modeSwitcher) modeSwitcher.classList.add("hidden");
    if (txView) txView.classList.remove("hidden");
    if (lbView) lbView.classList.add("hidden");
    if (paginationBar) paginationBar.classList.add("hidden");
    if (emptyState) emptyState.classList.add("hidden");

    initDefaultMonthFilter(true);
  }

  function setTransactionsData(transactions) {
    const { cutoff60Str } = getDateBounds();
    allTransactions = (transactions || []).filter(t => {
      const d = normalizeDateStr(t.date);
      return !d || d >= cutoff60Str;
    });
    initDefaultMonthFilter(false);
    filteredTransactions = allTransactions;
    currentPage = 1;
    applyFilters();
  }

  function getTransactions() {
    return allTransactions;
  }

  function renderCurrentPage() {
    const tbody = document.getElementById("transactionsTableBody");
    const filteredKpis = document.getElementById("filteredSummaryKpis");
    const emptyState = document.getElementById("emptyState");
    const paginationBar = document.getElementById("paginationBar");
    if (!tbody) return;

    const list = filteredTransactions || [];
    const totalItems = list.length;

    if (totalItems === 0) {
      tbody.innerHTML = "";
      if (filteredKpis) filteredKpis.classList.add("hidden");
      const mobileCardsContainer = document.getElementById("transactionsMobileCards");
      const tableWrap = document.getElementById("tableResponsiveWrap");
      if (mobileCardsContainer) {
        mobileCardsContainer.innerHTML = "";
        mobileCardsContainer.style.display = "none";
      }
      if (tableWrap) tableWrap.style.display = "none";
      if (emptyState) emptyState.classList.remove("hidden");
      if (paginationBar) paginationBar.classList.add("hidden");
      return;
    }

    if (emptyState) emptyState.classList.add("hidden");
    updateViewModeUI();

    // Calculate pages
    const totalPages = Math.ceil(totalItems / pageSize) || 1;
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;

    const startIndex = (currentPage - 1) * pageSize;
    const endIndex = Math.min(startIndex + pageSize, totalItems);
    const pageItems = list.slice(startIndex, endIndex);

    const fmtCurrency = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2
    });

    const escape = window.AppUI ? window.AppUI.escapeHtml : (window.escapeHtml || (s => s));
    const isFixedOnly = baseSummary && baseSummary.dealType === "Fixed";

    const thComm = document.getElementById("thCommissionEarned");
    if (thComm) {
      if (isFixedOnly) thComm.classList.add("hidden");
      else thComm.classList.remove("hidden");
    }

    // Compute filtered totals across all matching rows (all pages)
    let filteredTotalSales = 0;
    let filteredTotalComm = 0;
    let filteredTotalOrders = 0;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      filteredTotalSales += parseFloat(item.amount) || 0;
      filteredTotalComm += (typeof item.commission !== 'undefined' && item.commission !== null)
        ? (parseFloat(item.commission) || 0)
        : 0;
      filteredTotalOrders += parseInt(item.transactionCount, 10) || 1;
    }

    if (filteredKpis) {
      filteredKpis.classList.toggle("hidden", currentActivityTab === 'leaderboard');
      const kpiSalesEl = document.getElementById("filteredKpiSales");
      const kpiCommCardEl = document.getElementById("filteredKpiCommissionCard");
      const kpiCommEl = document.getElementById("filteredKpiCommission");
      const kpiOrdersEl = document.getElementById("filteredKpiOrders");
      const kpiEntriesEl = document.getElementById("filteredKpiEntriesSub");

      if (kpiSalesEl) kpiSalesEl.textContent = fmtCurrency.format(filteredTotalSales);
      if (kpiCommCardEl) kpiCommCardEl.classList.toggle("hidden", !!isFixedOnly);
      if (kpiCommEl && !isFixedOnly) kpiCommEl.textContent = fmtCurrency.format(filteredTotalComm);
      if (kpiOrdersEl) kpiOrdersEl.textContent = filteredTotalOrders.toLocaleString();
      if (kpiEntriesEl) {
        const startDateVal = document.getElementById("startDateFilter") ? document.getElementById("startDateFilter").value : "";
        const endDateVal = document.getElementById("endDateFilter") ? document.getElementById("endDateFilter").value : "";
        const fmtShort = (ymd) => {
          if (!ymd) return "";
          const parts = ymd.split("-");
          if (parts.length !== 3) return ymd;
          const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
          if (isNaN(d.getTime())) return ymd;
          return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
        };
        let dateLabel = "All dates";
        if (startDateVal && endDateVal) {
          dateLabel = startDateVal === endDateVal
            ? fmtShort(startDateVal)
            : `${fmtShort(startDateVal)} – ${fmtShort(endDateVal)}`;
        } else if (startDateVal) {
          dateLabel = `From ${fmtShort(startDateVal)}`;
        } else if (endDateVal) {
          dateLabel = `Up to ${fmtShort(endDateVal)}`;
        }
        const couponLabel = (!activeCouponFilter || activeCouponFilter === 'all')
          ? "All coupons"
          : activeCouponFilter.toUpperCase();
        kpiEntriesEl.textContent = `${dateLabel} • ${couponLabel} • ${totalItems} ${totalItems === 1 ? 'entry' : 'entries'}`;
      }
    }

    tbody.innerHTML = pageItems.map((t, idx) => {
      const saleAmt = parseFloat(t.amount) || 0;
      const commEarned = typeof t.commission !== 'undefined' && t.commission !== null
        ? parseFloat(t.commission)
        : 0;
      const commRate = typeof t.commissionRate !== 'undefined' && t.commissionRate !== null
        ? t.commissionRate
        : (saleAmt > 0 ? Math.round((commEarned / saleAmt) * 100) : 0);

      const commTdHtml = isFixedOnly
        ? ''
        : `<td class="badge-commission"><strong>${fmtCurrency.format(commEarned)}</strong> <span class="badge-tag badge-rate-sm">${commRate}%</span></td>`;

      return `
      <tr>
        <td>${startIndex + idx + 1}</td>
        <td><strong>${escape(t.date || '-')}</strong></td>
        <td><span class="badge-tag badge-coupon">${escape(t.couponCode || 'N/A')}</span></td>
        <td class="badge-amount">${fmtCurrency.format(saleAmt)}</td>
        ${commTdHtml}
        <td><strong>${parseInt(t.transactionCount, 10) || 1}</strong></td>
        <td><span class="badge-tag badge-success">Completed</span></td>
      </tr>
      `;
    }).join("");

    // Render Modern Mobile Cards (Zero Horizontal Scroll for Phones)
    const mobileCardsContainer = document.getElementById("transactionsMobileCards");
    if (mobileCardsContainer) {
      mobileCardsContainer.innerHTML = pageItems.map((t) => {
        const saleAmt = parseFloat(t.amount) || 0;
        const commEarned = typeof t.commission !== 'undefined' && t.commission !== null
          ? parseFloat(t.commission)
          : 0;
        const commRate = typeof t.commissionRate !== 'undefined' && t.commissionRate !== null
          ? t.commissionRate
          : (saleAmt > 0 ? Math.round((commEarned / saleAmt) * 100) : 0);
        const txCount = parseInt(t.transactionCount, 10) || 1;

        const commCardBox = isFixedOnly
          ? ''
          : `<div class="tx-commission-box">
              <div class="tx-commission-label-row">
                <span class="tx-commission-label">Commission</span>
                <span class="tx-rate-tag">${commRate}%</span>
              </div>
              <span class="tx-commission-val">${fmtCurrency.format(commEarned)}</span>
            </div>`;

        return `
        <div class="tx-card">
          <div class="tx-card-header">
            <div class="tx-card-date-badge">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="tx-cal-icon">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                <line x1="16" y1="2" x2="16" y2="6"></line>
                <line x1="8" y1="2" x2="8" y2="6"></line>
                <line x1="3" y1="10" x2="21" y2="10"></line>
              </svg>
              <span class="tx-card-date">${escape(t.date || '-')}</span>
            </div>
            <span class="badge-tag badge-success">Completed</span>
          </div>

          <div class="tx-card-body">
            <div class="tx-meta-item">
              <span class="tx-meta-label">Coupon Code</span>
              <span class="badge-tag badge-coupon">${escape(t.couponCode || 'N/A')}</span>
            </div>
            <div class="tx-meta-item tx-meta-right">
              <span class="tx-meta-label">Conversions</span>
              <span class="tx-count-pill">${txCount} Sale${txCount > 1 ? 's' : ''}</span>
            </div>
          </div>

          <div class="tx-card-footer">
            <div class="tx-amount-box">
              <span class="tx-amount-label">Sale Amount</span>
              <span class="tx-amount-val">${fmtCurrency.format(saleAmt)}</span>
            </div>
            ${commCardBox}
          </div>
        </div>
        `;
      }).join("");
    }

    // Update pagination controls
    if (paginationBar) {
      paginationBar.classList.remove("hidden");
      const rangeStartEl = document.getElementById("pageRangeStart");
      const rangeEndEl = document.getElementById("pageRangeEnd");
      const totalCountEl = document.getElementById("pageTotalCount");
      const pageIndicatorEl = document.getElementById("pageIndicatorText");

      if (rangeStartEl) rangeStartEl.textContent = totalItems === 0 ? 0 : startIndex + 1;
      if (rangeEndEl) rangeEndEl.textContent = endIndex;
      if (totalCountEl) totalCountEl.textContent = totalItems;
      if (pageIndicatorEl) pageIndicatorEl.textContent = `Page ${currentPage} of ${totalPages}`;

      const prevBtn = document.getElementById("btnPrevPage");
      const nextBtn = document.getElementById("btnNextPage");
      if (prevBtn) prevBtn.disabled = currentPage <= 1;
      if (nextBtn) nextBtn.disabled = currentPage >= totalPages;
    }
  }

  function goToPrevPage() {
    if (currentPage > 1) {
      currentPage--;
      renderCurrentPage();
    }
  }

  function goToNextPage() {
    const totalPages = Math.ceil((filteredTransactions || []).length / pageSize) || 1;
    if (currentPage < totalPages) {
      currentPage++;
      renderCurrentPage();
    }
  }

  function changePageSize(val) {
    const parsed = parseInt(val, 10);
    if (!isNaN(parsed) && parsed > 0) {
      pageSize = parsed;
      currentPage = 1;
      renderCurrentPage();
    }
  }

  function applyFilters() {
    const startDate = document.getElementById("startDateFilter") ? document.getElementById("startDateFilter").value : "";
    const endDate = document.getElementById("endDateFilter") ? document.getElementById("endDateFilter").value : "";
    const clearBtn = document.getElementById("btnClearDate");

    if (clearBtn) {
      if (startDate || endDate) {
        clearBtn.classList.remove("hidden");
      } else {
        clearBtn.classList.add("hidden");
      }
    }

    filteredTransactions = allTransactions.filter(t => {
      // 1. Per-Coupon Filter (Multi-coupon support)
      if (activeCouponFilter && activeCouponFilter !== 'all') {
        const cCode = String(t.couponCode || "").trim().toLowerCase();
        if (cCode !== activeCouponFilter.toLowerCase()) return false;
      }

      // 2. Date Range matching (dates normalized to YYYY-MM-DD)
      if (startDate || endDate) {
        const txDateStr = String(t.date || "").trim();
        if (!txDateStr) return false;

        let normalizedTxDate = txDateStr.substring(0, 10);
        if (/^\d{2}[-/]\d{2}[-/]\d{4}$/.test(txDateStr)) {
          const parts = txDateStr.split(/[-/]/);
          normalizedTxDate = `${parts[2]}-${parts[1]}-${parts[0]}`;
        }

        if (startDate && normalizedTxDate < startDate) return false;
        if (endDate && normalizedTxDate > endDate) return false;
      }

      return true;
    });

    currentPage = 1;
    renderCurrentPage();
  }

  function recalculateFilteredKPIs() {
    const startDate = document.getElementById("startDateFilter") ? document.getElementById("startDateFilter").value : "";
    const endDate = document.getElementById("endDateFilter") ? document.getElementById("endDateFilter").value : "";
    const isUnfiltered = !startDate && !endDate && (!activeCouponFilter || activeCouponFilter === 'all');

    let fTotalSales = 0;
    let fTotalNetSales = 0;
    let fTotalComm = 0;
    let fTotalOrders = 0;
    const seenFilteredRates = new Set();

    if (isUnfiltered && allTransactions.length === 0 && baseSummary && (parseFloat(baseSummary.totalAmount) > 0 || parseInt(baseSummary.totalTransactions, 10) > 0)) {
      fTotalSales = parseFloat(baseSummary.totalAmount) || 0;
      fTotalNetSales = typeof baseSummary.totalNetAmount !== 'undefined' ? (parseFloat(baseSummary.totalNetAmount) || 0) : fTotalSales;
      fTotalComm = parseFloat(baseSummary.totalCommission) || 0;
      fTotalOrders = parseInt(baseSummary.totalTransactions, 10) || 0;
    } else {
      for (let i = 0; i < filteredTransactions.length; i++) {
        const t = filteredTransactions[i];
        const sale = parseFloat(t.amount) || 0;
        const netSale = typeof t.netAmount !== 'undefined' && t.netAmount !== null ? (parseFloat(t.netAmount) || 0) : sale;
        const count = parseInt(t.transactionCount, 10) || 1;
        const commRate = typeof t.commissionRate !== 'undefined' && t.commissionRate !== null ? t.commissionRate : 10;
        const comm = typeof t.commission !== 'undefined' && t.commission !== null
          ? parseFloat(t.commission)
          : Math.round(sale * (commRate / 100) * 100) / 100;

        fTotalSales += sale;
        fTotalNetSales += netSale;
        fTotalComm += comm;
        fTotalOrders += count;
        if (typeof commRate === 'number' && !isNaN(commRate)) seenFilteredRates.add(commRate);
      }
    }

    fTotalSales = Math.round(fTotalSales * 100) / 100;
    fTotalNetSales = Math.round(fTotalNetSales * 100) / 100;
    fTotalComm = Math.round(fTotalComm * 100) / 100;

    const fmtCurrency = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2
    });

    const kpiTotalAmount = document.getElementById("kpiTotalAmount");
    const kpiTotalNetAmount = document.getElementById("kpiTotalNetAmount");
    const kpiTotalCommission = document.getElementById("kpiTotalCommission");
    const kpiTotalTransactions = document.getElementById("kpiTotalTransactions");
    const kpiCommissionRateBadge = document.getElementById("kpiCommissionRateBadge");

    const isFixedOnly = baseSummary && baseSummary.dealType === "Fixed";

    if (kpiTotalAmount) kpiTotalAmount.textContent = fmtCurrency.format(fTotalSales);
    if (kpiTotalNetAmount) kpiTotalNetAmount.textContent = fmtCurrency.format(fTotalNetSales);
    if (kpiTotalTransactions) kpiTotalTransactions.textContent = fTotalOrders.toLocaleString();

    if (!isFixedOnly) {
      if (kpiTotalCommission) kpiTotalCommission.textContent = fmtCurrency.format(fTotalComm);

      if (kpiCommissionRateBadge) {
        if (isUnfiltered && baseSummary && baseSummary.commissionRateDisplay) {
          kpiCommissionRateBadge.textContent = baseSummary.commissionRateDisplay;
          kpiCommissionRateBadge.classList.remove("hidden");
        } else if (seenFilteredRates.size > 0) {
          const sortedRates = Array.from(seenFilteredRates).sort((a, b) => a - b);
          kpiCommissionRateBadge.textContent = sortedRates.length > 1 ? sortedRates.join("% / ") + "%" : (sortedRates[0] + "%");
          kpiCommissionRateBadge.classList.remove("hidden");
        }
      }
    }
  }

  function setCouponFilter(coupon) {
    if (activeCouponFilter.toLowerCase() === (coupon || "").toLowerCase() && coupon !== 'all') {
      activeCouponFilter = 'all';
    } else {
      activeCouponFilter = coupon || 'all';
    }

    // Update active state on chips
    document.querySelectorAll(".coupon-chip").forEach(chip => {
      const chipCpn = chip.getAttribute("data-coupon") || "";
      if (chipCpn.toLowerCase() === activeCouponFilter.toLowerCase()) {
        chip.classList.add("active");
      } else {
        chip.classList.remove("active");
      }
    });

    // Update active state on combobox trigger label if rendered (for 5+ coupons)
    updateCouponComboLabel();
    closeCouponComboMenu();

    applyFilters();
  }

  function toggleCouponComboMenu(event) {
    if (event) event.stopPropagation();
    const menu = document.getElementById("couponComboMenu");
    if (!menu) return;
    const isHidden = menu.classList.toggle("hidden");
    if (!isHidden) {
      const searchInput = document.getElementById("couponComboSearchInput");
      if (searchInput) {
        searchInput.value = "";
        filterCouponComboOptions("");
        setTimeout(() => searchInput.focus(), 30);
      }
    }
  }

  function closeCouponComboMenu() {
    const menu = document.getElementById("couponComboMenu");
    if (menu) menu.classList.add("hidden");
  }

  function updateCouponComboLabel() {
    const labelEl = document.getElementById("couponComboLabelText");
    if (!labelEl) return;
    const totalOrders = cachedCouponBreakdown.reduce((acc, cur) => acc + (parseInt(cur.orders, 10) || 0), 0);
    if (!activeCouponFilter || activeCouponFilter === 'all') {
      labelEl.textContent = `All (${cachedCouponBreakdown.length} codes • ${totalOrders} orders)`;
    } else {
      const found = cachedCouponBreakdown.find(item => (item.coupon || "").toLowerCase() === activeCouponFilter.toLowerCase());
      if (found) {
        const isFixedOnly = baseSummary && baseSummary.dealType === "Fixed";
        const rateTxt = isFixedOnly ? '' : ` @ ${typeof found.commissionRate === 'number' ? found.commissionRate : 0}%`;
        labelEl.textContent = `${found.coupon}${rateTxt} (${found.orders || 0} orders)`;
      } else {
        labelEl.textContent = activeCouponFilter;
      }
    }
  }

  function filterCouponComboOptions(query) {
    const listEl = document.getElementById("couponComboOptionsList");
    if (!listEl) return;
    const q = String(query || "").trim().toLowerCase();
    const escape = window.AppUI ? window.AppUI.escapeHtml : (s => s);
    const totalOrders = cachedCouponBreakdown.reduce((acc, cur) => acc + (parseInt(cur.orders, 10) || 0), 0);
    const isFixedOnly = baseSummary && baseSummary.dealType === "Fixed";

    const filtered = q
      ? cachedCouponBreakdown.filter(item => String(item.coupon || "").toLowerCase().includes(q))
      : cachedCouponBreakdown;

    let html = "";
    if (!q) {
      const isAllAct = !activeCouponFilter || activeCouponFilter === 'all';
      html += `
        <button type="button" class="coupon-combo-option ${isAllAct ? 'active' : ''}" onclick="setCouponFilter('all')">
          <span>All (${cachedCouponBreakdown.length} codes)</span>
          <span class="combo-opt-meta">${totalOrders} orders</span>
        </button>
      `;
    }

    if (filtered.length === 0) {
      html += `<div class="coupon-combo-empty">No matching coupon found</div>`;
    } else {
      html += filtered.map(item => {
        const cpn = escape(item.coupon || "");
        const orders = item.orders || 0;
        const rate = typeof item.commissionRate === 'number' ? item.commissionRate : 0;
        const isAct = activeCouponFilter.toLowerCase() === cpn.toLowerCase();
        const rateTxt = isFixedOnly ? '' : `${rate}% • `;
        return `
          <button type="button" class="coupon-combo-option ${isAct ? 'active' : ''}" onclick="setCouponFilter('${cpn}')">
            <span class="combo-opt-name">${cpn}</span>
            <span class="combo-opt-meta">${rateTxt}${orders} orders</span>
          </button>
        `;
      }).join("");
    }

    listEl.innerHTML = html;
  }

  document.addEventListener("click", function (e) {
    const combo = document.getElementById("couponComboWrap");
    if (combo && !combo.contains(e.target)) {
      closeCouponComboMenu();
    }
  });

  function renderCouponChips(breakdownList) {
    const bar = document.getElementById("couponChipsBar");
    if (!bar) return;

    cachedCouponBreakdown = breakdownList || [];

    const modeSwitcher = document.getElementById("tableModeSwitcher");
    const btnTx = document.getElementById("btnModeTransactions");
    const btnLb = document.getElementById("btnModeLeaderboard");
    if (modeSwitcher) {
      if (cachedCouponBreakdown.length >= 6) {
        modeSwitcher.classList.remove("hidden");
        if (btnTx) btnTx.textContent = `Transactions (${allTransactions.length})`;
        if (btnLb) btnLb.textContent = `Leaderboard (${cachedCouponBreakdown.length})`;
      } else {
        modeSwitcher.classList.add("hidden");
        if (currentActivityTab !== 'transactions') {
          setActivityTab('transactions');
        }
      }
    }
    if (currentActivityTab === 'leaderboard') {
      renderLeaderboard();
    }

    // Strict Condition: ONLY show coupon filter if creator has 2+ coupons!
    if (!breakdownList || breakdownList.length <= 1) {
      bar.innerHTML = "";
      bar.classList.remove("has-combo");
      bar.classList.add("hidden");
      return;
    }

    const fmtCurrency = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    });
    const escape = window.AppUI ? window.AppUI.escapeHtml : (s => s);
    const totalOrders = breakdownList.reduce((acc, cur) => acc + (parseInt(cur.orders, 10) || 0), 0);
    const isFixedOnly = baseSummary && baseSummary.dealType === "Fixed";

    // For 5+ (or 100s) coupons, render a compact searchable combobox right in the filter bar
    if (breakdownList.length >= 5) {
      bar.classList.add("has-combo");
      bar.innerHTML = `
        <div class="coupon-pills-label">Coupon:</div>
        <div class="coupon-combo-wrap" id="couponComboWrap">
          <button type="button" class="coupon-combo-trigger" onclick="toggleCouponComboMenu(event)">
            <span id="couponComboLabelText">All (${breakdownList.length} codes • ${totalOrders} orders)</span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" class="combo-chevron">
              <polyline points="6 9 12 15 18 9"></polyline>
            </svg>
          </button>
          <div class="coupon-combo-menu hidden" id="couponComboMenu" onclick="event.stopPropagation()">
            <div class="coupon-combo-search-wrap">
              <input type="text" id="couponComboSearchInput" class="coupon-combo-search"
                placeholder="Search ${breakdownList.length} codes..." oninput="filterCouponComboOptions(this.value)">
            </div>
            <div class="coupon-combo-options" id="couponComboOptionsList"></div>
          </div>
        </div>
      `;
      updateCouponComboLabel();
      filterCouponComboOptions("");
      bar.classList.remove("hidden");
      return;
    }
    bar.classList.remove("has-combo");

    let html = `
      <div class="coupon-pills-label">Filter Coupon:</div>
      <button type="button" class="coupon-chip ${activeCouponFilter === 'all' ? 'active' : ''}" data-coupon="all" onclick="setCouponFilter('all')">
        All (${totalOrders})
      </button>
    `;

    breakdownList.forEach(item => {
      const cpn = escape(item.coupon || "");
      const isAct = activeCouponFilter.toLowerCase() === cpn.toLowerCase();
      const rate = typeof item.commissionRate === 'number' ? item.commissionRate : 0;
      const orders = item.orders || 0;
      const sales = parseFloat(item.sales ?? item.gross ?? item.amount) || 0;
      const rateChipHtml = isFixedOnly ? '' : `<span class="chip-cpn-rate">${rate}%</span>`;
      html += `
        <button type="button" class="coupon-chip ${isAct ? 'active' : ''}" data-coupon="${cpn}" onclick="setCouponFilter('${cpn}')" title="${cpn}: ${orders} orders, ${fmtCurrency.format(sales)} sales">
          <span class="chip-cpn-name">${cpn}</span>
          ${rateChipHtml}
          <span class="chip-cpn-count">${orders}</span>
        </button>
      `;
    });

    bar.innerHTML = html;
    bar.classList.remove("hidden");
  }

  function handleDateFilterChange() {
    syncDateInputBounds();
    const { todayStr, cutoff60Str } = getDateBounds();
    const startInput = document.getElementById("startDateFilter");
    const endInput = document.getElementById("endDateFilter");
    if (startInput && startInput.value && startInput.value < cutoff60Str) {
      startInput.value = cutoff60Str;
    }
    if (endInput && endInput.value && endInput.value > todayStr) {
      endInput.value = todayStr;
    }
    if (startInput && endInput && startInput.value && endInput.value && startInput.value > endInput.value) {
      endInput.value = startInput.value;
    }
    document.querySelectorAll(".date-preset-btn").forEach(btn => btn.classList.remove("active"));
    applyFilters();
  }

  function clearDateFilter() {
    setDatePreset('month');
  }

  function setDatePreset(preset) {
    const startInput = document.getElementById("startDateFilter");
    const endInput = document.getElementById("endDateFilter");
    if (!startInput || !endInput) return;

    syncDateInputBounds();
    const { todayStr, cutoff60Str, monthStartStr } = getDateBounds();
    const now = new Date();

    document.querySelectorAll(".date-preset-btn").forEach(btn => btn.classList.remove("active"));
    const activeBtn = document.getElementById(`preset_${preset}`);
    if (activeBtn) activeBtn.classList.add("active");

    if (preset === '60days' || preset === 'all') {
      startInput.value = cutoff60Str;
      endInput.value = todayStr;
    } else if (preset === 'today') {
      startInput.value = todayStr;
      endInput.value = todayStr;
    } else if (preset === '7days') {
      const d7 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
      const d7Str = toYmd(d7);
      startInput.value = d7Str < cutoff60Str ? cutoff60Str : d7Str;
      endInput.value = todayStr;
    } else if (preset === 'month') {
      startInput.value = monthStartStr;
      endInput.value = todayStr;
    }

    applyFilters();
  }

  // View Mode: 'cards' (Mobile-friendly, zero horizontal scroll) vs 'table' (Traditional desktop grid)
  let currentViewMode = window.innerWidth <= 768 ? 'cards' : 'table';
  const savedView = localStorage.getItem("preferred_tx_view");
  if (savedView) {
    currentViewMode = savedView;
  }

  function setTableViewMode(mode) {
    currentViewMode = mode;
    localStorage.setItem("preferred_tx_view", mode);
    updateViewModeUI();
  }

  function setActivityTab(tab) {
    currentActivityTab = tab === 'leaderboard' ? 'leaderboard' : 'transactions';
    const btnTx = document.getElementById("btnModeTransactions");
    const btnLb = document.getElementById("btnModeLeaderboard");
    const lbView = document.getElementById("leaderboardView");
    const filteredKpis = document.getElementById("filteredSummaryKpis");
    const tableWrap = document.getElementById("tableResponsiveWrap");
    const cardsWrap = document.getElementById("transactionsMobileCards");
    const paginationBar = document.getElementById("paginationBar");
    const emptyState = document.getElementById("emptyState");

    if (btnTx) btnTx.classList.toggle("active", currentActivityTab === 'transactions');
    if (btnLb) btnLb.classList.toggle("active", currentActivityTab === 'leaderboard');

    if (currentActivityTab === 'leaderboard') {
      if (filteredKpis) filteredKpis.classList.add("hidden");
      if (tableWrap) tableWrap.classList.add("hidden");
      if (cardsWrap) cardsWrap.classList.add("hidden");
      if (paginationBar) paginationBar.classList.add("hidden");
      if (emptyState) emptyState.classList.add("hidden");
      if (lbView) lbView.classList.remove("hidden");
      renderLeaderboard();
    } else {
      if (lbView) lbView.classList.add("hidden");
      if (tableWrap) tableWrap.classList.remove("hidden");
      if (cardsWrap) cardsWrap.classList.remove("hidden");
      renderCurrentPage();
    }
  }

  function renderLeaderboard() {
    const tbody = document.getElementById("leaderboardTableBody");
    const mobileWrap = document.getElementById("leaderboardMobileCards");
    const countHint = document.getElementById("leaderboardCountHint");
    const thLbComm = document.getElementById("thLbCommission");
    const searchInput = document.getElementById("leaderboardSearchInput");
    if (!tbody) return;

    const q = searchInput ? searchInput.value.trim().toLowerCase() : "";
    const isFixedOnly = baseSummary && baseSummary.dealType === "Fixed";
    if (thLbComm) thLbComm.classList.toggle("hidden", !!isFixedOnly);

    const rows = q
      ? cachedCouponBreakdown.filter(item => String(item.coupon || "").toLowerCase().includes(q))
      : cachedCouponBreakdown;

    if (countHint) countHint.textContent = `${rows.length} of ${cachedCouponBreakdown.length} codes`;

    const fmtCurrency = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2
    });
    const escape = window.AppUI ? window.AppUI.escapeHtml : (s => s);

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="${isFixedOnly ? 4 : 5}" style="text-align:center; padding: 30px; color: var(--color-muted);">No matching coupon codes found.</td></tr>`;
      if (mobileWrap) mobileWrap.innerHTML = `<div style="text-align:center; padding: 24px; color: var(--color-muted);">No matching coupon codes found.</div>`;
      return;
    }

    tbody.innerHTML = rows.map((item, idx) => {
      const cpn = escape(item.coupon || "N/A");
      const orders = parseInt(item.orders, 10) || 0;
      const sales = parseFloat(item.sales ?? item.gross ?? item.amount) || 0;
      const comm = parseFloat(item.commission) || 0;
      const rate = typeof item.commissionRate === 'number' ? item.commissionRate : 0;
      const commTd = isFixedOnly
        ? ''
        : `<td class="badge-commission"><strong>${fmtCurrency.format(comm)}</strong> <span class="badge-tag badge-rate-sm">${rate}%</span></td>`;

      return `
        <tr onclick="setCouponFilter('${cpn}'); setActivityTab('transactions');" style="cursor:pointer;" title="Click to view transactions for ${cpn}">
          <td><strong>#${idx + 1}</strong></td>
          <td><span class="badge-tag badge-coupon">${cpn}</span></td>
          <td><strong>${orders.toLocaleString()}</strong></td>
          <td class="badge-amount">${fmtCurrency.format(sales)}</td>
          ${commTd}
        </tr>
      `;
    }).join("");

    if (mobileWrap) {
      mobileWrap.innerHTML = rows.map((item, idx) => {
        const cpn = escape(item.coupon || "N/A");
        const orders = parseInt(item.orders, 10) || 0;
        const sales = parseFloat(item.sales ?? item.gross ?? item.amount) || 0;
        const comm = parseFloat(item.commission) || 0;
        const rate = typeof item.commissionRate === 'number' ? item.commissionRate : 0;
        const commBox = isFixedOnly
          ? ''
          : `<div class="tx-commission-box">
              <div class="tx-commission-label-row">
                <span class="tx-commission-label">Commission</span>
                <span class="tx-rate-tag">${rate}%</span>
              </div>
              <span class="tx-commission-val">${fmtCurrency.format(comm)}</span>
            </div>`;

        return `
          <div class="tx-card" onclick="setCouponFilter('${cpn}'); setActivityTab('transactions');" style="cursor:pointer;">
            <div class="tx-card-header">
              <span class="badge-tag badge-coupon">${cpn}</span>
              <span class="tx-count-pill">Rank #${idx + 1} • ${orders.toLocaleString()} orders</span>
            </div>
            <div class="tx-card-footer" style="margin-top: 10px;">
              <div class="tx-amount-box">
                <span class="tx-amount-label">Gross Sales</span>
                <span class="tx-amount-val">${fmtCurrency.format(sales)}</span>
              </div>
              ${commBox}
            </div>
          </div>
        `;
      }).join("");
    }
  }

  function updateViewModeUI() {
    const tableWrap = document.getElementById("tableResponsiveWrap");
    const cardsWrap = document.getElementById("transactionsMobileCards");
    const lbTableWrap = document.getElementById("leaderboardTableWrap");
    const lbCardsWrap = document.getElementById("leaderboardMobileCards");
    const btnCards = document.getElementById("btnViewCards");
    const btnTable = document.getElementById("btnViewTable");

    const tbody = document.getElementById("transactionsTableBody");
    const hasTxContent = (filteredTransactions && filteredTransactions.length > 0) || (tbody && tbody.children.length > 0);

    if (currentViewMode === 'cards') {
      if (tableWrap) tableWrap.style.display = 'none';
      if (cardsWrap) cardsWrap.style.display = hasTxContent ? 'flex' : 'none';
      if (lbTableWrap) lbTableWrap.style.display = 'none';
      if (lbCardsWrap) lbCardsWrap.style.display = 'flex';
      if (btnCards) btnCards.classList.add('active');
      if (btnTable) btnTable.classList.remove('active');
    } else {
      if (tableWrap) tableWrap.style.display = hasTxContent ? 'block' : 'none';
      if (cardsWrap) cardsWrap.style.display = 'none';
      if (lbTableWrap) lbTableWrap.style.display = 'block';
      if (lbCardsWrap) lbCardsWrap.style.display = 'none';
      if (btnCards) btnCards.classList.remove('active');
      if (btnTable) btnTable.classList.add('active');
    }
  }

  window.addEventListener("DOMContentLoaded", updateViewModeUI);
  window.addEventListener("resize", function () {
    if (!localStorage.getItem("preferred_tx_view")) {
      currentViewMode = window.innerWidth <= 768 ? 'cards' : 'table';
      updateViewModeUI();
    }
  });

  window.AppTable = {
    setBaseSummary,
    initDefaultMonthFilter,
    resetTableState,
    setTransactionsData,
    getTransactions,
    renderCurrentPage,
    goToPrevPage,
    goToNextPage,
    changePageSize,
    applyFilters,
    handleDateFilterChange,
    clearDateFilter,
    setDatePreset,
    setTableViewMode,
    updateViewModeUI,
    setCouponFilter,
    renderCouponChips,
    setActivityTab,
    renderLeaderboard
  };

  // Global functions for inline HTML event handlers
  window.renderCurrentPage = renderCurrentPage;
  window.goToPrevPage = goToPrevPage;
  window.goToNextPage = goToNextPage;
  window.changePageSize = changePageSize;
  window.applyFilters = applyFilters;
  window.handleDateFilterChange = handleDateFilterChange;
  window.clearDateFilter = clearDateFilter;
  window.setDatePreset = setDatePreset;
  window.setTableViewMode = setTableViewMode;
  window.setCouponFilter = setCouponFilter;
  window.renderCouponChips = renderCouponChips;
  window.toggleCouponComboMenu = toggleCouponComboMenu;
  window.filterCouponComboOptions = filterCouponComboOptions;
  window.setActivityTab = setActivityTab;
  window.renderLeaderboard = renderLeaderboard;
})(window);
