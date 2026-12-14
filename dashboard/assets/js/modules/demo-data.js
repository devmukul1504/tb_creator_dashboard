/**
 * Demo Data Module (Standalone & Removable)
 * -----------------------------------------
 * Self-contained demo dataset for testing KPIs, charts, filters, pagination,
 * and coupon leaderboard without touching backend/production logic.
 * To remove for production: delete this file, remove its <script> tag and
 * #btnDemoDataToggle from dashboard/index.html.
 */
(function (window) {
  'use strict';

  let isDemoMode = false;

  function syncDemoButtons() {
    const headerBtn = document.getElementById("btnDemoDataToggle");
    const headerTxt = document.getElementById("btnDemoDataToggleText");
    if (headerBtn && headerTxt) {
      headerBtn.classList.toggle("is-active", isDemoMode);
      headerTxt.textContent = isDemoMode ? "Exit Demo Data" : "Load Demo Data";
    }

    const setupBtn = document.getElementById("btnSamplePreview");
    const setupTxt = document.getElementById("btnSamplePreviewText");
    if (setupBtn && setupTxt) {
      setupBtn.classList.toggle("is-active", isDemoMode);
      setupTxt.textContent = isDemoMode ? "Exit Demo Data" : "Load Demo Data";
    }
  }

  function buildFullDemoDataset() {
    const now = new Date();
    const coupons = ["CREATOR10", "TESTBOOK20", "MEGA50", "SSCPRO", "PASS100", "BANKING15"];
    const dayOffsets = [0, 0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 13, 14, 16, 18, 20, 22, 24, 26, 28, 30, 33, 36, 39, 42, 45, 50];
    const amounts = [2499, 1499, 3499, 1999, 4499, 2999, 999, 3999, 5499, 2499, 1999, 4999, 3499, 2999, 1499, 3999, 2499, 4499, 1999, 3499, 2999, 1499, 5999, 2499, 1999, 3999, 2999, 4499];
    const ordersList = [3, 2, 4, 2, 5, 3, 1, 4, 6, 3, 2, 5, 4, 3, 2, 4, 3, 5, 2, 4, 3, 2, 6, 3, 2, 4, 3, 5];

    const transactions = [];
    const breakdownMap = {};
    let totalAmount = 0;
    let totalCommission = 0;
    let totalConversions = 0;

    dayOffsets.forEach((offset, idx) => {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const cpn = coupons[idx % coupons.length];
      const amt = amounts[idx % amounts.length];
      const netAmt = Math.round((amt / 1.18) * 100) / 100;
      const comm = Math.round(netAmt * 0.15 * 100) / 100;
      const orders = ordersList[idx % ordersList.length];

      transactions.push({
        date: dateStr,
        couponCode: cpn,
        coupon: cpn,
        amount: amt,
        commission: comm,
        commissionRate: 15,
        transactionCount: orders
      });

      if (!breakdownMap[cpn]) {
        breakdownMap[cpn] = { coupon: cpn, sales: 0, netSales: 0, commission: 0, orders: 0, rate: 15 };
      }
      breakdownMap[cpn].sales += amt;
      breakdownMap[cpn].netSales += netAmt;
      breakdownMap[cpn].commission += comm;
      breakdownMap[cpn].orders += orders;

      totalAmount += amt;
      totalCommission += comm;
      totalConversions += orders;
    });

    const totalNetAmount = Math.round((totalAmount / 1.18) * 100) / 100;
    const summary = {
      creatorName: "Demo Creator",
      totalAmount: Math.round(totalAmount * 100) / 100,
      totalNetAmount,
      totalCommission: Math.round(totalCommission * 100) / 100,
      commissionRate: 15,
      commissionRateDisplay: "15%",
      dealType: "Commission",
      totalTransactions: totalConversions,
      totalConversions,
      coupons: coupons.join(", "),
      couponBreakdown: Object.values(breakdownMap).map(b => ({
        ...b,
        sales: Math.round(b.sales * 100) / 100,
        commission: Math.round(b.commission * 100) / 100
      }))
    };

    return { transactions, summary };
  }

  function applyDataset(transactions, summary) {
    if (window.AppTable) {
      if (window.AppTable.setBaseSummary) window.AppTable.setBaseSummary(summary || {});
      if (window.AppTable.setTransactionsData) window.AppTable.setTransactionsData(transactions || []);
    }
    if (window.AppDashboard && window.AppDashboard.updateKPIs) {
      window.AppDashboard.updateKPIs(summary || {});
    }
    if (window.AppAnalytics && window.AppAnalytics.updateAnalytics) {
      window.AppAnalytics.updateAnalytics(transactions || [], summary || {});
    }
  }

  function toggleDemoMode() {
    isDemoMode = !isDemoMode;
    syncDemoButtons();

    if (isDemoMode) {
      const demo = buildFullDemoDataset();
      applyDataset(demo.transactions, demo.summary);
      if (window.AppUI && window.AppUI.showToast) {
        window.AppUI.showToast("Demo data loaded! Test KPIs, charts, transactions & leaderboard ✓", "success");
      }
    } else {
      const snap = (window.AppDashboard && window.AppDashboard.getLiveSnapshot)
        ? window.AppDashboard.getLiveSnapshot()
        : { transactions: [], summary: {} };
      applyDataset(snap.transactions || [], snap.summary || {});
      if (window.AppUI && window.AppUI.showToast) {
        window.AppUI.showToast("Returned to live data", "success");
      }
    }
  }

  function resetDemoMode() {
    isDemoMode = false;
    syncDemoButtons();
  }

  window.AppDemo = {
    toggleDemoMode,
    resetDemoMode,
    isActive: () => isDemoMode
  };
  window.toggleDemoMode = toggleDemoMode;
})(window);
