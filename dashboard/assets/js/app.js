/**
 * Application Entry Point - Orchestrates modular lifecycle & session startup
 */
document.addEventListener("DOMContentLoaded", function () {
  'use strict';

  // 1. Check API configuration
  if (window.AppApi) {
    window.AppApi.checkConfigUrl();
  }

  // 2. Auto-login if valid session token exists (persisted in localStorage across tabs/restarts)
  const sessionUser = localStorage.getItem("influencer_user") || sessionStorage.getItem("influencer_user");
  const sessionToken = localStorage.getItem("influencer_token") || sessionStorage.getItem("influencer_token");

  if (sessionUser && sessionToken && window.AppAuth) {
    try {
      const user = JSON.parse(sessionUser);
      // Migrate legacy sessionStorage session to localStorage if needed
      try {
        localStorage.setItem("influencer_user", sessionUser);
        localStorage.setItem("influencer_token", sessionToken);
      } catch (storageErr) {}
      window.AppAuth.setCurrentUser(user, sessionToken);
      if (user.onboardingStatus && user.onboardingStatus !== "COMPLETED") {
        const path = window.location.pathname || "";
        window.location.replace(/\/dashboard(\/|$)/.test(path) ? "../onboard.html" : "onboard.html");
      } else if (window.AppDashboard) {
        window.AppDashboard.showDashboard();
      }
    } catch (e) {
      console.warn("Invalid session state in storage", e);
      localStorage.removeItem("influencer_user");
      localStorage.removeItem("influencer_token");
      sessionStorage.removeItem("influencer_user");
      sessionStorage.removeItem("influencer_token");
    }
  }

  // 3. Enter key trigger for OTP input
  const loginOtpInput = document.getElementById("loginOtp");
  if (loginOtpInput) {
    loginOtpInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        if (window.AppAuth) window.AppAuth.handleLoginSubmit();
      }
    });
  }
});
