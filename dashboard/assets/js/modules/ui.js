/**
 * UI Module - User interface helpers, modals, mobile menu & toggles
 */
(function (window) {
  'use strict';

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function setButtonLoading(btn, isLoading) {
    if (!btn) return;
    const text = btn.querySelector(".btn-text");
    const spinner = btn.querySelector(".spinner");

    btn.disabled = isLoading;
    btn.classList.toggle("is-loading", !!isLoading);
    if (isLoading) {
      if (text) text.style.opacity = "0.55";
      if (spinner) spinner.classList.remove("hidden");
    } else {
      if (text) text.style.opacity = "1";
      if (spinner) spinner.classList.add("hidden");
    }
  }

  function togglePasswordVisibility(id) {
    const input = document.getElementById(id);
    if (!input) return;
    input.type = input.type === "password" ? "text" : "password";
  }

  function toggleMobileUserMenu(event) {
    if (event) event.stopPropagation();
    const dropdown = document.getElementById("headerUserDropdown");
    const toggleBtn = document.getElementById("mobileMenuToggle");
    if (!dropdown || !toggleBtn) return;

    const isOpen = dropdown.classList.toggle("is-open");
    toggleBtn.classList.toggle("active", isOpen);
    toggleBtn.setAttribute("aria-expanded", isOpen ? "true" : "false");
  }

  function closeMobileMenu() {
    const dropdown = document.getElementById("headerUserDropdown");
    const toggleBtn = document.getElementById("mobileMenuToggle");
    if (dropdown) dropdown.classList.remove("is-open");
    if (toggleBtn) {
      toggleBtn.classList.remove("active");
      toggleBtn.setAttribute("aria-expanded", "false");
    }
  }

  // Global listeners for outside-click and Escape key dismissal
  document.addEventListener("click", function (event) {
    const header = document.querySelector(".dashboard-header");
    if (header && !header.contains(event.target)) {
      closeMobileMenu();
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      closeMobileMenu();
      if (window.closeChangePasswordModal) {
        window.closeChangePasswordModal();
      }
    }
  });

  // Toast Notification System & Clipboard Helpers
  let toastTimer = null;
  function showToast(message, type = "success") {
    const toast = document.getElementById("toastNotification");
    const msgEl = document.getElementById("toastMessage");
    const iconEl = document.getElementById("toastIcon");
    if (!toast || !msgEl) return;

    msgEl.textContent = message;
    if (iconEl) {
      iconEl.textContent = type === "error" ? "✕" : "✓";
      iconEl.className = `toast-icon ${type === "error" ? "toast-icon-error" : ""}`;
    }

    toast.classList.remove("hidden");
    void toast.offsetWidth;
    toast.classList.add("is-visible");

    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove("is-visible");
      setTimeout(() => toast.classList.add("hidden"), 300);
    }, 3200);
  }

  function copyToClipboard(text, customMsg) {
    if (!text || text === "N/A") return;
    const msg = customMsg || `Copied "${text}" to clipboard! 🎉`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        showToast(msg, "success");
      }).catch(() => {
        fallbackCopy(text, msg);
      });
    } else {
      fallbackCopy(text, msg);
    }
  }

  function fallbackCopy(text, msg) {
    const temp = document.createElement("textarea");
    temp.value = text;
    temp.style.position = "fixed";
    temp.style.opacity = "0";
    document.body.appendChild(temp);
    temp.select();
    document.execCommand("copy");
    document.body.removeChild(temp);
    showToast(msg, "success");
  }

  function copyCouponCode(code) {
    const cpn = String(code || "").trim();
    if (cpn && cpn !== "N/A") {
      copyToClipboard(cpn, `Coupon "${cpn}" copied to clipboard! Share it with your audience 🚀`);
    } else {
      showToast("No active coupon available to copy.", "error");
    }
  }

  function copyActiveCoupon() {
    const kpiCouponEl = document.getElementById("kpiCoupons");
    const cpn = kpiCouponEl ? kpiCouponEl.textContent.split(",")[0].trim() : "";
    copyCouponCode(cpn);
  }

  function toggleMobileFilters() {
    const body = document.getElementById("mobileFiltersBody");
    const btn = document.getElementById("mobileFilterToggleBtn");
    if (!body || !btn) return;
    const isOpen = body.classList.toggle("is-open");
    btn.classList.toggle("active", isOpen);
    btn.setAttribute("aria-expanded", String(isOpen));
  }

  function toggleSidebarDrawer() {
    const sidebar = document.getElementById("portalSidebar");
    const backdrop = document.getElementById("sidebarBackdrop");
    if (!sidebar) return;
    const isOpen = sidebar.classList.toggle("is-open");
    if (backdrop) backdrop.classList.toggle("is-open", isOpen);
    document.body.style.overflow = isOpen ? "hidden" : "";
  }

  function closeSidebarDrawer() {
    const sidebar = document.getElementById("portalSidebar");
    const backdrop = document.getElementById("sidebarBackdrop");
    if (sidebar) sidebar.classList.remove("is-open");
    if (backdrop) backdrop.classList.remove("is-open");
    document.body.style.overflow = "";
  }

  function navigatePortalSection(section, btn) {
    const curUser = window.AppAuth && window.AppAuth.getCurrentUser ? window.AppAuth.getCurrentUser() : null;
    if (curUser && curUser.creatorType === "fixed") {
      section = "profile";
      btn = document.getElementById("btnMyDetails") || btn;
    }
    document.querySelectorAll(".sidebar-nav-item").forEach(el => el.classList.remove("active"));
    if (btn) btn.classList.add("active");

    const titleEl = document.getElementById("portalPageTitle");
    const mainContent = document.getElementById("dashboardMainContent");
    const profileSection = document.getElementById("myProfileSection");
    const overviewHeader = document.getElementById("overviewHeaderRow");
    const metricsGrid = document.getElementById("metricsGridSection");
    const analyticsSection = document.getElementById("analyticsSection");
    const txSection = document.getElementById("transactionsActivitySection");

    if (section === "profile") {
      if (mainContent) mainContent.classList.add("hidden");
      if (profileSection) profileSection.classList.remove("hidden");
      if (titleEl) titleEl.textContent = "My Profile";
      if (window.openMyDetailsModal) window.openMyDetailsModal();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else if (section === "transactions") {
      if (profileSection) profileSection.classList.add("hidden");
      if (mainContent) mainContent.classList.remove("hidden");
      if (overviewHeader) overviewHeader.style.display = "none";
      if (metricsGrid) metricsGrid.classList.add("hidden");
      if (analyticsSection) analyticsSection.style.display = "none";
      if (txSection) txSection.classList.remove("hidden");
      if (titleEl) titleEl.textContent = "Transaction Activity";
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      if (profileSection) profileSection.classList.add("hidden");
      if (mainContent) mainContent.classList.remove("hidden");
      if (overviewHeader) overviewHeader.style.display = "flex";
      if (metricsGrid) metricsGrid.classList.remove("hidden");
      if (analyticsSection) analyticsSection.style.display = "";
      if (txSection) txSection.classList.add("hidden");
      if (titleEl) titleEl.textContent = "Creator Overview";
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    closeSidebarDrawer();
  }

  window.AppUI = {
    escapeHtml,
    setButtonLoading,
    togglePasswordVisibility,
    toggleMobileUserMenu,
    closeMobileMenu,
    showToast,
    copyToClipboard,
    copyActiveCoupon,
    copyCouponCode,
    toggleMobileFilters,
    toggleSidebarDrawer,
    closeSidebarDrawer,
    navigatePortalSection
  };

  // Global exports for inline HTML onclick handlers
  window.toggleMobileFilters = toggleMobileFilters;
  window.toggleSidebarDrawer = toggleSidebarDrawer;
  window.closeSidebarDrawer = closeSidebarDrawer;
  window.navigatePortalSection = navigatePortalSection;
  window.escapeHtml = escapeHtml;
  window.setButtonLoading = setButtonLoading;
  window.togglePasswordVisibility = togglePasswordVisibility;
  window.toggleMobileUserMenu = toggleMobileUserMenu;
  window.closeMobileMenu = closeMobileMenu;
  window.showToast = showToast;
  window.copyToClipboard = copyToClipboard;
  window.copyActiveCoupon = copyActiveCoupon;
  window.copyCouponCode = copyCouponCode;
})(window);
