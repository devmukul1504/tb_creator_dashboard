/**
 * Shared Portal Sidebar Module
 * Single source of truth for both Content Submission and Partner Dashboard pages.
 */
(function (window, document) {
  'use strict';

  function getSessionState() {
    try {
      const token = localStorage.getItem('influencer_token') || sessionStorage.getItem('influencer_token');
      const rawUser = localStorage.getItem('influencer_user') || sessionStorage.getItem('influencer_user');
      if (token && rawUser) {
        const user = JSON.parse(rawUser);
        if (user && user.email) {
          return { isLoggedIn: true, user };
        }
      }
    } catch (e) { }
    return { isLoggedIn: false, user: null };
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getMountConfig() {
    const mount = document.getElementById('portalSidebarMount');
    const mode = (mount && mount.getAttribute('data-sidebar-mode')) || window.PORTAL_SIDEBAR_MODE || 'dashboard';
    const isSubmission = mode === 'submission';
    const isOnboarding = mode === 'onboarding';
    const useRootPaths = isSubmission || isOnboarding;
    return {
      mount,
      mode,
      isSubmission,
      isOnboarding,
      dashPrefix: useRootPaths ? 'dashboard/' : '',
      subHref: useRootPaths ? './' : '../',
      onboardHref: useRootPaths ? 'onboard.html' : '../onboard.html',
      logoSrc: useRootPaths ? 'dashboard/assets/images/testbook_mark.png' : 'assets/images/testbook_mark.png'
    };
  }

  function toggleSidebarDrawer() {
    const sidebar = document.getElementById('portalSidebar');
    const backdrop = document.getElementById('sidebarBackdrop');
    const btn = document.getElementById('mobileHamburgerBtn') || document.getElementById('mobileMenuBtn');
    if (!sidebar) return;
    const isOpen = sidebar.classList.toggle('is-open');
    sidebar.classList.toggle('open', isOpen);
    if (backdrop) {
      backdrop.classList.toggle('is-open', isOpen);
      backdrop.classList.toggle('open', isOpen);
    }
    if (btn) btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    document.body.style.overflow = isOpen ? 'hidden' : '';
  }

  function closeSidebarDrawer() {
    const sidebar = document.getElementById('portalSidebar');
    const backdrop = document.getElementById('sidebarBackdrop');
    const btn = document.getElementById('mobileHamburgerBtn') || document.getElementById('mobileMenuBtn');
    if (sidebar) sidebar.classList.remove('is-open', 'open');
    if (backdrop) backdrop.classList.remove('is-open', 'open');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
  }

  function handleSidebarSignOut() {
    if (window.handleLogout) {
      window.handleLogout();
      return;
    }
    try {
      localStorage.removeItem('influencer_token');
      localStorage.removeItem('influencer_user');
      localStorage.removeItem('influencer_portal_state');
    } catch (e) { }
    try { sessionStorage.clear(); } catch (e) { }
    const { isSubmission } = getMountConfig();
    if (isSubmission) {
      window.location.reload();
      return;
    }
    renderPortalSidebar();
    closeSidebarDrawer();
  }

  function renderPortalSidebar(activeSection) {
    const { mount, isSubmission, isOnboarding, dashPrefix, subHref, onboardHref, logoSrc } = getMountConfig();
    if (!mount) return;

    const { isLoggedIn, user } = getSessionState();
    const isFixed = !!(user && user.creatorType === 'fixed');
    const isOnboardingIncomplete = !!(isLoggedIn && user && user.onboardingStatus && user.onboardingStatus !== 'COMPLETED');
    const currentSection = activeSection || (isOnboarding ? 'onboarding' : (isSubmission ? 'submission' : (isFixed ? 'profile' : 'overview')));

    const topbarLink = document.getElementById('topbarDashboardLink');
    if (topbarLink) {
      topbarLink.style.display = '';
      if (isOnboardingIncomplete) {
        topbarLink.href = 'onboard.html';
        const span = topbarLink.querySelector('span');
        if (span) span.textContent = 'Onboarding & KYC';
      } else if (isFixed) {
        topbarLink.href = `${dashPrefix}#profile`;
        const span = topbarLink.querySelector('span');
        if (span) span.textContent = 'My Profile';
      } else {
        topbarLink.href = dashPrefix || './';
        const span = topbarLink.querySelector('span');
        if (span) span.textContent = isLoggedIn ? 'Dashboard' : 'Login';
      }
    }

    const icons = {
      submission: '<svg class="sidebar-link-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>',
      overview: '<svg class="sidebar-link-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="14" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect></svg>',
      transactions: '<svg class="sidebar-link-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg>',
      profile: '<svg class="sidebar-link-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>',
      login: '<svg class="sidebar-link-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"></path><polyline points="10 17 15 12 10 7"></polyline><line x1="15" y1="12" x2="3" y2="12"></line></svg>'
    };

    let navHtml = '';
    if (isOnboarding || isOnboardingIncomplete) {
      navHtml = `
        <a href="${subHref}" class="sidebar-nav-item ${currentSection === 'submission' ? 'active' : ''}" ${currentSection === 'submission' ? 'aria-current="page"' : ''} onclick="closeSidebarDrawer()">
          ${icons.submission}
          <span>Content Submission</span>
        </a>
        <a href="${onboardHref}" class="sidebar-nav-item ${currentSection === 'onboarding' ? 'active' : ''}" ${currentSection === 'onboarding' ? 'aria-current="page"' : ''} onclick="closeSidebarDrawer()">
          ${icons.profile}
          <span>Onboarding &amp; KYC</span>
        </a>
      `;
    } else if (isSubmission && !isLoggedIn) {
      navHtml = `
        <a href="${subHref}" class="sidebar-nav-item active" aria-current="page" onclick="closeSidebarDrawer()">
          ${icons.submission}
          <span>Content Submission</span>
        </a>
        <a href="${dashPrefix}" class="sidebar-nav-item" onclick="closeSidebarDrawer()">
          ${icons.login}
          <span>Login</span>
        </a>
      `;
    } else {
      const ovAttrs = isSubmission
        ? `href="${dashPrefix}" onclick="closeSidebarDrawer()"`
        : `type="button" id="navOverview" onclick="navigatePortalSection('overview', this)"`;
      const ovTag = isSubmission ? 'a' : 'button';

      const txAttrs = isSubmission
        ? `href="${dashPrefix}#transactions" onclick="closeSidebarDrawer()"`
        : `type="button" id="navTransactions" onclick="navigatePortalSection('transactions', this)"`;
      const txTag = isSubmission ? 'a' : 'button';

      const commNavHtml = isFixed ? '' : `
        <${ovTag} ${ovAttrs} class="sidebar-nav-item ${currentSection === 'overview' ? 'active' : ''}">
          ${icons.overview}
          <span>Overview &amp; Analytics</span>
        </${ovTag}>
        <${txTag} ${txAttrs} class="sidebar-nav-item ${currentSection === 'transactions' ? 'active' : ''}">
          ${icons.transactions}
          <span>Transactions</span>
        </${txTag}>
      `;

      navHtml = `
        <a href="${subHref}" class="sidebar-nav-item ${currentSection === 'submission' ? 'active' : ''}" ${currentSection === 'submission' ? 'aria-current="page"' : ''} onclick="closeSidebarDrawer()">
          ${icons.submission}
          <span>Content Submission</span>
        </a>
        ${commNavHtml}
      `;
    }

    const email = user ? (user.email || '') : '';
    const name = user && user.name ? user.name : (email ? email.split('@')[0] : 'Creator Partner');
    const initial = (name || email || 'T').charAt(0).toUpperCase();

    const showFooter = !isSubmission || isLoggedIn;
    const footerHtml = `
      <div class="sidebar-footer ${showFooter ? '' : 'hidden'}">
        <div class="sidebar-user-card">
          <div class="user-avatar" id="userAvatarChar" style="width:36px;height:36px;font-size:15px;">${escapeHtml(initial)}</div>
          <div class="user-info">
            <span id="userNameDisplay" class="user-name" style="font-size:13.5px;">${escapeHtml(name)}</span>
            <span id="userEmailDisplay" class="user-email" style="font-size:11.5px;">${escapeHtml(email || '')}</span>
          </div>
        </div>
        <button type="button" class="sidebar-signout-btn" onclick="handleSidebarSignOut()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px;">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
            <polyline points="16 17 21 12 16 7"></polyline>
            <line x1="21" y1="12" x2="9" y2="12"></line>
          </svg>
          <span>Sign Out</span>
        </button>
      </div>
    `;

    mount.innerHTML = `
      <div class="sidebar-backdrop" id="sidebarBackdrop" onclick="closeSidebarDrawer()"></div>
      <aside class="portal-sidebar" id="portalSidebar" aria-label="Portal Navigation">
        <div>
          <div class="sidebar-brand">
            <div class="sidebar-brand-left">
              <img src="${logoSrc}" alt="Testbook Logo" class="brand-mark-img nav-mark-img" onerror="this.style.display='none'">
              <div>
                <span class="brand-name-text" style="font-size:19px;">testbook</span>
                <div class="sidebar-brand-subtitle">Creator Partner</div>
              </div>
            </div>
            <button type="button" class="sidebar-close-btn" onclick="closeSidebarDrawer()" aria-label="Close navigation">&times;</button>
          </div>
          <div class="sidebar-nav-label">Workspace</div>
          <nav class="sidebar-nav">${navHtml}</nav>
        </div>
        ${footerHtml}
      </aside>
    `;
  }

  window.renderPortalSidebar = renderPortalSidebar;
  window.toggleSidebarDrawer = toggleSidebarDrawer;
  window.closeSidebarDrawer = closeSidebarDrawer;
  window.toggleSubmissionSidebar = toggleSidebarDrawer;
  window.closeSubmissionSidebar = closeSidebarDrawer;
  window.handleSidebarSignOut = handleSidebarSignOut;

  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeSidebarDrawer();
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      renderPortalSidebar();
    });
  } else {
    renderPortalSidebar();
  }
})(window, document);

