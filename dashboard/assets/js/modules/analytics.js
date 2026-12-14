/**
 * Analytics Module - Adaptive Trend, Coupon Split, Velocity, Insights & Sparklines (Chart.js)
 * Automatically adapts to 0, 1, 2-5, or 6+ (100+) coupon creators & Fixed-only deals.
 */
(function (window) {
  'use strict';

  let trendChartInstance = null;
  let topCouponsChartInstance = null;
  let velocityChartInstance = null;

  let currentTrendRange = '7d';
  let currentTrendMetric = 'revenue';
  let currentTrendChartType = 'line';
  let currentSecondaryChartType = 'bar';

  let cachedTransactions = [];
  let cachedBreakdown = [];
  let cachedSummary = {};
  let cachedIsFixedOnly = false;
  let realTransactions = [];
  let realSummary = {};
  let isSamplePreview = false;

  const fmtFullINR = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2
  });

  const fmtCompactINR = (val) => {
    const n = Number(val) || 0;
    if (n >= 100000) return '₹' + (n / 100000).toFixed(1).replace(/\.0$/, '') + 'L';
    if (n >= 1000) return '₹' + (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    return '₹' + Math.round(n);
  };

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeDateStr(rawDate) {
    const s = String(rawDate || '').trim();
    if (!s) return '';
    if (/^\d{2}[-/]\d{2}[-/]\d{4}$/.test(s)) {
      const parts = s.split(/[-/]/);
      return `${parts[2]}-${parts[1]}-${parts[0]}`;
    }
    const iso = s.substring(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : '';
  }

  function createAreaGradient(ctx, colorStart, colorEnd) {
    const gradient = ctx.createLinearGradient(0, 0, 0, 240);
    gradient.addColorStop(0, colorStart);
    gradient.addColorStop(1, colorEnd);
    return gradient;
  }

  function getPrimaryCouponCode() {
    const raw = (cachedSummary && cachedSummary.coupons) || (realSummary && realSummary.coupons) || "";
    const first = String(raw).split(/[,;]/).map(s => s.trim()).filter(Boolean)[0];
    if (first) return first;
    const kpiEl = document.getElementById("kpiCoupons");
    const txt = kpiEl ? kpiEl.textContent.split(",")[0].trim() : "";
    return (txt && txt !== "N/A" && !txt.includes("Active Codes")) ? txt : "YOUR_CODE";
  }

  function syncEmptyStateUI(hasData) {
    const banner = document.getElementById("initialSetupBanner");
    const hub = document.getElementById("shareEarnHub");
    const grid = document.getElementById("analyticsGrid");
    const bentoRow = document.getElementById("analyticsBentoRow");
    const overlays = ["trendEmptyOverlay", "secondaryEmptyOverlay", "velocityEmptyOverlay"];
    const previewBtn = document.getElementById("btnSamplePreview");
    const previewText = document.getElementById("btnSamplePreviewText");

    if (banner) {
      banner.classList.toggle("hidden", realTransactions.length > 0);
    }

    // Option C: Replace empty charts with Share & Earn Hub when no data & not previewing
    if (hub) hub.classList.toggle("hidden", hasData);
    if (grid) grid.classList.toggle("hidden", !hasData);
    if (bentoRow) bentoRow.classList.toggle("hidden", !hasData);

    overlays.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.classList.toggle("hidden", hasData);
    });

    if (!hasData) {
      const code = getPrimaryCouponCode();
      const hubCodeEl = document.getElementById("hubCouponCode");
      if (hubCodeEl) hubCodeEl.textContent = code === "YOUR_CODE" ? "Assigned Soon" : code;

      const ytEl = document.getElementById("hubTemplateYoutube");
      const tgEl = document.getElementById("hubTemplateTelegram");
      if (ytEl) {
        ytEl.innerHTML = `Prepare smarter with Testbook Pass &amp; Courses! Use code <strong class="hub-inline-code">${escapeHtml(code)}</strong> for an instant extra discount.`;
      }
      if (tgEl) {
        tgEl.innerHTML = `Special Student Offer! Unlock Testbook Pass Pro at the lowest price using coupon <strong class="hub-inline-code">${escapeHtml(code)}</strong> today.`;
      }
    }

    if (previewBtn && previewText) {
      previewBtn.classList.toggle("is-active", isSamplePreview);
      previewText.textContent = isSamplePreview ? "Exit Sample Preview" : "Preview Sample Analytics";
    }
  }

  function copyShareTemplate(platform) {
    const code = getPrimaryCouponCode();
    const text = platform === 'telegram'
      ? `Special Student Offer! Unlock Testbook Pass Pro at the lowest price using coupon ${code} today.`
      : `Prepare smarter with Testbook Pass & Courses! Use code ${code} for an instant extra discount.`;

    if (window.AppUI && window.AppUI.copyToClipboard) {
      window.AppUI.copyToClipboard(text, `${platform === 'telegram' ? 'Telegram/WhatsApp post' : 'YouTube caption'} copied!`);
    }
  }

  function renderAnalyticsInternal(transactions, summary) {
    const section = document.getElementById("analyticsSection");
    if (!section) return;

    cachedTransactions = transactions || [];
    cachedSummary = summary || {};
    cachedBreakdown = (summary && summary.couponBreakdown) ? summary.couponBreakdown : [];
    cachedIsFixedOnly = !!(summary && summary.dealType === "Fixed");

    const hasData = cachedTransactions.length > 0;
    syncEmptyStateUI(hasData);

    updateMomGrowthBadges(cachedTransactions, cachedSummary);
    renderPerformanceInsights(cachedTransactions, cachedSummary);
    renderRecentTransactionsFeed(cachedTransactions);
    renderKpiSparklines(cachedTransactions);

    // Always keep analytics section visible to avoid blank spaces on Overview
    section.classList.remove("hidden");

    if (typeof Chart === 'undefined') {
      return;
    }

    const grid = document.getElementById("analyticsGrid");
    const topCard = document.getElementById("topCouponsCard");
    const topTitle = document.getElementById("topCouponsTitle");
    const topSub = document.getElementById("topCouponsSub");
    const trendSub = document.getElementById("trendChartSub");
    const secToggle = document.getElementById("secondaryChartToggle");

    if (grid) grid.classList.remove("single-col");
    if (topCard) topCard.classList.remove("hidden");

    if (trendSub) {
      trendSub.textContent = cachedIsFixedOnly
        ? "Aggregated gross sales over time"
        : "Gross sales vs commission over time";
    }

    const cpnCount = cachedBreakdown.length;
    if (cpnCount <= 1) {
      if (secToggle) secToggle.classList.add("hidden");
      if (topTitle) topTitle.textContent = "Day-of-Week Performance";
      if (topSub) topSub.textContent = "Sales momentum across Monday to Sunday";
    } else {
      if (secToggle) secToggle.classList.remove("hidden");
      if (cpnCount <= 5) {
        if (topTitle) topTitle.textContent = "Coupon Comparison";
        if (topSub) topSub.textContent = cachedIsFixedOnly
          ? `Gross sales across your ${cpnCount} active codes`
          : `Commission split across your ${cpnCount} active codes`;
      } else {
        if (topTitle) topTitle.textContent = "Top Performing Coupons";
        if (topSub) topSub.textContent = `Top 5 of ${cpnCount} codes + remaining grouped`;
      }
    }

    renderTrendChart();
    if (cpnCount >= 2) {
      renderTopCouponsChart();
    } else {
      renderWeekdayChart();
    }
    renderVelocityChart();
  }

  function updateMomGrowthBadges(transactions, summary) {
    const now = new Date();
    const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    const currWeekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7, 0, 0, 0, 0);

    let last7dCommission = 0;
    let last7dOrders = 0;
    let totalSales = 0;
    let totalOrders = 0;

    (transactions || []).forEach(t => {
      const txOrders = parseInt(t.transactionCount, 10) || Number(t.orders) || Number(t.conversions) || 1;
      totalSales += Number(t.amount) || 0;
      totalOrders += txOrders;

      const rawDate = normalizeDateStr(t.date);
      if (!rawDate) return;
      const [y, m, d] = rawDate.split("-").map(Number);
      const dt = new Date(y, m - 1, d, 12, 0, 0, 0);
      if (dt >= currWeekStart && dt <= todayEnd) {
        last7dCommission += Number(t.commission) || 0;
        last7dOrders += txOrders;
      }
    });

    if (summary) {
      if (Number(summary.totalAmount) > 0) totalSales = Number(summary.totalAmount);
      const sumOrders = Number(summary.totalConversions) || Number(summary.totalTransactions) || 0;
      if (sumOrders > 0) totalOrders = sumOrders;
    }

    const setInfoPill = (elId, text, show) => {
      const el = document.getElementById(elId);
      if (!el) return;
      el.classList.remove("is-up", "is-down", "is-new", "hidden");
      if (!show) {
        el.classList.add("hidden");
        return;
      }
      el.classList.add("is-new");
      el.textContent = text;
    };

    const hasTx = (transactions || []).length > 0;
    const aov = totalOrders > 0 ? Math.round(totalSales / totalOrders) : 0;
    setInfoPill("momSalesBadge", totalOrders > 0 ? `Avg Order: ${fmtFullINR.format(aov).replace(/\.00$/, "")}` : "Ready to track sales", true);
    setInfoPill("momCommissionBadge", hasTx ? `Last 7d: ${fmtFullINR.format(last7dCommission)}` : "Ready to earn", true);
    setInfoPill("momOrdersBadge", hasTx ? `Last 7d: ${last7dOrders} orders` : "Awaiting 1st order", true);
  }

  function buildTrendSeries(range) {
    const days = range === '60d' ? 60 : (range === '30d' ? 30 : 7);
    const now = new Date();
    const map = {};
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    // Build continuous date axis so 0-tx days or empty state still render cleanly
    const keys = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      keys.push(key);
      map[key] = { sales: 0, comm: 0, orders: 0 };
    }

    cachedTransactions.forEach(t => {
      const rawDate = normalizeDateStr(t.date);
      if (!rawDate) return;
      if (!map[rawDate]) return;
      map[rawDate].sales += parseFloat(t.amount) || 0;
      map[rawDate].comm += parseFloat(t.commission) || 0;
      map[rawDate].orders += parseInt(t.transactionCount, 10) || 1;
    });

    const labels = keys.map(k => {
      const parts = k.split('-');
      const mIdx = parseInt(parts[1], 10) - 1;
      const mName = monthNames[mIdx] || parts[1];
      return `${mName} ${parseInt(parts[2], 10)}`;
    });

    return {
      labels,
      sales: keys.map(k => Math.round(map[k].sales * 100) / 100),
      comm: keys.map(k => Math.round(map[k].comm * 100) / 100),
      orders: keys.map(k => map[k].orders)
    };
  }

  function renderTrendChart() {
    const canvas = document.getElementById("trendChartCanvas");
    if (!canvas || typeof Chart === 'undefined') return;

    const ctx = canvas.getContext('2d');
    const series = buildTrendSeries(currentTrendRange);
    const isBar = currentTrendChartType === 'bar';
    let datasets = [];

    if (currentTrendMetric === 'orders') {
      datasets = [
        {
          label: 'Orders',
          data: series.orders,
          borderColor: '#2563eb',
          backgroundColor: isBar ? 'rgba(37, 99, 235, 0.82)' : createAreaGradient(ctx, 'rgba(37, 99, 235, 0.24)', 'rgba(37, 99, 235, 0.0)'),
          fill: !isBar,
          tension: 0.38,
          borderWidth: isBar ? 0 : 2.5,
          borderRadius: isBar ? 6 : 0,
          pointRadius: series.labels.length > 15 ? 1.5 : 3.5,
          pointHoverRadius: 5,
          pointBackgroundColor: '#ffffff',
          pointBorderWidth: 2
        }
      ];
    } else {
      datasets = [
        {
          label: 'Gross Sales (₹)',
          data: series.sales,
          borderColor: '#00b8c9',
          backgroundColor: isBar ? 'rgba(0, 184, 201, 0.85)' : createAreaGradient(ctx, 'rgba(0, 184, 201, 0.26)', 'rgba(0, 184, 201, 0.0)'),
          fill: !isBar,
          tension: 0.38,
          borderWidth: isBar ? 0 : 2.5,
          borderRadius: isBar ? 6 : 0,
          pointRadius: series.labels.length > 15 ? 1.5 : 3.5,
          pointHoverRadius: 5,
          pointBackgroundColor: '#ffffff',
          pointBorderWidth: 2
        }
      ];

      if (!cachedIsFixedOnly) {
        datasets.push({
          label: 'Commission (₹)',
          data: series.comm,
          borderColor: '#059669',
          backgroundColor: isBar ? 'rgba(5, 150, 105, 0.82)' : createAreaGradient(ctx, 'rgba(5, 150, 105, 0.16)', 'rgba(5, 150, 105, 0.0)'),
          fill: !isBar,
          tension: 0.38,
          borderWidth: isBar ? 0 : 2.5,
          borderRadius: isBar ? 6 : 0,
          pointRadius: series.labels.length > 15 ? 1.5 : 3.5,
          pointHoverRadius: 5,
          pointBackgroundColor: '#ffffff',
          pointBorderWidth: 2
        });
      }
    }

    const yTickFormatter = currentTrendMetric === 'orders'
      ? (v) => Math.round(v)
      : fmtCompactINR;

    if (trendChartInstance) {
      trendChartInstance.destroy();
      trendChartInstance = null;
    }

    trendChartInstance = new Chart(ctx, {
      type: isBar ? 'bar' : 'line',
      data: { labels: series.labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 650, easing: 'easeOutQuart' },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'top',
            align: 'end',
            labels: { boxWidth: 10, usePointStyle: true, font: { size: 11, weight: '600' }, color: '#475569' }
          },
          tooltip: {
            backgroundColor: 'rgba(15, 23, 42, 0.94)',
            titleFont: { size: 12, weight: '700' },
            bodyFont: { size: 12 },
            padding: 11,
            cornerRadius: 10,
            callbacks: {
              label: function (ctx) {
                const lbl = ctx.dataset.label || '';
                const val = ctx.parsed.y || 0;
                if (lbl === 'Orders') return ` ${lbl}: ${val}`;
                return ` ${lbl.replace(' (₹)', '')}: ${fmtFullINR.format(val)}`;
              }
            }
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: { callback: yTickFormatter, font: { size: 11 }, color: '#64748b' },
            grid: { color: '#f1f5f9', drawBorder: false }
          },
          x: {
            ticks: { maxTicksLimit: 8, font: { size: 11 }, color: '#64748b' },
            grid: { display: false }
          }
        }
      }
    });
  }

  function renderTopCouponsChart() {
    const canvas = document.getElementById("topCouponsChartCanvas");
    if (!canvas || typeof Chart === 'undefined') return;

    const metricKey = cachedIsFixedOnly ? 'sales' : 'commission';
    const sorted = [...cachedBreakdown].sort((a, b) => {
      const diff = (parseFloat(b[metricKey]) || 0) - (parseFloat(a[metricKey]) || 0);
      if (diff !== 0) return diff;
      return (parseFloat(b.sales) || 0) - (parseFloat(a.sales) || 0);
    });

    let labels = [];
    let values = [];
    let colors = [];
    const palette = ['#00b8c9', '#0891b2', '#2563eb', '#059669', '#8b5cf6'];

    if (sorted.length <= 5) {
      labels = sorted.map(i => i.coupon);
      values = sorted.map(i => Math.round((parseFloat(i[metricKey]) || 0) * 100) / 100);
      colors = sorted.map((_, idx) => palette[idx % palette.length]);
    } else {
      const top5 = sorted.slice(0, 5);
      const rest = sorted.slice(5);
      const othersSum = rest.reduce((acc, cur) => acc + (parseFloat(cur[metricKey]) || 0), 0);

      labels = [...top5.map(i => i.coupon), `Others (${rest.length})`];
      values = [...top5.map(i => Math.round((parseFloat(i[metricKey]) || 0) * 100) / 100), Math.round(othersSum * 100) / 100];
      colors = [...palette, '#cbd5e1'];
    }

    const datasetLabel = cachedIsFixedOnly ? 'Gross Sales (₹)' : 'Commission Earned (₹)';
    const isDoughnut = currentSecondaryChartType === 'doughnut';

    if (topCouponsChartInstance) {
      topCouponsChartInstance.destroy();
      topCouponsChartInstance = null;
    }

    topCouponsChartInstance = new Chart(canvas.getContext('2d'), {
      type: isDoughnut ? 'doughnut' : 'bar',
      data: {
        labels,
        datasets: [{
          label: datasetLabel,
          data: values,
          backgroundColor: colors,
          borderRadius: isDoughnut ? 0 : 7,
          borderWidth: isDoughnut ? 2 : 0,
          borderColor: '#ffffff',
          hoverOffset: isDoughnut ? 6 : 0
        }]
      },
      options: isDoughnut ? {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '64%',
        animation: { duration: 650, easing: 'easeOutQuart' },
        plugins: {
          legend: { position: 'right', labels: { boxWidth: 10, usePointStyle: true, font: { size: 11, weight: '600' }, color: '#334155' } },
          tooltip: {
            backgroundColor: 'rgba(15, 23, 42, 0.94)',
            padding: 10,
            cornerRadius: 8,
            callbacks: {
              label: (ctx) => ` ${ctx.label}: ${fmtFullINR.format(ctx.parsed || 0)}`
            }
          }
        }
      } : {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 650, easing: 'easeOutQuart' },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(15, 23, 42, 0.94)',
            padding: 10,
            cornerRadius: 8,
            callbacks: {
              label: (ctx) => ` ${fmtFullINR.format(ctx.parsed.x || 0)}`
            }
          }
        },
        scales: {
          x: {
            beginAtZero: true,
            ticks: { callback: fmtCompactINR, font: { size: 11 }, color: '#64748b' },
            grid: { color: '#f1f5f9' }
          },
          y: {
            ticks: { font: { size: 11, weight: '700' }, color: '#334155' },
            grid: { display: false }
          }
        }
      }
    });
  }

  function renderWeekdayChart() {
    const canvas = document.getElementById("topCouponsChartCanvas");
    if (!canvas || typeof Chart === 'undefined') return;

    const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const daySales = [0, 0, 0, 0, 0, 0, 0];

    cachedTransactions.forEach(t => {
      const rawDate = normalizeDateStr(t.date);
      if (!rawDate) return;
      const [y, m, d] = rawDate.split("-").map(Number);
      const dt = new Date(y, m - 1, d, 12, 0, 0);
      const jsDay = dt.getDay(); // 0=Sun..6=Sat
      const idx = jsDay === 0 ? 6 : jsDay - 1;
      daySales[idx] += parseFloat(t.amount) || 0;
    });

    const maxVal = Math.max(...daySales, 0);
    const barColors = daySales.map(v => (v > 0 && v === maxVal) ? '#00b8c9' : 'rgba(0, 184, 201, 0.35)');

    if (topCouponsChartInstance) {
      topCouponsChartInstance.destroy();
      topCouponsChartInstance = null;
    }

    topCouponsChartInstance = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: dayLabels,
        datasets: [{
          label: 'Gross Sales (₹)',
          data: daySales.map(v => Math.round(v)),
          backgroundColor: barColors,
          borderRadius: 7,
          barPercentage: 0.62
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 650, easing: 'easeOutQuart' },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(15, 23, 42, 0.94)',
            padding: 10,
            cornerRadius: 8,
            callbacks: {
              label: (ctx) => ` Sales: ${fmtFullINR.format(ctx.parsed.y || 0)}`
            }
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: { callback: fmtCompactINR, font: { size: 11 }, color: '#64748b' },
            grid: { color: '#f1f5f9' }
          },
          x: {
            ticks: { font: { size: 11, weight: '600' }, color: '#475569' },
            grid: { display: false }
          }
        }
      }
    });
  }

  function renderVelocityChart() {
    const canvas = document.getElementById("velocityChartCanvas");
    if (!canvas || typeof Chart === 'undefined') return;

    const series = buildTrendSeries('30d');
    const last14Labels = series.labels.slice(-14);
    const last14Orders = series.orders.slice(-14);
    const total14Orders = last14Orders.reduce((a, b) => a + b, 0);

    const badge = document.getElementById("velocityTotalBadge");
    if (badge) badge.textContent = `${total14Orders} order${total14Orders === 1 ? '' : 's'}`;

    if (velocityChartInstance) {
      velocityChartInstance.destroy();
      velocityChartInstance = null;
    }

    velocityChartInstance = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: last14Labels,
        datasets: [{
          label: 'Orders',
          data: last14Orders,
          backgroundColor: last14Orders.map(v => v > 0 ? '#2563eb' : '#e2e8f0'),
          borderRadius: 5,
          barPercentage: 0.68
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 650, easing: 'easeOutQuart' },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(15, 23, 42, 0.94)',
            padding: 9,
            cornerRadius: 8,
            callbacks: {
              label: (ctx) => ` ${ctx.parsed.y || 0} conversions`
            }
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: { precision: 0, font: { size: 10.5 }, color: '#64748b' },
            grid: { color: '#f1f5f9' }
          },
          x: {
            ticks: { maxTicksLimit: 7, font: { size: 10 }, color: '#64748b' },
            grid: { display: false }
          }
        }
      }
    });
  }

  function renderPerformanceInsights(transactions, summary) {
    const totalSales = Number(summary.totalAmount) || transactions.reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const totalNet = typeof summary.totalNetAmount !== 'undefined'
      ? Number(summary.totalNetAmount)
      : totalSales;
    const totalOrders = Number(summary.totalTransactions) || Number(summary.totalConversions) || transactions.reduce((s, t) => s + (parseInt(t.transactionCount, 10) || 1), 0);
    const totalComm = typeof summary.totalCommission !== 'undefined'
      ? Number(summary.totalCommission)
      : transactions.reduce((s, t) => s + (Number(t.commission) || 0), 0);

    const aov = totalOrders > 0 ? totalSales / totalOrders : 0;
    const avgComm = totalOrders > 0 ? totalComm / totalOrders : 0;
    const netRatio = totalSales > 0 ? Math.min(100, Math.round((totalNet / totalSales) * 100)) : 0;

    // Find best performing day
    const dayMap = {};
    transactions.forEach(t => {
      const d = normalizeDateStr(t.date);
      if (!d) return;
      if (!dayMap[d]) dayMap[d] = { sales: 0, orders: 0 };
      dayMap[d].sales += Number(t.amount) || 0;
      dayMap[d].orders += parseInt(t.transactionCount, 10) || 1;
    });
    let bestDate = null;
    let bestSales = 0;
    let bestOrders = 0;
    Object.keys(dayMap).forEach(k => {
      if (dayMap[k].sales >= bestSales) {
        bestSales = dayMap[k].sales;
        bestOrders = dayMap[k].orders;
        bestDate = k;
      }
    });

    const aovEl = document.getElementById("insightAovVal");
    const avgCommEl = document.getElementById("insightAvgCommVal");
    const bestDayEl = document.getElementById("insightBestDayVal");
    const bestDaySubEl = document.getElementById("insightBestDaySub");
    const netRatioEl = document.getElementById("insightNetRatioVal");

    if (aovEl) aovEl.textContent = fmtFullINR.format(aov).replace(/\.00$/, '');
    if (avgCommEl) avgCommEl.textContent = fmtFullINR.format(avgComm).replace(/\.00$/, '');
    if (netRatioEl) netRatioEl.textContent = `${netRatio}%`;

    if (bestDayEl && bestDaySubEl) {
      if (bestDate && bestSales > 0) {
        const dt = new Date(bestDate + 'T12:00:00');
        const label = isNaN(dt.getTime()) ? bestDate : dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
        bestDayEl.textContent = `${label} · ${fmtCompactINR(bestSales)}`;
        bestDaySubEl.textContent = `${bestOrders} conversion${bestOrders === 1 ? '' : 's'} recorded`;
      } else {
        bestDayEl.textContent = '—';
        bestDaySubEl.textContent = 'Waiting for conversion data';
      }
    }

    const aovBar = document.getElementById("insightAovBar");
    const commBar = document.getElementById("insightCommBar");
    const netBar = document.getElementById("insightNetBar");
    if (aovBar) aovBar.style.width = totalOrders > 0 ? `${Math.min(100, Math.max(14, (aov / 2000) * 100))}%` : '0%';
    if (commBar) commBar.style.width = totalOrders > 0 ? `${Math.min(100, Math.max(12, (avgComm / 400) * 100))}%` : '0%';
    if (netBar) netBar.style.width = `${netRatio}%`;
  }

  function renderRecentTransactionsFeed(transactions) {
    const feed = document.getElementById("recentTxFeed");
    if (!feed) return;

    const list = (transactions || []).slice(0, 5);
    if (list.length === 0) {
      feed.innerHTML = `<div class="recent-tx-empty">
        <div class="recent-tx-empty-icon">✦</div>
        <p>No recent conversions yet. Copy your coupon code and share it to see live activity here.</p>
      </div>`;
      return;
    }

    feed.innerHTML = list.map((t, idx) => {
      const code = escapeHtml(t.coupon || t.couponCode || 'COUPON');
      const dateStr = escapeHtml(String(t.date || '').substring(0, 10) || 'Recent');
      const orders = parseInt(t.transactionCount, 10) || 1;
      const amt = fmtFullINR.format(Number(t.amount) || 0).replace(/\.00$/, '');
      const comm = fmtFullINR.format(Number(t.commission) || 0).replace(/\.00$/, '');

      return `<div class="recent-tx-item" style="animation-delay:${idx * 0.05}s">
        <div class="recent-tx-left">
          <span class="recent-tx-code">${code}</span>
          <span class="recent-tx-meta">${dateStr} · ${orders} order${orders === 1 ? '' : 's'}</span>
        </div>
        <div class="recent-tx-right">
          <span class="recent-tx-amt">${amt}</span>
          ${cachedIsFixedOnly ? '' : `<span class="recent-tx-comm">+${comm}</span>`}
        </div>
      </div>`;
    }).join('');
  }

  function renderKpiSparklines(transactions) {
    const series = buildTrendSeries('7d');
    const buildSvg = (vals, strokeColor, fillColor) => {
      const w = 78, h = 28;
      const max = Math.max(...vals, 1);
      const min = Math.min(...vals, 0);
      const range = max - min || 1;
      const pts = vals.map((v, i) => {
        const x = vals.length > 1 ? (i / (vals.length - 1)) * w : w;
        const y = h - 4 - ((v - min) / range) * (h - 8);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      });
      const linePath = `M ${pts.join(' L ')}`;
      const areaPath = `${linePath} L ${w},${h} L 0,${h} Z`;
      return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" class="sparkline-svg">
        <path d="${areaPath}" fill="${fillColor}"></path>
        <path d="${linePath}" fill="none" stroke="${strokeColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
      </svg>`;
    };

    const sEl = document.getElementById("sparklineSales");
    const cEl = document.getElementById("sparklineCommission");
    const oEl = document.getElementById("sparklineOrders");

    if (sEl) sEl.innerHTML = buildSvg(series.sales, '#00b8c9', 'rgba(0, 184, 201, 0.14)');
    if (cEl) cEl.innerHTML = buildSvg(series.comm, '#059669', 'rgba(5, 150, 105, 0.14)');
    if (oEl) oEl.innerHTML = buildSvg(series.orders, '#2563eb', 'rgba(37, 99, 235, 0.14)');
  }

  function setTrendRange(range, btn) {
    currentTrendRange = range || '7d';
    if (btn && btn.parentElement) {
      btn.parentElement.querySelectorAll('.trend-pill-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    }
    renderTrendChart();
  }

  function setTrendMetric(metric, btn) {
    currentTrendMetric = metric === 'orders' ? 'orders' : 'revenue';
    if (btn && btn.parentElement) {
      btn.parentElement.querySelectorAll('.trend-pill-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    }
    renderTrendChart();
  }

  function setTrendChartType(type, btn) {
    currentTrendChartType = type === 'bar' ? 'bar' : 'line';
    if (btn && btn.parentElement) {
      btn.parentElement.querySelectorAll('.trend-pill-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    }
    renderTrendChart();
  }

  function setSecondaryChartType(type, btn) {
    currentSecondaryChartType = type === 'doughnut' ? 'doughnut' : 'bar';
    if (btn && btn.parentElement) {
      btn.parentElement.querySelectorAll('.trend-pill-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    }
    if (cachedBreakdown.length >= 2) {
      renderTopCouponsChart();
    }
  }

  function buildSampleAnalyticsData() {
    const now = new Date();
    const sampleAmounts = [1499, 2999, 999, 3499, 1999, 4499, 2499, 1499, 3999, 5499, 2999, 1999, 4999, 3499];
    const sampleOrders = [2, 3, 1, 4, 2, 5, 3, 2, 4, 6, 3, 2, 5, 4];
    const coupons = ["CREATOR10", "TESTBOOK20"];
    const tx = [];
    let totalAmount = 0;
    let totalCommission = 0;
    let totalConversions = 0;

    for (let i = 13; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const amt = sampleAmounts[13 - i];
      const comm = Math.round(amt * 0.15);
      const orders = sampleOrders[13 - i];
      const cpn = coupons[(13 - i) % coupons.length];
      tx.push({
        date: dateStr,
        coupon: cpn,
        amount: amt,
        commission: comm,
        transactionCount: orders
      });
      totalAmount += amt;
      totalCommission += comm;
      totalConversions += orders;
    }

    return {
      transactions: tx.slice().reverse(),
      summary: {
        totalAmount,
        totalNetAmount: Math.round(totalAmount / 1.18),
        totalCommission,
        totalTransactions: totalConversions,
        totalConversions,
        dealType: "Commission",
        couponBreakdown: [
          { coupon: "CREATOR10", sales: Math.round(totalAmount * 0.62), commission: Math.round(totalCommission * 0.62), orders: Math.round(totalConversions * 0.6) },
          { coupon: "TESTBOOK20", sales: Math.round(totalAmount * 0.38), commission: Math.round(totalCommission * 0.38), orders: Math.round(totalConversions * 0.4) }
        ]
      }
    };
  }

  function updateAnalytics(transactions, summary) {
    realTransactions = transactions || [];
    realSummary = summary || {};
    if (realTransactions.length > 0) {
      isSamplePreview = false;
    }
    if (isSamplePreview && realTransactions.length === 0) {
      const sample = buildSampleAnalyticsData();
      renderAnalyticsInternal(sample.transactions, sample.summary);
      return;
    }
    renderAnalyticsInternal(realTransactions, realSummary);
  }

  function toggleSamplePreview() {
    if (realTransactions.length > 0) return;
    isSamplePreview = !isSamplePreview;
    if (isSamplePreview) {
      const sample = buildSampleAnalyticsData();
      renderAnalyticsInternal(sample.transactions, sample.summary);
    } else {
      renderAnalyticsInternal(realTransactions, realSummary);
    }
  }

  function resetAnalytics() {
    cachedTransactions = [];
    cachedBreakdown = [];
    cachedSummary = {};
    cachedIsFixedOnly = false;
    realTransactions = [];
    realSummary = {};
    isSamplePreview = false;
    currentTrendRange = '7d';
    currentTrendMetric = 'revenue';
    currentTrendChartType = 'line';
    currentSecondaryChartType = 'bar';
    if (trendChartInstance) {
      try { trendChartInstance.destroy(); } catch (e) {}
      trendChartInstance = null;
    }
    if (topCouponsChartInstance) {
      try { topCouponsChartInstance.destroy(); } catch (e) {}
      topCouponsChartInstance = null;
    }
    if (velocityChartInstance) {
      try { velocityChartInstance.destroy(); } catch (e) {}
      velocityChartInstance = null;
    }
  }

  window.AppAnalytics = {
    updateAnalytics,
    setTrendRange,
    setTrendMetric,
    setTrendChartType,
    setSecondaryChartType,
    toggleSamplePreview,
    copyShareTemplate,
    resetAnalytics
  };
  window.setTrendRange = setTrendRange;
  window.setTrendMetric = setTrendMetric;
  window.setTrendChartType = setTrendChartType;
  window.setSecondaryChartType = setSecondaryChartType;
  window.toggleSamplePreview = toggleSamplePreview;
  window.copyShareTemplate = copyShareTemplate;
})(window);
