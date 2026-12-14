/**
 * Temporary Creator Dashboard Backend (No Onboarding)
 * ====================================================
 * Standalone Google Apps Script backend for the temporary Creator Dashboard.
 * Uses:
 *   1. "Creators" tab   -> Master creator profile, deal type, coupons, commission %, bank & KYC details
 *   2. "Revenue" tab    -> Transaction & revenue rows matched by Coupon Code
 *
 * Onboarding is intentionally skipped: every active creator logs in via Email OTP
 * and receives onboardingStatus = "COMPLETED" directly.
 *
 * Setup:
 *   1. Bind this script to your Google Sheet (or set SPREADSHEET_ID below).
 *   2. Run `setupCreatorsTab()` once from the Apps Script editor to auto-create
 *      the "Creators" tab with all required headers (safe if it already exists).
 *   3. Deploy as Web App (Execute as: Me, Who has access: Anyone) and paste the
 *      Web App URL into `temp-dashboard/config.js`.
 */

var CONFIG = {
  SPREADSHEET_ID: "", // Leave "" if bound to the spreadsheet; otherwise paste Sheet ID
  CREATORS_SHEET_NAME: "Creators",
  COUPON_SHEET_NAME: "CouponData",
  REVENUE_SHEET_NAME: "Revenue",
  ACTIVITY_LOG_SHEET_NAME: "ActivityLogs",
  ERROR_LOG_SHEET_NAME: "ErrorLogs",
  SESSIONS_SHEET_NAME: "Sessions",
  CONFIG_SHEET_NAME: "Config",
  OTP_TTL_SECONDS: 600,          // 10 minutes
  OTP_COOLDOWN_SECONDS: 60,      // 60 seconds server-side resend cooldown
  OTP_MAX_ATTEMPTS: 5,           // Lock/invalidate OTP after 5 failed guesses
  SESSION_TTL_SECONDS: 604800,   // 7 days (sliding expiry in hidden Sessions tab)
  SESSION_CACHE_TTL_SECONDS: 21600, // 6 hours (fast CacheService read layer)
  CONFIG_CACHE_TTL_SECONDS: 180, // 3 minutes server cache for Config tab
  PROFILE_CACHE_TTL_SECONDS: 300,// 5 minutes server cache for Creators profile
  DATA_CACHE_TTL_SECONDS: 300,   // 5 minutes server cache for dashboard Revenue data
  EMAIL_SENDER_NAME: "Testbook Creator Portal"
};

var CREATORS_HEADERS = [
  "Email",
  "Creator Name",
  "Coupon Codes",
  "Commission %",
  "Deal Type",
  "Status",
  "Using Telegram?",
  "Telegram Username",
  "Telegram Mobile"
];

/**
 * Run this once from the Apps Script editor to create the "Creators" tab
 * with all standard columns if it does not already exist.
 */
function setupCreatorsTab() {
  var ss = getSpreadsheet_();
  var creatorsSheetName = getCreatorsSheetName_();
  var existing = ss.getSheetByName(creatorsSheetName);
  if (existing) {
    Logger.log('Sheet "' + creatorsSheetName + '" already exists.');
    return { status: "success", message: 'Sheet "' + creatorsSheetName + '" already exists.' };
  }

  var sheet = ss.insertSheet(creatorsSheetName);
  var headerRange = sheet.getRange(1, 1, 1, CREATORS_HEADERS.length);
  headerRange.setValues([CREATORS_HEADERS]);
  headerRange.setFontWeight("bold");
  headerRange.setBackground("#1e293b");
  headerRange.setFontColor("#ffffff");
  sheet.setFrozenRows(1);

  for (var i = 1; i <= CREATORS_HEADERS.length; i++) {
    sheet.autoResizeColumn(i);
  }

  Logger.log('Created "' + creatorsSheetName + '" tab with ' + CREATORS_HEADERS.length + ' columns.');
  return { status: "success", message: 'Created "' + creatorsSheetName + '" tab.' };
}

function doGet(e) {
  // Health-check only: sensitive actions & tokens must use POST body
  return jsonResponse_({
    status: "success",
    message: "Temporary Creator Dashboard API is running.",
    onboardingSkipped: true
  });
}

function doPost(e) {
  var body = {};
  try {
    if (e && e.postData && e.postData.contents) {
      body = JSON.parse(e.postData.contents);
    }
  } catch (err) {
    logError_("doPost.JSONParse", "", err);
    return jsonResponse_({ status: "error", message: "Invalid request payload." });
  }
  return handleRequest_(e, body);
}

function handleRequest_(e, body) {
  try {
    var action = String(body.action || "").trim();

    if (!action) {
      return jsonResponse_({
        status: "success",
        message: "Temporary Creator Dashboard API is running.",
        onboardingSkipped: true
      });
    }

    var reqToken = body.sessionToken || body.token || "";

    switch (action) {
      case "requestOtp":
        return jsonResponse_(handleRequestOtp_(body.email));
      case "verifyOtp":
        return jsonResponse_(handleVerifyOtp_(body.email, body.otp));
      case "devLogin":
        return jsonResponse_(handleDevLogin_(body.email));
      case "listCreatorsForDev":
        return jsonResponse_(handleListCreatorsForDev_());
      case "getPortalState":
        return jsonResponse_(handleGetPortalState_(body.email, reqToken));
      case "getData":
        return jsonResponse_(handleGetData_(body.email, reqToken, !!body.forceRefresh));
      case "submitProfileChangeRequest":
        return jsonResponse_({
          status: "error",
          message: "Profile updates are managed by your admin in the Creators sheet."
        });
      case "saveTelegramDetails":
        return jsonResponse_(handleSaveTelegramDetails_(body.email, reqToken, body.usesTelegram, body.telegramUsername, body.telegramMobile));
      case "logout":
        return jsonResponse_(handleLogout_(reqToken));
      case "logActivity":
        return jsonResponse_(handleLogActivity_(body.email, reqToken, body.eventName || body.event, body.details));
      case "debugLookup":
        if (!isDevMode_()) return jsonResponse_({ status: "error", message: "Forbidden" });
        return jsonResponse_(debugEmailLookup(body.email));
      default:
        return jsonResponse_({ status: "error", message: "Unknown action: " + action });
    }
  } catch (err) {
    Logger.log("handleRequest_ error: " + (err && err.stack ? err.stack : err));
    logError_("handleRequest:" + (body && body.action ? body.action : "unknown"), (body && body.email) || "", err);
    Logger.log("handleRequest_ error: " + (err && err.stack ? err.stack : err));
    logError_("handleRequest:" + (body && body.action ? body.action : "unknown"), (body && body.email) || "", err);
    return jsonResponse_({
      status: "error",
      message: "Something went wrong. Please try again later."
    });
  }
}

/* ==========================================================================
   AUTH: EMAIL OTP & SESSION
   ========================================================================== */

function resolveLoginTarget_(rawInput) {
  var single = normalizeEmail_(rawInput);
  if (single && isAdminEmail_(single)) {
    var redirectEmail = normalizeEmail_(getProp_("ADMIN_REDIRECT_EMAIL"));
    if (redirectEmail && redirectEmail !== single) {
      return { actorEmail: single, targetEmail: redirectEmail, isImpersonation: true };
    }
  }
  return { actorEmail: single, targetEmail: single, isImpersonation: false };
}

function handleRequestOtp_(rawEmail) {
  var parsed = resolveLoginTarget_(rawEmail);
  var actorEmail = parsed.actorEmail;
  var email = parsed.targetEmail;
  if (!actorEmail || !email) {
    return { status: "error", message: "Please enter a valid email address." };
  }

  var isDev = isDevMode_();
  var isMaint = isMaintenanceMode_();
  var skipOtpEmail = isDev || isMaint;

  if (isMaint && !isMaintenanceAllowedEmail_(actorEmail)) {
    logActivity_(actorEmail, "", "OTP_REQUEST", "BLOCKED", "Maintenance mode");
    return getMaintenanceResponse_();
  }

  var profile = findAuthSummary_(email, actorEmail);
  if (!profile || !profile.isActive) {
    logActivity_(email, profile ? profile.fullName : "", "OTP_REQUEST", "FAILED", !profile ? "Unregistered email" : "Inactive account");
    return {
      status: "error",
      message: parsed.isImpersonation
        ? "Redirected creator account (" + email + ") is inactive or not found."
        : "You are not allowed."
    };
  }

  var cache = CacheService.getScriptCache();
  var otpKey = parsed.isImpersonation ? (actorEmail + "|" + email) : email;

  if (!skipOtpEmail && cache.get("otp_cd:" + otpKey)) {
    logActivity_(email, profile.fullName, "OTP_COOLDOWN", "BLOCKED", "Resend cooldown active");
    return {
      status: "error",
      message: "Please wait " + CONFIG.OTP_COOLDOWN_SECONDS + " seconds before requesting another OTP."
    };
  }

  var devOtp = skipOtpEmail ? getProp_("DEV_DEFAULT_OTP") : "";
  var otp = devOtp || generateSecureOtp_(otpKey);
  cache.put("otp:" + otpKey, otp, CONFIG.OTP_TTL_SECONDS);
  cache.remove("otp_tries:" + otpKey);
  if (!skipOtpEmail) {
    cache.put("otp_cd:" + otpKey, "1", CONFIG.OTP_COOLDOWN_SECONDS);
  }

  if (skipOtpEmail) {
    var modeLabel = isMaint ? "Maintenance Mode" : "Dev Mode";
    logActivity_(email, profile.fullName, "OTP_REQUEST", "SUCCESS", modeLabel + " (email skipped" + (parsed.isImpersonation ? ", admin: " + actorEmail : "") + ")");
    if (!devOtp) {
      Logger.log("[" + modeLabel + "] OTP for " + otpKey + ": " + otp);
    }
    return {
      status: "success",
      message: modeLabel + " active. Please enter the 6-digit OTP to continue."
    };
  }

  var senderEmail = getProp_("OTP_SENDER_EMAIL");
  var subject = "Your Creator Dashboard Login OTP: " + otp;
  var greetingName = parsed.isImpersonation
    ? ("Admin (viewing " + (profile.fullName || email) + ")")
    : (profile.fullName || email);
  var htmlBody =
    '<div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">' +
      '<h2 style="margin:0 0 12px;color:#0f172a;">Creator Dashboard Login</h2>' +
      '<p style="color:#475569;font-size:14px;line-height:1.5;">Hi ' + escapeHtml_(greetingName) + ',</p>' +
      '<p style="color:#475569;font-size:14px;line-height:1.5;">Use the one-time password below to sign in to your Creator Dashboard:</p>' +
      '<div style="margin:20px 0;padding:16px;background:#f8fafc;border:1px dashed #cbd5e1;border-radius:10px;text-align:center;font-size:28px;font-weight:800;letter-spacing:6px;color:#0f172a;">' + otp + '</div>' +
      '<p style="color:#64748b;font-size:12px;">This OTP expires in 10 minutes. If you did not request this, you can safely ignore this email.</p>' +
      '<p style="color:#94a3b8;font-size:11px;margin-top:8px;">This is an automated no-reply email. Please do not reply to this message.</p>' +
    '</div>';

  var otpRecipient = parsed.isImpersonation ? actorEmail : email;
  var mailOpts = {
    to: otpRecipient,
    subject: subject,
    htmlBody: htmlBody,
    name: CONFIG.EMAIL_SENDER_NAME,
    noReply: true
  };

  try {
    if (senderEmail) {
      try {
        GmailApp.sendEmail(otpRecipient, subject, "Your Creator Dashboard Login OTP: " + otp, {
          htmlBody: htmlBody,
          name: CONFIG.EMAIL_SENDER_NAME,
          from: senderEmail,
          noReply: true
        });
      } catch (gmailErr) {
        Logger.log("GmailApp.sendEmail with from failed, falling back to MailApp: " + gmailErr);
        MailApp.sendEmail(mailOpts);
      }
    } else {
      MailApp.sendEmail(mailOpts);
    }
    logActivity_(otpRecipient, profile.fullName, "OTP_REQUEST", "SUCCESS", parsed.isImpersonation ? "Admin redirect OTP sent for " + email : "OTP email sent");
  } catch (mailErr) {
    logActivity_(otpRecipient, profile.fullName, "OTP_REQUEST", "FAILED", String(mailErr));
    logError_("handleRequestOtp.sendEmail", otpRecipient, mailErr);
    if (!devOtp) throw mailErr;
  }

  return {
    status: "success",
    message: devOtp
      ? "Dev Mode active. Enter your DEV_DEFAULT_OTP or use Quick Account Login."
      : "OTP sent to " + otpRecipient + ". Please check your inbox."
  };
}

function handleVerifyOtp_(rawEmail, rawOtp) {
  var parsed = resolveLoginTarget_(rawEmail);
  var actorEmail = parsed.actorEmail;
  var email = parsed.targetEmail;
  var otp = String(rawOtp || "").trim();
  if (!actorEmail || !email || !otp) {
    return { status: "error", message: "Email and OTP are required." };
  }

  if (isMaintenanceMode_() && !isMaintenanceAllowedEmail_(actorEmail)) {
    logActivity_(actorEmail, "", "OTP_REQUEST", "BLOCKED", "Maintenance mode");
    return getMaintenanceResponse_();
  }

  var otpKey = parsed.isImpersonation ? (actorEmail + "|" + email) : email;
  var cache = CacheService.getScriptCache();
  var cachedOtp = cache.get("otp:" + otpKey);
  var devOtp = (isDevMode_() || isMaintenanceMode_()) ? getProp_("DEV_DEFAULT_OTP") : "";
  var otpMatched = (cachedOtp && cachedOtp === otp) || (devOtp && otp === devOtp);
  if (!otpMatched) {
    var tries = Number(cache.get("otp_tries:" + otpKey) || "0") + 1;
    if (tries >= CONFIG.OTP_MAX_ATTEMPTS) {
      cache.remove("otp:" + otpKey);
      cache.remove("otp_tries:" + otpKey);
      logActivity_(actorEmail, "", "OTP_LOCKED", "BLOCKED", "Max failed attempts (" + tries + ")");
      return { status: "error", message: "Too many failed OTP attempts. Please request a new OTP." };
    }
    cache.put("otp_tries:" + otpKey, String(tries), CONFIG.OTP_TTL_SECONDS);
    logActivity_(actorEmail, "", "OTP_FAILED", "FAILED", "Attempt " + tries + "/" + CONFIG.OTP_MAX_ATTEMPTS);
    return { status: "error", message: "Invalid or expired OTP. Please request a new one." };
  }

  var profile = findLoginProfile_(email, actorEmail);
  if (!profile || !profile.isActive) {
    return { status: "error", message: "Invalid or expired OTP. Please request a new one." };
  }

  cache.remove("otp:" + otpKey);
  cache.remove("otp_tries:" + otpKey);
  cache.remove("otp_cd:" + otpKey);
  if (parsed.isImpersonation) {
    var adminAction = isMaintenanceMode_() ? "ADMIN_MAINTENANCE_LOGIN" : "ADMIN_REDIRECT_LOGIN";
    logActivity_(profile.email, profile.fullName, adminAction, "SUCCESS", "Admin " + actorEmail + " logged into " + profile.email);
  } else {
    logActivity_(profile.email, profile.fullName, "LOGIN_SUCCESS", "SUCCESS", "Logged in via OTP");
  }
  return createSessionResponse_(profile, parsed.isImpersonation ? actorEmail : "");
}

function generateSecureOtp_(email) {
  var seed = Utilities.getUuid() + ":" + (email || "") + ":" + new Date().getTime() + ":" + Math.random();
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed);
  var num = ((digest[0] & 0xff) << 24) |
            ((digest[1] & 0xff) << 16) |
            ((digest[2] & 0xff) << 8) |
            (digest[3] & 0xff);
  num = (num >>> 0) % 900000 + 100000;
  return String(num);
}

function isDevMode_() {
  var envMode = getProp_("ENV_MODE").toLowerCase();
  if (["dev", "development", "local", "staging", "test"].indexOf(envMode) !== -1) {
    return true;
  }
  if (envMode) {
    return false;
  }
  return getProp_("DEV_MODE").toLowerCase() === "true";
}

function isMaintenanceMode_() {
  var envMode = getProp_("ENV_MODE").toLowerCase();
  return envMode === "maintenance" || envMode === "maint";
}

function isAdminEmail_(rawEmail) {
  var email = normalizeEmail_(rawEmail);
  if (!email) return false;
  var sources = [
    getProp_("ADMIN_EMAILS"),
    getProp_("MAINTENANCE_ALLOWED_EMAILS"),
    getProp_("MAINTENANCE_ALLOWED_IDS")
  ];
  for (var i = 0; i < sources.length; i++) {
    var rawList = sources[i];
    if (!rawList) continue;
    var allowed = rawList.split(",").map(function (item) {
      return normalizeEmail_(item);
    }).filter(Boolean);
    if (allowed.indexOf(email) !== -1) return true;
  }
  return false;
}

function isMaintenanceAllowedEmail_(rawEmail) {
  return isAdminEmail_(rawEmail);
}

function getAuthEmailIndex_() {
  var cacheKey = "v" + getCacheVersion_() + ":auth_email_index";
  var cached = cacheGetJson_(cacheKey);
  if (cached && typeof cached === "object") {
    return cached;
  }

  var index = {};
  var creatorsSeen = {};
  var ss = getSpreadsheet_();

  var creatorsSheet = getSheetIgnoreCase_(ss, getCreatorsSheetName_());
  if (creatorsSheet && creatorsSheet.getLastRow() > 1) {
    var cValues = creatorsSheet.getDataRange().getValues();
    var cHeaders = cValues[0].map(normalizeHeader_);
    var idxEmail = findHeaderIdx_(cHeaders, ["email", "creatoremail", "emailid", "mail", "emailaddress"]);
    if (idxEmail < 0) {
      for (var hc = 0; hc < cHeaders.length; hc++) {
        if (cHeaders[hc].indexOf("email") !== -1) {
          idxEmail = hc;
          break;
        }
      }
    }
    var idxName = findHeaderIdx_(cHeaders, ["fullname", "name", "creatorname"]);
    var idxStatus = findHeaderIdx_(cHeaders, ["status", "accountstatus", "creatorstatus", "couponstatus", "active"]);
    var idxDealType = findHeaderIdx_(cHeaders, ["dealtype", "creatortype", "payouttype", "type"]);

    if (idxEmail >= 0) {
      for (var r = 1; r < cValues.length; r++) {
        var row = cValues[r];
        var rawCell = String(row[idxEmail] || "").replace(/\u00A0/g, " ").trim().toLowerCase();
        if (!rawCell || rawCell.indexOf("@") === -1) continue;
        var rowStatus = getCellStr_(row, idxStatus) || "Active";
        var rowDealType = getCellStr_(row, idxDealType);
        var rowActive = isEligibleStatusAndDeal_(rowStatus, rowDealType);
        var rowName = getCellStr_(row, idxName);

        var parts = rawCell.split(/[,\s;]+/);
        for (var p = 0; p < parts.length; p++) {
          var em = normalizeEmail_(parts[p]);
          if (!em) continue;
          creatorsSeen[em] = true;
          if (!index[em]) {
            index[em] = { fullName: rowName || em, isActive: rowActive };
          } else {
            if ((!index[em].fullName || index[em].fullName === em) && rowName) {
              index[em].fullName = rowName;
            }
            if (rowActive) index[em].isActive = true;
          }
        }
      }
    }
  }

  var couponSheet = getSheetIgnoreCase_(ss, getCouponSheetName_()) || getSheetIgnoreCase_(ss, "Coupon Data");
  if (couponSheet && couponSheet.getLastRow() > 1) {
    var cpValues = couponSheet.getDataRange().getValues();
    var cpHeaders = cpValues[0].map(function (h) {
      return String(h || "").trim().toLowerCase();
    });
    var cpIdxEmail = -1, cpIdxName = -1;
    for (var c = 0; c < cpHeaders.length; c++) {
      var ch = cpHeaders[c];
      if (cpIdxEmail === -1 && ch.indexOf("email") !== -1) cpIdxEmail = c;
      else if (cpIdxName === -1 && ch.indexOf("name") !== -1) cpIdxName = c;
    }
    if (cpIdxEmail >= 0) {
      var cpIdxStatus = 3;
      var cpIdxDeal = 4;
      for (var cr = 1; cr < cpValues.length; cr++) {
        var cRow = cpValues[cr];
        var cpRaw = String(cRow[cpIdxEmail] || "").replace(/\u00A0/g, " ").trim().toLowerCase();
        if (!cpRaw || cpRaw.indexOf("@") === -1) continue;
        var cpStatus = String(cRow[cpIdxStatus] || "").trim();
        var cpDeal = String(cRow[cpIdxDeal] || "").trim();
        if (!isEligibleStatusAndDeal_(cpStatus, cpDeal)) continue;
        var cpName = cpIdxName >= 0 ? String(cRow[cpIdxName] || "").trim() : "";

        var cpParts = cpRaw.split(/[,\s;]+/);
        for (var q = 0; q < cpParts.length; q++) {
          var cpEm = normalizeEmail_(cpParts[q]);
          if (!cpEm || creatorsSeen[cpEm]) continue;
          if (!index[cpEm]) {
            index[cpEm] = { fullName: cpName || cpEm, isActive: true };
          }
        }
      }
    }
  }

  cachePutJson_(cacheKey, index, CONFIG.PROFILE_CACHE_TTL_SECONDS);
  return index;
}

function findAuthSummary_(targetEmail, actorEmail) {
  var normalizedTarget = normalizeEmail_(targetEmail);
  var normalizedActor = normalizeEmail_(actorEmail || targetEmail);
  if (!normalizedTarget) return null;

  var index = getAuthEmailIndex_();
  if (index && Object.prototype.hasOwnProperty.call(index, normalizedTarget)) {
    var entry = index[normalizedTarget];
    return {
      email: normalizedTarget,
      fullName: (entry && entry.fullName) || normalizedTarget,
      isActive: !!(entry && entry.isActive)
    };
  }

  if (normalizedTarget === normalizedActor && isAdminEmail_(normalizedActor)) {
    return {
      email: normalizedTarget,
      fullName: "Admin",
      isActive: true
    };
  }
  return null;
}

function findLoginProfile_(targetEmail, actorEmail) {
  var profile = findCreatorProfile_(targetEmail);
  if (profile) return profile;
  var normalizedTarget = normalizeEmail_(targetEmail);
  var normalizedActor = normalizeEmail_(actorEmail || targetEmail);
  if (normalizedTarget && normalizedTarget === normalizedActor && isAdminEmail_(normalizedActor)) {
    return {
      rowNumber: 0,
      fullName: "Admin",
      email: normalizedTarget,
      phone: "",
      creatorType: "Admin",
      status: "Active",
      isActive: true,
      coupons: [],
      usesTelegram: "No",
      telegramUsername: "",
      telegramMobile: ""
    };
  }
  return null;
}

function getMaintenanceResponse_() {
  var customMsg = getProp_("MAINTENANCE_MESSAGE");
  return {
    status: "error",
    maintenance: true,
    message: customMsg || "The Creator Dashboard is currently under maintenance. Please try again later."
  };
}

function handleDevLogin_(rawEmail) {
  if (!isDevMode_()) {
    return { status: "error", message: "Dev Mode is disabled." };
  }
  var parsed = resolveLoginTarget_(rawEmail);
  var actorEmail = parsed.actorEmail;
  var email = parsed.targetEmail;
  if (!actorEmail || !email) {
    return { status: "error", message: "Please select or enter a valid email address." };
  }
  var profile = findLoginProfile_(email, actorEmail);
  if (!profile || !profile.isActive) {
    return {
      status: "error",
      message: parsed.isImpersonation
        ? "Redirected creator account (" + email + ") is inactive or not found."
        : "You are not allowed."
    };
  }
  logActivity_(
    profile.email,
    profile.fullName,
    parsed.isImpersonation ? "ADMIN_DEV_LOGIN" : "DEV_LOGIN",
    "SUCCESS",
    parsed.isImpersonation ? ("Admin " + actorEmail + " logged into " + profile.email) : "Quick Dev Login"
  );
  return createSessionResponse_(profile, parsed.isImpersonation ? actorEmail : "");
}

function handleListCreatorsForDev_() {
  if (!isDevMode_()) {
    return { status: "success", devMode: false, creators: [] };
  }
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName(getCreatorsSheetName_());
  if (!sheet || sheet.getLastRow() <= 1) {
    return { status: "success", devMode: true, creators: [] };
  }

  var values = sheet.getDataRange().getValues();
  var headers = values[0].map(normalizeHeader_);
  var idxEmail = findHeaderIdx_(headers, ["email", "creatoremail", "emailid", "mail"]);
  var idxName = findHeaderIdx_(headers, ["fullname", "name", "creatorname"]);
  var idxStatus = findHeaderIdx_(headers, ["status", "accountstatus", "creatorstatus", "active"]);
  var idxCoupons = findHeaderIdx_(headers, ["couponcodes", "couponcode", "coupon", "coupons", "code"]);
  var idxDeal = findHeaderIdx_(headers, ["dealtype", "creatortype", "payouttype", "type"]);

  var byEmail = {};
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var em = idxEmail >= 0 ? normalizeEmail_(row[idxEmail]) : "";
    if (!em) continue;
    var st = getCellStr_(row, idxStatus);
    var dt = getCellStr_(row, idxDeal);
    if (!isEligibleStatusAndDeal_(st, dt)) continue;
    var rawCpn = getCellStr_(row, idxCoupons);

    if (!byEmail[em]) {
      byEmail[em] = {
        email: em,
        fullName: getCellStr_(row, idxName) || em,
        status: st,
        dealType: dt,
        couponSet: {}
      };
    }
    if (rawCpn) {
      rawCpn.split(",").forEach(function(c) {
        var code = String(c || "").trim().toUpperCase();
        if (code) byEmail[em].couponSet[code] = true;
      });
    }
  }

  var creators = Object.keys(byEmail).sort().map(function(em) {
    var item = byEmail[em];
    return {
      email: item.email,
      fullName: item.fullName,
      status: item.status,
      dealType: item.dealType,
      coupons: Object.keys(item.couponSet).join(", ")
    };
  });

  return { status: "success", devMode: true, creators: creators };
}

/**
 * Primary Sync: Reads "CouponData" (source of truth), filters Status = Active (Col D)
 * and Deal Type = Commission or Fixed + Commission (Col E), consolidates unique emails
 * with comma-separated Coupon Codes, and writes them cleanly to the "Creators" tab
 * for fast runtime queries.
 */
function syncCreatorsFromCouponData() {
  setupCreatorsTab();

  var ss = getSpreadsheet_();
  var couponSheet = getSheetIgnoreCase_(ss, getCouponSheetName_()) || getSheetIgnoreCase_(ss, "Coupon Data");
  var creatorsSheet = getSheetIgnoreCase_(ss, getCreatorsSheetName_());

  if (!couponSheet || couponSheet.getLastRow() <= 1) {
    Logger.log("CouponData tab is empty or not found.");
    return { status: "error", message: "CouponData tab is empty or not found." };
  }

  var cpValues = couponSheet.getDataRange().getValues();
  var cpHeaders = cpValues[0].map(function(h) {
    return String(h || "").trim().toLowerCase();
  });

  var idxEmail = -1, idxName = -1, idxCode = -1, idxComm = -1;
  for (var c = 0; c < cpHeaders.length; c++) {
    var ch = cpHeaders[c];
    if (idxEmail === -1 && ch.indexOf("email") !== -1) idxEmail = c;
    else if (idxCode === -1 && (ch === "code" || ch === "coupon code" || ch === "coupon_code" || (ch.indexOf("coupon") !== -1 && ch.indexOf("discount") === -1))) idxCode = c;
    else if (idxName === -1 && ch.indexOf("name") !== -1) idxName = c;
    else if (idxComm === -1 && (ch.indexOf("commission") !== -1 || ch.indexOf("share") !== -1)) idxComm = c;
  }

  // Exact columns in CouponData: Column D (index 3) = Status, Column E (index 4) = Deal Type
  var idxStatus = 3;
  var idxDeal = 4;

  var byEmail = {};
  var order = [];

  for (var r = 1; r < cpValues.length; r++) {
    var row = cpValues[r];
    var status = String(row[idxStatus] || "").trim();
    var dealType = String(row[idxDeal] || "").trim();
    if (!isEligibleStatusAndDeal_(status, dealType)) continue;

    var email = idxEmail >= 0 ? normalizeEmail_(row[idxEmail]) : "";
    if (!email) continue;

    if (!byEmail[email]) {
      byEmail[email] = {
        email: email,
        name: idxName >= 0 ? String(row[idxName] || "").trim() : "",
        commission: idxComm >= 0 ? row[idxComm] : "",
        dealType: dealType,
        status: status,
        coupons: {}
      };
      order.push(email);
    }

    var code = idxCode >= 0 ? String(row[idxCode] || "").trim().toUpperCase() : "";
    if (code && code !== "N/A") byEmail[email].coupons[code] = true;
  }

  var outRows = order.map(function(email) {
    var item = byEmail[email];
    return [
      item.email,
      item.name,
      Object.keys(item.coupons).join(", "),
      item.commission,
      item.dealType,
      item.status
    ];
  });

  if (creatorsSheet.getLastRow() > 1) {
    creatorsSheet.getRange(2, 1, creatorsSheet.getLastRow() - 1, 6).clearContent();
  }
  if (outRows.length > 0) {
    creatorsSheet.getRange(2, 1, outRows.length, 6).setValues(outRows);
  }
  bumpPortalCacheVersion_();

  Logger.log("Synced " + outRows.length + " eligible creators from CouponData into " + creatorsSheet.getName() + ".");
  return { status: "success", syncedCreators: outRows.length };
}

/**
 * Optional: Run once from Apps Script editor to auto-sync CouponData -> Creators every 15 minutes.
 */
function setupCreatorsSyncTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === "syncCreatorsFromCouponData") {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger("syncCreatorsFromCouponData")
    .timeBased()
    .everyMinutes(15)
    .create();
  Logger.log("Scheduled syncCreatorsFromCouponData every 15 minutes.");
}

/**
 * Optional utility: Run once from the Apps Script editor if your "Creators" tab
 * has duplicate rows for the same Email ID. Merges them into unique Email rows
 * with comma-separated Coupon Codes.
 */
function consolidateCreatorsTab() {
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName(getCreatorsSheetName_());
  if (!sheet || sheet.getLastRow() <= 1) {
    return { status: "success", message: "Nothing to consolidate." };
  }

  var values = sheet.getDataRange().getValues();
  var rawHeaders = values[0];
  var headers = rawHeaders.map(normalizeHeader_);
  var idxEmail = findHeaderIdx_(headers, ["email", "creatoremail", "emailid", "mail"]);
  var idxCoupons = findHeaderIdx_(headers, ["couponcodes", "couponcode", "coupon", "coupons", "code"]);

  if (idxEmail < 0) {
    throw new Error("Email column not found in Creators tab.");
  }

  var mergedOrder = [];
  var byEmail = {};

  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var em = normalizeEmail_(row[idxEmail]);
    if (!em) continue;

    if (!byEmail[em]) {
      byEmail[em] = {
        row: row.slice(),
        coupons: {}
      };
      byEmail[em].row[idxEmail] = em;
      mergedOrder.push(em);
    } else {
      for (var c = 0; c < rawHeaders.length; c++) {
        if (c === idxCoupons || c === idxEmail) continue;
        var existingVal = String(byEmail[em].row[c] === null || byEmail[em].row[c] === undefined ? "" : byEmail[em].row[c]).trim();
        var nextVal = String(row[c] === null || row[c] === undefined ? "" : row[c]).trim();
        if (!existingVal && nextVal) {
          byEmail[em].row[c] = row[c];
        }
      }
    }

    if (idxCoupons >= 0) {
      var rawCpn = String(row[idxCoupons] || "");
      rawCpn.split(",").forEach(function(cp) {
        var code = String(cp || "").trim().toUpperCase();
        if (code) byEmail[em].coupons[code] = true;
      });
    }
  }

  var outRows = mergedOrder.map(function(em) {
    var entry = byEmail[em];
    if (idxCoupons >= 0) {
      entry.row[idxCoupons] = Object.keys(entry.coupons).join(", ");
    }
    return entry.row;
  });

  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, rawHeaders.length).clearContent();
  }
  if (outRows.length > 0) {
    sheet.getRange(2, 1, outRows.length, rawHeaders.length).setValues(outRows);
  }

  Logger.log("Consolidated Creators tab to " + outRows.length + " unique email rows.");
  return { status: "success", uniqueCreators: outRows.length };
}

function getSessionsSheet_(createIfMissing) {
  var ss = getSpreadsheet_();
  var sheetName = getProp_("SESSIONS_SHEET_NAME") || CONFIG.SESSIONS_SHEET_NAME || "Sessions";
  var sheet = getSheetIgnoreCase_(ss, sheetName);
  if (!sheet) {
    if (!createIfMissing) return null;
    sheet = ss.insertSheet(sheetName);
    var headers = ["Token", "Email", "Admin Actor", "Expires At (ms)", "Created At (IST)", "Last Seen (IST)"];
    var hdrRange = sheet.getRange(1, 1, 1, headers.length);
    hdrRange.setValues([headers]);
    hdrRange.setFontWeight("bold");
    hdrRange.setBackground("#1e293b");
    hdrRange.setFontColor("#ffffff");
    sheet.setFrozenRows(1);
    try {
      sheet.hideSheet();
    } catch (e) {}
  } else if (!sheet.isSheetHidden()) {
    try {
      sheet.hideSheet();
    } catch (e) {}
  }
  return sheet;
}

function saveSessionRecord_(token, email, adminActorEmail) {
  var ttlSec = CONFIG.SESSION_TTL_SECONDS || 604800;
  var cacheTtlSec = Math.min(CONFIG.SESSION_CACHE_TTL_SECONDS || 21600, 21600);
  try {
    var cache = CacheService.getScriptCache();
    cache.put("session:" + token, email, cacheTtlSec);
    if (adminActorEmail) {
      cache.put("session_admin:" + token, adminActorEmail, cacheTtlSec);
    }
  } catch (e) {}

  try {
    var nowMs = new Date().getTime();
    var expiresAtMs = nowMs + (ttlSec * 1000);
    var nowIso = Utilities.formatDate(new Date(nowMs), "Asia/Kolkata", "yyyy-MM-dd HH:mm:ss");
    var lock = LockService.getScriptLock();
    var locked = lock.tryLock(5000);
    try {
      var sheet = getSessionsSheet_(true);
      if (!sheet) return;
      // Prune expired rows if the sheet has accumulated old sessions
      var lastRow = sheet.getLastRow();
      if (lastRow > 1) {
        var rows = sheet.getRange(2, 1, lastRow - 1, 6).getValues();
        var activeRows = [];
        var hadExpired = false;
        for (var i = 0; i < rows.length; i++) {
          var rowExp = Number(rows[i][3] || 0);
          if (rows[i][0] && rowExp > nowMs) {
            activeRows.push(rows[i]);
          } else {
            hadExpired = true;
          }
        }
        if (hadExpired) {
          sheet.getRange(2, 1, lastRow - 1, 6).clearContent();
          if (activeRows.length > 0) {
            sheet.getRange(2, 1, activeRows.length, 6).setValues(activeRows);
          }
        }
      }
      sheet.appendRow([
        token,
        email,
        adminActorEmail || "",
        expiresAtMs,
        nowIso,
        nowIso
      ]);
    } finally {
      if (locked) lock.releaseLock();
    }
  } catch (err) {
    Logger.log("saveSessionRecord_ warning: " + err);
  }
}

function findAndRefreshSessionInSheet_(token) {
  try {
    var sheet = getSessionsSheet_(false);
    if (!sheet) return null;
    var lastRow = sheet.getLastRow();
    if (lastRow <= 1) return null;

    var values = sheet.getRange(2, 1, lastRow - 1, 6).getValues();
    var nowMs = new Date().getTime();
    var ttlSec = CONFIG.SESSION_TTL_SECONDS || 604800;

    for (var i = values.length - 1; i >= 0; i--) {
      if (String(values[i][0] || "").trim() !== token) continue;
      var expMs = Number(values[i][3] || 0);
      if (!expMs || nowMs > expMs) {
        return null;
      }

      var email = normalizeEmail_(values[i][1]);
      var adminActor = normalizeEmail_(values[i][2]);
      if (!email) return null;

      // Sliding expiry: refresh in sheet if more than 1 day has elapsed since last extension
      var remainingMs = expMs - nowMs;
      if (remainingMs < (ttlSec - 86400) * 1000) {
        try {
          var newExpMs = nowMs + (ttlSec * 1000);
          var nowIso = Utilities.formatDate(new Date(nowMs), "Asia/Kolkata", "yyyy-MM-dd HH:mm:ss");
          var rowNum = i + 2;
          sheet.getRange(rowNum, 4).setValue(newExpMs);
          sheet.getRange(rowNum, 6).setValue(nowIso);
        } catch (uErr) {}
      }

      // Re-warm fast CacheService read layer
      try {
        var cache = CacheService.getScriptCache();
        var cacheTtlSec = Math.min(CONFIG.SESSION_CACHE_TTL_SECONDS || 21600, 21600);
        cache.put("session:" + token, email, cacheTtlSec);
        if (adminActor) {
          cache.put("session_admin:" + token, adminActor, cacheTtlSec);
        }
      } catch (cErr) {}

      return { email: email, adminActor: adminActor };
    }
  } catch (err) {
    Logger.log("findAndRefreshSessionInSheet_ warning: " + err);
  }
  return null;
}

function deleteSessionRecord_(token) {
  var email = "";
  try {
    var cache = CacheService.getScriptCache();
    email = cache.get("session:" + token) || "";
    cache.remove("session:" + token);
    cache.remove("session_admin:" + token);
  } catch (e) {}

  try {
    var sheet = getSessionsSheet_(false);
    if (!sheet) return email;
    var lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      var lock = LockService.getScriptLock();
      var locked = lock.tryLock(3000);
      try {
        var values = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
        for (var i = values.length - 1; i >= 0; i--) {
          if (String(values[i][0] || "").trim() === token) {
            if (!email) email = normalizeEmail_(values[i][1]);
            sheet.deleteRow(i + 2);
          }
        }
      } finally {
        if (locked) lock.releaseLock();
      }
    }
  } catch (err) {
    Logger.log("deleteSessionRecord_ warning: " + err);
  }
  return email;
}

function createSessionResponse_(profile, adminActorEmail) {
  var token = Utilities.getUuid() + "-" + new Date().getTime();
  saveSessionRecord_(token, profile.email, adminActorEmail || "");

  var onboardingDetails = buildOnboardingDetails_(profile);

  var hasTelegram = !!(profile.telegramUsername || profile.telegramMobile);
  var tgPromptPending = !hasTelegram && String(profile.usesTelegram || "").trim().toLowerCase() !== "no";

  return {
    status: "success",
    sessionToken: token,
    token: token,
    email: profile.email,
    name: profile.fullName || profile.email,
    creatorType: profile.creatorType,
    onboardingStatus: "COMPLETED",
    onboardingProfile: onboardingDetails,
    telegramPromptPending: tgPromptPending,
    usesTelegram: profile.usesTelegram || "",
    telegramUsername: profile.telegramUsername || "",
    telegramMobile: profile.telegramMobile || "",
    user: {
      email: profile.email,
      name: profile.fullName || profile.email,
      creatorType: profile.creatorType,
      onboardingStatus: "COMPLETED",
      telegramPromptPending: tgPromptPending,
      usesTelegram: profile.usesTelegram || "",
      telegramUsername: profile.telegramUsername || "",
      telegramMobile: profile.telegramMobile || ""
    }
  };
}

function handleLogout_(rawToken) {
  var token = String(rawToken || "").trim();
  if (token) {
    var cachedEmail = deleteSessionRecord_(token);
    if (cachedEmail) {
      logActivity_(cachedEmail, "", "LOGOUT", "SUCCESS", "User signed out");
    }
  }
  return { status: "success" };
}

function handleLogActivity_(rawEmail, rawToken, rawEventName, rawDetails) {
  var session = validateSession_(rawEmail, rawToken);
  if (!session.ok) {
    return { status: "error", code: "UNAUTHORIZED", message: session.message };
  }
  var eventName = String(rawEventName || "UI_EVENT").trim().slice(0, 60);
  var details = String(rawDetails || "").trim().slice(0, 250);
  var logDetails = session.adminActor
    ? ("Admin " + session.adminActor + " logged into " + session.email + (details ? (" | " + details) : ""))
    : details;
  logActivity_(session.email, "", eventName, "SUCCESS", logDetails);
  return { status: "success" };
}

function handleSaveTelegramDetails_(rawEmail, rawToken, rawUsesTg, rawTgUser, rawTgMobile) {
  var session = validateSession_(rawEmail, rawToken);
  if (!session.ok) {
    return { status: "error", code: "UNAUTHORIZED", message: session.message };
  }
  if (isMaintenanceMode_() && !isMaintenanceAllowedEmail_(session.email) && !session.isAdminBypass) {
    return getMaintenanceResponse_();
  }

  var usesStr = String(rawUsesTg || "").trim().toLowerCase() === "no" ? "No" : "Yes";
  var tgUser = String(rawTgUser || "").trim();
  var tgMobile = String(rawTgMobile || "").trim();

  if (tgUser && tgUser.indexOf("@") !== 0) {
    tgUser = "@" + tgUser;
  }

  if (usesStr === "Yes" && !tgUser && !tgMobile) {
    return { status: "error", message: "Please enter either your Telegram username or Telegram mobile number." };
  }
  if (usesStr === "No") {
    tgUser = "";
    tgMobile = "";
  }

  var ss = getSpreadsheet_();
  var sheet = getSheetIgnoreCase_(ss, getCreatorsSheetName_());
  if (!sheet) {
    setupCreatorsTab();
    sheet = getSheetIgnoreCase_(ss, getCreatorsSheetName_());
  }

  var lock = LockService.getScriptLock();
  var locked = lock.tryLock(5000);
  try {
    var lastCol = Math.max(sheet.getLastColumn(), 1);
    var headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    var normHeaders = headerRow.map(normalizeHeader_);

    function ensureCol(label, candidates) {
      var idx = findHeaderIdx_(normHeaders, candidates);
      if (idx >= 0) return idx + 1;
      lastCol++;
      var cell = sheet.getRange(1, lastCol);
      cell.setValue(label).setFontWeight("bold").setBackground("#1e293b").setFontColor("#ffffff");
      normHeaders.push(normalizeHeader_(label));
      return lastCol;
    }

    var colUses = ensureCol("Using Telegram?", ["usingtelegram", "usestelegram", "telegramactive"]);
    var colUser = ensureCol("Telegram Username", ["telegramusername", "telegram", "tgusername"]);
    var colMob = ensureCol("Telegram Mobile", ["telegrammobile", "tgmobile"]);

    var lastRow = sheet.getLastRow();
    var idxEmail = findHeaderIdx_(normHeaders, ["email", "creatoremail", "emailid", "mail", "emailaddress"]);
    var updatedRows = 0;

    if (lastRow > 1 && idxEmail >= 0) {
      var emailVals = sheet.getRange(2, idxEmail + 1, lastRow - 1, 1).getValues();
      for (var r = 0; r < emailVals.length; r++) {
        if (cellContainsEmail_(emailVals[r][0], session.email)) {
          var sheetRow = r + 2;
          sheet.getRange(sheetRow, colUses).setValue(usesStr);
          sheet.getRange(sheetRow, colUser).setValue(tgUser);
          sheet.getRange(sheetRow, colMob).setValue(tgMobile);
          updatedRows++;
        }
      }
    }

    if (updatedRows === 0) {
      var profile = findCreatorProfile_(session.email);
      if (!profile && isAdminEmail_(session.email)) {
        return {
          status: "success",
          usesTelegram: usesStr,
          telegramUsername: tgUser,
          telegramMobile: tgMobile
        };
      }
      var newRow = [];
      for (var c = 0; c < lastCol; c++) newRow.push("");
      if (idxEmail >= 0) newRow[idxEmail] = session.email;
      var idxName = findHeaderIdx_(normHeaders, ["fullname", "name", "creatorname"]);
      var idxCoupons = findHeaderIdx_(normHeaders, ["couponcodes", "couponcode", "coupon", "coupons", "code"]);
      var idxDeal = findHeaderIdx_(normHeaders, ["dealtype", "creatortype", "payouttype", "type"]);
      var idxStatus = findHeaderIdx_(normHeaders, ["status", "accountstatus", "creatorstatus", "active"]);
      if (idxName >= 0 && profile) newRow[idxName] = profile.fullName || "";
      if (idxCoupons >= 0 && profile && profile.coupons) {
        newRow[idxCoupons] = profile.coupons.map(function (cp) { return cp.coupon; }).join(", ");
      }
      if (idxDeal >= 0 && profile) newRow[idxDeal] = profile.dealType || "";
      if (idxStatus >= 0) newRow[idxStatus] = (profile && profile.status) || "Active";
      newRow[colUses - 1] = usesStr;
      newRow[colUser - 1] = tgUser;
      newRow[colMob - 1] = tgMobile;
      sheet.appendRow(newRow);
    }
  } finally {
    if (locked) lock.releaseLock();
  }

  bumpPortalCacheVersion_();
  logActivity_(session.email, "", "TELEGRAM_UPDATED", "SUCCESS", "Using: " + usesStr + (tgUser ? (", User: " + tgUser) : "") + (tgMobile ? (", Mob: " + tgMobile) : ""));

  return {
    status: "success",
    usesTelegram: usesStr,
    telegramUsername: tgUser,
    telegramMobile: tgMobile,
    telegramPromptPending: false
  };
}

function logActivity_(email, name, action, status, details) {
  try {
    var envMode = getProp_("ENV_MODE") || "production";
    var ts = Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd HH:mm:ss");
    Logger.log("[AUDIT] " + ts + " | " + (email || "-") + " | " + action + " | " + status + " | " + (details || ""));

    var logSsId = getProp_("AUDIT_LOG_SPREADSHEET_ID");
    var ss = logSsId ? SpreadsheetApp.openById(logSsId) : getSpreadsheet_();
    var sheetName = getProp_("ACTIVITY_LOG_SHEET_NAME") || CONFIG.ACTIVITY_LOG_SHEET_NAME || "ActivityLogs";
    var sheet = getSheetIgnoreCase_(ss, sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
      var headers = ["Timestamp (IST)", "Email", "Creator Name", "Action", "Status", "Env Mode", "Details"];
      var hdrRange = sheet.getRange(1, 1, 1, headers.length);
      hdrRange.setValues([headers]);
      hdrRange.setFontWeight("bold");
      hdrRange.setBackground("#1e293b");
      hdrRange.setFontColor("#ffffff");
      sheet.setFrozenRows(1);
    }

    var lock = LockService.getScriptLock();
    var locked = lock.tryLock(3000);
    try {
      sheet.appendRow([
        ts,
        String(email || ""),
        String(name || ""),
        String(action || ""),
        String(status || ""),
        String(envMode),
        String(details || "")
      ]);
    } finally {
      if (locked) lock.releaseLock();
    }
  } catch (logErr) {
    Logger.log("Activity log error: " + logErr);
  }
}

function logError_(context, email, err) {
  try {
    var envMode = getProp_("ENV_MODE") || "production";
    var ts = Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd HH:mm:ss");
    var msg = err && err.message ? String(err.message) : String(err || "Unknown error");
    var stack = err && err.stack ? String(err.stack) : "";
    Logger.log("[ERROR] " + ts + " | " + context + " | " + (email || "-") + " | " + msg);

    var logSsId = getProp_("AUDIT_LOG_SPREADSHEET_ID");
    var ss = logSsId ? SpreadsheetApp.openById(logSsId) : getSpreadsheet_();
    var sheetName = getProp_("ERROR_LOG_SHEET_NAME") || CONFIG.ERROR_LOG_SHEET_NAME || "ErrorLogs";
    var sheet = getSheetIgnoreCase_(ss, sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
      var headers = ["Timestamp (IST)", "Context", "Email", "Env Mode", "Error Message", "Stack Trace"];
      var hdrRange = sheet.getRange(1, 1, 1, headers.length);
      hdrRange.setValues([headers]);
      hdrRange.setFontWeight("bold");
      hdrRange.setBackground("#7f1d1d");
      hdrRange.setFontColor("#ffffff");
      sheet.setFrozenRows(1);
    }

    var lock = LockService.getScriptLock();
    var locked = lock.tryLock(2000);
    try {
      sheet.appendRow([
        ts,
        String(context || ""),
        String(email || ""),
        String(envMode),
        msg.slice(0, 1000),
        stack.slice(0, 2000)
      ]);
    } finally {
      if (locked) lock.releaseLock();
    }
  } catch (e) {
    Logger.log("logError_ failed: " + e);
  }
}

function validateSession_(rawEmail, rawToken) {
  var token = String(rawToken || "").trim();
  if (!token) {
    return { ok: false, message: "Session expired. Please log in again." };
  }
  var cache = CacheService.getScriptCache();
  var cachedEmail = cache.get("session:" + token);
  var adminActor = cachedEmail ? (cache.get("session_admin:" + token) || "") : "";

  if (!cachedEmail) {
    var sheetSess = findAndRefreshSessionInSheet_(token);
    if (!sheetSess || !sheetSess.email) {
      return { ok: false, message: "Session expired. Please log in again." };
    }
    cachedEmail = sheetSess.email;
    adminActor = sheetSess.adminActor || "";
  }

  var reqEmail = normalizeEmail_(rawEmail);
  if (reqEmail && reqEmail !== cachedEmail) {
    return { ok: false, message: "Session email mismatch. Please log in again." };
  }
  var isAdminBypass = !!(adminActor && isAdminEmail_(adminActor));
  return { ok: true, email: cachedEmail, adminActor: adminActor, isAdminBypass: isAdminBypass };
}

/* ==========================================================================
   PORTAL STATE & DASHBOARD DATA
   ========================================================================== */

function handleGetPortalState_(rawEmail, rawToken) {
  var session = validateSession_(rawEmail, rawToken);
  if (!session.ok) {
    return { status: "error", code: "UNAUTHORIZED", message: session.message };
  }

  if (isMaintenanceMode_() && !isMaintenanceAllowedEmail_(session.email) && !session.isAdminBypass) {
    return getMaintenanceResponse_();
  }

  var profile = findLoginProfile_(session.email, session.adminActor || session.email);
  if (!profile || !profile.isActive) {
    return { status: "error", message: "You are not allowed." };
  }

  var onboardingDetails = buildOnboardingDetails_(profile);
  var hasTelegram = !!(profile.telegramUsername || profile.telegramMobile);
  var tgPromptPending = !hasTelegram && String(profile.usesTelegram || "").trim().toLowerCase() !== "no";
  var portalStateDetails = session.adminActor
    ? ("Admin " + session.adminActor + " logged into " + profile.email)
    : "Loaded profile & portal state";
  logActivity_(profile.email, profile.fullName, "VIEW_PORTAL_STATE", "SUCCESS", portalStateDetails);
  return {
    status: "success",
    email: profile.email,
    name: profile.fullName || profile.email,
    creatorType: profile.creatorType,
    onboardingStatus: "COMPLETED",
    onboardingDetails: onboardingDetails,
    onboardingProfile: onboardingDetails,
    telegramPromptPending: tgPromptPending,
    usesTelegram: profile.usesTelegram || "",
    telegramUsername: profile.telegramUsername || "",
    telegramMobile: profile.telegramMobile || "",
    creator: buildCreatorPayload_(profile),
    user: {
      email: profile.email,
      name: profile.fullName || profile.email,
      creatorType: profile.creatorType,
      onboardingStatus: "COMPLETED",
      telegramPromptPending: tgPromptPending,
      usesTelegram: profile.usesTelegram || "",
      telegramUsername: profile.telegramUsername || "",
      telegramMobile: profile.telegramMobile || ""
    }
  };
}

function handleGetData_(rawEmail, rawToken, forceRefresh) {
  var session = validateSession_(rawEmail, rawToken);
  if (!session.ok) {
    return { status: "error", code: "UNAUTHORIZED", message: session.message };
  }

  if (isMaintenanceMode_() && !isMaintenanceAllowedEmail_(session.email) && !session.isAdminBypass) {
    return getMaintenanceResponse_();
  }

  var cacheVer = getCacheVersion_();
  var dataCacheKey = "v" + cacheVer + ":data:" + session.email;
  if (!forceRefresh) {
    var cachedPayload = cacheGetJson_(dataCacheKey);
    if (cachedPayload && cachedPayload.status === "success") {
      return cachedPayload;
    }
  }

  var profile = findCreatorProfile_(session.email, !!forceRefresh) || findLoginProfile_(session.email, session.adminActor || session.email);
  if (!profile || !profile.isActive) {
    return { status: "error", message: "Creator account is inactive or not found." };
  }

  var ss = getSpreadsheet_();
  var revenueSheet = getSheetIgnoreCase_(ss, getTransactionsSheetName_());

  var couponMap = {};
  var activeCoupons = [];
  profile.coupons.forEach(function(c) {
    var code = String(c.coupon || "").trim().toUpperCase();
    if (!code) return;
    couponMap[code] = {
      coupon: code,
      commissionPct: c.commissionPct,
      status: c.status || "Active",
      transactions: 0,
      gross: 0,
      net: 0,
      commission: 0
    };
    if (String(c.status || "Active").toLowerCase() !== "inactive") {
      activeCoupons.push(code);
    }
  });

  var transactions = [];
  var totalGross = 0;
  var totalNet = 0;
  var totalCommission = 0;
  var totalOrdersCount = 0;

  if (revenueSheet && revenueSheet.getLastRow() > 1) {
    var values = revenueSheet.getDataRange().getValues();
    var rawHeaders = values[0];

    var idxDate = -1, idxCoupon = -1, idxGross = -1, idxNet = -1, idxCount = -1, idxComm = -1, idxProduct = -1;
    for (var hc = 0; hc < rawHeaders.length; hc++) {
      var th = String(rawHeaders[hc] || "").trim().toLowerCase();
      if (idxCoupon === -1 && (th === "code" || th === "coupon code" || th === "coupon_code" || (th.indexOf("coupon") !== -1 && th.indexOf("discount") === -1))) {
        idxCoupon = hc;
      } else if (idxDate === -1 && th.indexOf("date") !== -1) {
        idxDate = hc;
      } else if (idxGross === -1 && (th === "amount" || (th.indexOf("amount") !== -1 && th.indexOf("net") === -1) || th.indexOf("sale") !== -1 || th.indexOf("price") !== -1 || th.indexOf("gross") !== -1)) {
        idxGross = hc;
      } else if (idxNet === -1 && (th === "net_amount" || th.indexOf("net") !== -1)) {
        idxNet = hc;
      } else if (idxCount === -1 && th.indexOf("discount") === -1 && (th.indexOf("transaction") !== -1 || th.indexOf("count") !== -1 || th.indexOf("order") !== -1 || th === "transcount")) {
        idxCount = hc;
      } else if (idxComm === -1 && (th.indexOf("commission") !== -1 || th.indexOf("payout") !== -1 || th.indexOf("earning") !== -1)) {
        idxComm = hc;
      } else if (idxProduct === -1 && (th.indexOf("product") !== -1 || th.indexOf("plan") !== -1 || th.indexOf("category") !== -1 || th.indexOf("course") !== -1 || th.indexOf("item") !== -1)) {
        idxProduct = hc;
      }
    }

    var grossCol = idxGross !== -1 ? idxGross : idxNet;

    for (var r = 1; r < values.length; r++) {
      var row = values[r];
      var rawCoupon = idxCoupon >= 0 ? String(row[idxCoupon] || "").trim().toUpperCase() : "";
      if (!rawCoupon || !couponMap[rawCoupon]) continue;

      var cInfo = couponMap[rawCoupon];
      var gross = grossCol >= 0 ? parseNumber_(row[grossCol]) : 0;
      var net = gross;
      var pct = cInfo.commissionPct || profile.commissionPct || 0;
      var comm = idxComm >= 0 && String(row[idxComm] || "").trim() !== ""
        ? parseNumber_(row[idxComm])
        : (gross * pct) / 100;
      var rowOrders = idxCount >= 0 ? (parseInt(row[idxCount], 10) || 1) : 1;

      var dateStr = idxDate >= 0 ? formatDateValue_(row[idxDate]) : "";
      var product = idxProduct >= 0 ? String(row[idxProduct] || "").trim() : "";

      totalGross += gross;
      totalNet += net;
      totalCommission += comm;
      totalOrdersCount += rowOrders;

      cInfo.transactions += rowOrders;
      cInfo.gross += gross;
      cInfo.net += net;
      cInfo.commission += comm;

      transactions.push({
        date: dateStr,
        couponCode: rawCoupon,
        coupon: rawCoupon,
        amount: round2_(gross),
        netAmount: round2_(net),
        gross: round2_(gross),
        net: round2_(net),
        commission: round2_(comm),
        commissionRate: round2_(pct),
        commissionPct: round2_(pct),
        transactionCount: rowOrders,
        orders: rowOrders,
        transCount: rowOrders,
        product: product || "SuperPass / Course"
      });
    }
  }

  transactions.sort(function(a, b) {
    return String(b.date || "").localeCompare(String(a.date || ""));
  });

  var couponBreakdown = Object.keys(couponMap).map(function(code) {
    var item = couponMap[code];
    return {
      coupon: item.coupon,
      status: item.status,
      commissionRate: round2_(item.commissionPct),
      commissionPct: round2_(item.commissionPct),
      transactions: item.transactions,
      orders: item.transactions,
      amount: round2_(item.gross),
      sales: round2_(item.gross),
      netAmount: round2_(item.net),
      gross: round2_(item.gross),
      net: round2_(item.net),
      commission: round2_(item.commission)
    };
  });

  var onboardingDetails = buildOnboardingDetails_(profile);
  var rawDealNorm = String(profile.dealType || "").trim().toLowerCase().replace(/\s+/g, "");
  var displayDealType = rawDealNorm === "fixed+commission"
    ? "Fixed+Commission"
    : (rawDealNorm === "fixed" ? "Fixed" : "Commission");
  var commPctRounded = round2_(profile.commissionPct);

  var hasTelegram = !!(profile.telegramUsername || profile.telegramMobile);
  var tgPromptPending = !hasTelegram && String(profile.usesTelegram || "").trim().toLowerCase() !== "no";

  logActivity_(profile.email, profile.fullName, "VIEW_DASHBOARD_DATA", "SUCCESS", "Transactions: " + transactions.length + ", Coupons: " + activeCoupons.length);
  var responsePayload = {
    status: "success",
    onboardingStatus: "COMPLETED",
    creatorType: profile.creatorType,
    telegramPromptPending: tgPromptPending,
    usesTelegram: profile.usesTelegram || "",
    telegramUsername: profile.telegramUsername || "",
    telegramMobile: profile.telegramMobile || "",
    creator: buildCreatorPayload_(profile, activeCoupons),
    onboardingDetails: onboardingDetails,
    summary: {
      coupons: activeCoupons.join(", "),
      dealType: displayDealType,
      commissionRate: commPctRounded,
      commissionRateDisplay: commPctRounded ? (commPctRounded + "%") : "",
      totalAmount: round2_(totalGross),
      totalNetAmount: round2_(totalNet),
      totalGross: round2_(totalGross),
      totalNet: round2_(totalNet),
      totalCommission: round2_(totalCommission),
      totalTransactions: totalOrdersCount || transactions.length,
      activeCouponsCount: activeCoupons.length,
      couponBreakdown: couponBreakdown
    },
    transactions: transactions
  };
  cachePutJson_(dataCacheKey, responsePayload, CONFIG.DATA_CACHE_TTL_SECONDS);
  return responsePayload;
}

/* ==========================================================================
   CREATORS TAB PROFILE & COUPONS LOADER (CREATORS TAB ONLY)
   ========================================================================== */

function findCreatorProfile_(email, skipCache) {
  var cleanEmail = normalizeEmail_(email);
  if (!cleanEmail) return null;

  var profCacheKey = "v" + getCacheVersion_() + ":prof:" + cleanEmail;
  if (!skipCache) {
    var cachedProfile = cacheGetJson_(profCacheKey);
    if (cachedProfile && cachedProfile.email) {
      return cachedProfile;
    }
  }

  var ss = getSpreadsheet_();
  var creatorsSheet = getSheetIgnoreCase_(ss, getCreatorsSheetName_());
  if (!creatorsSheet || creatorsSheet.getLastRow() <= 1) {
    return null;
  }

  var cValues = creatorsSheet.getDataRange().getValues();
  var cHeaders = cValues[0].map(normalizeHeader_);

  var idxEmail = findHeaderIdx_(cHeaders, ["email", "creatoremail", "emailid", "mail", "emailaddress"]);
  if (idxEmail < 0) {
    for (var hc = 0; hc < cHeaders.length; hc++) {
      if (cHeaders[hc].indexOf("email") !== -1) {
        idxEmail = hc;
        break;
      }
    }
  }
  var idxName = findHeaderIdx_(cHeaders, ["fullname", "name", "creatorname"]);
  var idxStatus = findHeaderIdx_(cHeaders, ["status", "accountstatus", "creatorstatus", "couponstatus", "active"]);
  var idxDealType = findHeaderIdx_(cHeaders, ["dealtype", "creatortype", "payouttype", "type"]);
  var idxFixed = findHeaderIdx_(cHeaders, ["fixedrate", "fixedpay", "fixedamount", "retainer"]);
  var idxComm = findHeaderIdx_(cHeaders, ["commission", "commissionpct", "commissionpercent", "commissionrate", "rate", "share"]);
  var idxCoupons = findHeaderIdx_(cHeaders, ["couponcodes", "couponcode", "coupon", "coupons", "code"]);
  var idxChannelName = findHeaderIdx_(cHeaders, ["channelname", "ytchannel", "channel"]);
  var idxChannelLink = findHeaderIdx_(cHeaders, ["channellink", "channelurl", "youtubelink", "ytlink"]);
  var idxPerfChannel = findHeaderIdx_(cHeaders, ["performancechannel", "platform", "primarychannel"]);
  var idxMobile = findHeaderIdx_(cHeaders, ["mobile", "mobilenumber", "phone", "phonenumber"]);
  var idxTgUser = findHeaderIdx_(cHeaders, ["telegramusername", "telegram", "tgusername"]);
  var idxTgMobile = findHeaderIdx_(cHeaders, ["telegrammobile", "tgmobile"]);
  var idxUsesTg = findHeaderIdx_(cHeaders, ["usingtelegram", "usestelegram", "telegramactive"]);
  var idxDob = findHeaderIdx_(cHeaders, ["dateofbirth", "dob", "birthdate"]);
  var idxFather = findHeaderIdx_(cHeaders, ["fatherguardianname", "fathername", "guardianname", "sonofdaughterof"]);
  var idxAddress = findHeaderIdx_(cHeaders, ["address", "completeaddress", "fulladdress"]);
  var idxState = findHeaderIdx_(cHeaders, ["state", "creatorstate"]);
  var idxPan = findHeaderIdx_(cHeaders, ["pannumber", "pan", "pancard"]);
  var idxGstin = findHeaderIdx_(cHeaders, ["gstin", "gst", "gstno", "gstnumber"]);
  var idxAccHolder = findHeaderIdx_(cHeaders, ["accountholdername", "beneficiaryname", "holdername"]);
  var idxBankName = findHeaderIdx_(cHeaders, ["bankname", "bank"]);
  var idxBranchName = findHeaderIdx_(cHeaders, ["branchname", "branch"]);
  var idxAccNo = findHeaderIdx_(cHeaders, ["accountnumber", "bankaccountnumber", "accno"]);
  var idxAccType = findHeaderIdx_(cHeaders, ["accounttype", "bankaccounttype"]);
  var idxIfsc = findHeaderIdx_(cHeaders, ["ifsccode", "ifsc"]);

  var profile = null;
  var couponsMap = {};
  var hasAnyActiveRow = false;

  for (var r = 1; r < cValues.length; r++) {
    var row = cValues[r];
    if (idxEmail < 0 || !cellContainsEmail_(row[idxEmail], email)) continue;

    var rowStatus = getCellStr_(row, idxStatus) || "Active";
    var rowComm = idxComm >= 0 ? normalizeCommissionPct_(row[idxComm]) : 0;
    var rowCouponsRaw = getCellStr_(row, idxCoupons);

    if (!profile) {
      profile = {
        email: email,
        fullName: getCellStr_(row, idxName),
        status: rowStatus,
        dealType: getCellStr_(row, idxDealType),
        fixedRate: idxFixed >= 0 ? parseNumber_(row[idxFixed]) : 0,
        commissionPct: rowComm,
        channelName: getCellStr_(row, idxChannelName),
        channelLink: getCellStr_(row, idxChannelLink),
        performanceChannel: getCellStr_(row, idxPerfChannel),
        mobile: getCellStr_(row, idxMobile),
        telegramUsername: getCellStr_(row, idxTgUser),
        telegramMobile: getCellStr_(row, idxTgMobile),
        usesTelegram: getCellStr_(row, idxUsesTg),
        dob: idxDob >= 0 ? formatDateValue_(row[idxDob]) : "",
        fatherName: getCellStr_(row, idxFather),
        address: getCellStr_(row, idxAddress),
        state: getCellStr_(row, idxState),
        panNumber: getCellStr_(row, idxPan).toUpperCase(),
        gstNumber: getCellStr_(row, idxGstin).toUpperCase(),
        accountHolderName: getCellStr_(row, idxAccHolder),
        bankName: getCellStr_(row, idxBankName),
        branchName: getCellStr_(row, idxBranchName),
        accountNumber: getCellStr_(row, idxAccNo),
        bankAccountType: getCellStr_(row, idxAccType),
        ifscCode: getCellStr_(row, idxIfsc).toUpperCase()
      };
    } else {
      if (!profile.fullName) profile.fullName = getCellStr_(row, idxName);
      if (!profile.dealType) profile.dealType = getCellStr_(row, idxDealType);
      if (!profile.fixedRate && idxFixed >= 0) profile.fixedRate = parseNumber_(row[idxFixed]);
      if (!profile.commissionPct && rowComm > 0) profile.commissionPct = rowComm;
      if (!profile.channelName) profile.channelName = getCellStr_(row, idxChannelName);
      if (!profile.channelLink) profile.channelLink = getCellStr_(row, idxChannelLink);
      if (!profile.performanceChannel) profile.performanceChannel = getCellStr_(row, idxPerfChannel);
      if (!profile.mobile) profile.mobile = getCellStr_(row, idxMobile);
      if (!profile.telegramUsername) profile.telegramUsername = getCellStr_(row, idxTgUser);
      if (!profile.telegramMobile) profile.telegramMobile = getCellStr_(row, idxTgMobile);
      if (!profile.usesTelegram) profile.usesTelegram = getCellStr_(row, idxUsesTg);
      if (!profile.dob && idxDob >= 0) profile.dob = formatDateValue_(row[idxDob]);
      if (!profile.fatherName) profile.fatherName = getCellStr_(row, idxFather);
      if (!profile.address) profile.address = getCellStr_(row, idxAddress);
      if (!profile.state) profile.state = getCellStr_(row, idxState);
      if (!profile.panNumber) profile.panNumber = getCellStr_(row, idxPan).toUpperCase();
      if (!profile.gstNumber) profile.gstNumber = getCellStr_(row, idxGstin).toUpperCase();
      if (!profile.accountHolderName) profile.accountHolderName = getCellStr_(row, idxAccHolder);
      if (!profile.bankName) profile.bankName = getCellStr_(row, idxBankName);
      if (!profile.branchName) profile.branchName = getCellStr_(row, idxBranchName);
      if (!profile.accountNumber) profile.accountNumber = getCellStr_(row, idxAccNo);
      if (!profile.bankAccountType) profile.bankAccountType = getCellStr_(row, idxAccType);
      if (!profile.ifscCode) profile.ifscCode = getCellStr_(row, idxIfsc).toUpperCase();
    }

    var rowDealType = getCellStr_(row, idxDealType);
    if (isEligibleStatusAndDeal_(rowStatus, rowDealType)) {
      hasAnyActiveRow = true;
      if (rowCouponsRaw) {
        rowCouponsRaw.split(",").forEach(function(rawCode) {
          var code = String(rawCode || "").trim().toUpperCase();
          if (!code) return;
          couponsMap[code] = {
            coupon: code,
            commissionPct: rowComm > 0 ? rowComm : (profile.commissionPct || 0),
            status: rowStatus || "Active"
          };
        });
      }
    }
  }

  if (!profile) {
    return findCreatorInCouponData_(email);
  }

  var couponsList = Object.keys(couponsMap).map(function(k) {
    return couponsMap[k];
  });

  var rawDeal = String(profile.dealType || "").trim().toLowerCase().replace(/\s+/g, "");
  var creatorType = (rawDeal.indexOf("fixed") !== -1 && rawDeal.indexOf("commission") === -1) ? "fixed" : "commission";

  var resolvedProfile = {
    email: email,
    fullName: profile.fullName || email,
    isActive: hasAnyActiveRow,
    status: profile.status,
    dealType: profile.dealType,
    creatorType: creatorType,
    fixedRate: profile.fixedRate,
    commissionPct: profile.commissionPct,
    coupons: couponsList,
    channelName: profile.channelName,
    channelLink: profile.channelLink,
    performanceChannel: profile.performanceChannel,
    mobile: profile.mobile,
    telegramUsername: profile.telegramUsername,
    telegramMobile: profile.telegramMobile,
    usesTelegram: profile.usesTelegram || "",
    dob: profile.dob,
    fatherName: profile.fatherName,
    address: profile.address,
    state: profile.state,
    panNumber: profile.panNumber,
    gstNumber: profile.gstNumber,
    accountHolderName: profile.accountHolderName,
    bankName: profile.bankName,
    branchName: profile.branchName,
    accountNumber: profile.accountNumber,
    bankAccountType: profile.bankAccountType,
    ifscCode: profile.ifscCode
  };
  cachePutJson_(profCacheKey, resolvedProfile, CONFIG.PROFILE_CACHE_TTL_SECONDS);
  return resolvedProfile;
}

function buildCreatorPayload_(profile, activeCouponsOverride) {
  var allCoupons = profile.coupons.map(function(c) { return c.coupon; });
  var activeCoupons = activeCouponsOverride || profile.coupons
    .filter(function(c) { return String(c.status || "Active").toLowerCase() !== "inactive"; })
    .map(function(c) { return c.coupon; });

  return {
    email: profile.email,
    name: profile.fullName || profile.email,
    creatorType: profile.creatorType,
    fixedRate: profile.fixedRate,
    commissionPct: profile.commissionPct,
    channelName: profile.channelName,
    channelLink: profile.channelLink,
    performanceChannel: profile.performanceChannel,
    coupons: allCoupons,
    activeCoupons: activeCoupons,
    couponCode: activeCoupons.join(", ")
  };
}

function buildOnboardingDetails_(profile) {
  var couponStr = profile.coupons.map(function(c) { return c.coupon; }).join(", ");
  return {
    fullName: profile.fullName || "",
    dob: profile.dob || "",
    fatherName: profile.fatherName || "",
    mobile: profile.mobile || "",
    telegramUsername: profile.telegramUsername || "",
    telegramMobile: profile.telegramMobile || "",
    email: profile.email || "",
    couponCode: couponStr || "N/A",
    address: profile.address || "",
    state: profile.state || "",
    accountHolderName: profile.accountHolderName || "",
    bankName: profile.bankName || "",
    branchName: profile.branchName || "",
    accountNumber: profile.accountNumber || "",
    bankAccountType: profile.bankAccountType || "",
    ifscCode: profile.ifscCode || "",
    panNumber: profile.panNumber || "",
    gstNumber: profile.gstNumber || "",
    chequeUrl: "",
    panUrl: "",
    signedAgreementUrl: "",
    pendingChangeRequests: [],
    changeHistory: []
  };
}

/* ==========================================================================
   UTILITIES
   ========================================================================== */

function findCreatorInCouponData_(email) {
  var ss = getSpreadsheet_();
  var couponSheet = getSheetIgnoreCase_(ss, getCouponSheetName_()) || getSheetIgnoreCase_(ss, "Coupon Data");
  if (!couponSheet || couponSheet.getLastRow() <= 1) {
    return null;
  }

  var cpValues = couponSheet.getDataRange().getValues();
  var cpHeaders = cpValues[0].map(function(h) {
    return String(h || "").trim().toLowerCase();
  });

  var idxEmail = -1, idxName = -1, idxCode = -1, idxComm = -1;
  for (var c = 0; c < cpHeaders.length; c++) {
    var ch = cpHeaders[c];
    if (idxEmail === -1 && ch.indexOf("email") !== -1) idxEmail = c;
    else if (idxCode === -1 && (ch === "code" || ch === "coupon code" || ch === "coupon_code" || (ch.indexOf("coupon") !== -1 && ch.indexOf("discount") === -1))) idxCode = c;
    else if (idxName === -1 && ch.indexOf("name") !== -1) idxName = c;
    else if (idxComm === -1 && (ch.indexOf("commission") !== -1 || ch.indexOf("share") !== -1)) idxComm = c;
  }
  if (idxEmail < 0) return null;

  var idxStatus = 3;
  var idxDeal = 4;
  var found = null;
  var couponsMap = {};

  for (var r = 1; r < cpValues.length; r++) {
    var row = cpValues[r];
    if (!cellContainsEmail_(row[idxEmail], email)) continue;

    var status = String(row[idxStatus] || "").trim();
    var dealType = String(row[idxDeal] || "").trim();
    if (!isEligibleStatusAndDeal_(status, dealType)) continue;

    var pct = idxComm >= 0 ? normalizeCommissionPct_(row[idxComm]) : 0;
    if (!found) {
      found = {
        email: email,
        fullName: idxName >= 0 ? String(row[idxName] || "").trim() : email,
        status: status,
        dealType: dealType,
        commissionPct: pct
      };
    } else if (!found.commissionPct && pct > 0) {
      found.commissionPct = pct;
    }

    var code = idxCode >= 0 ? String(row[idxCode] || "").trim().toUpperCase() : "";
    if (code && code !== "N/A") {
      couponsMap[code] = {
        coupon: code,
        commissionPct: pct > 0 ? pct : (found.commissionPct || 0),
        status: status
      };
    }
  }

  if (!found) return null;

  return {
    email: email,
    fullName: found.fullName || email,
    isActive: true,
    status: found.status,
    dealType: found.dealType,
    creatorType: "commission",
    fixedRate: 0,
    commissionPct: found.commissionPct || 0,
    coupons: Object.keys(couponsMap).map(function(k) { return couponsMap[k]; }),
    channelName: "",
    channelLink: "",
    performanceChannel: "",
    mobile: "",
    telegramUsername: "",
    telegramMobile: "",
    dob: "",
    fatherName: "",
    address: "",
    state: "",
    panNumber: "",
    gstNumber: "",
    accountHolderName: "",
    bankName: "",
    branchName: "",
    accountNumber: "",
    bankAccountType: "",
    ifscCode: ""
  };
}

function isEligibleStatusAndDeal_(statusStr, dealTypeStr) {
  var st = String(statusStr || "").trim().toLowerCase();
  if (st !== "active") return false;
  var dt = String(dealTypeStr || "").trim().toLowerCase().replace(/\s+/g, "");
  return dt === "commission" || dt === "fixed+commission";
}

function debugEmailLookup(testEmail) {
  var ss = getSpreadsheet_();
  var targetTab = getCreatorsSheetName_();
  var sheet = getSheetIgnoreCase_(ss, targetTab);
  var allTabs = ss.getSheets().map(function(s) { return s.getName(); });

  var info = {
    spreadsheetName: ss.getName(),
    spreadsheetId: ss.getId(),
    requestedTab: targetTab,
    availableTabs: allTabs,
    sheetFound: Boolean(sheet),
    lastRow: sheet ? sheet.getLastRow() : 0,
    headers: [],
    idxEmail: -1,
    sampleEmails: [],
    matchedProfile: null
  };

  if (sheet && sheet.getLastRow() >= 1) {
    var vals = sheet.getDataRange().getValues();
    info.headers = vals[0];
    var normHdrs = vals[0].map(normalizeHeader_);
    var idxEmail = findHeaderIdx_(normHdrs, ["email", "creatoremail", "emailid", "mail", "emailaddress"]);
    if (idxEmail < 0) {
      for (var hc = 0; hc < normHdrs.length; hc++) {
        if (normHdrs[hc].indexOf("email") !== -1) {
          idxEmail = hc;
          break;
        }
      }
    }
    info.idxEmail = idxEmail;
    for (var r = 1; r < Math.min(vals.length, 6); r++) {
      info.sampleEmails.push(idxEmail >= 0 ? vals[r][idxEmail] : null);
    }
  }

  var em = normalizeEmail_(testEmail);
  if (em) {
    info.searchedEmail = em;
    info.matchedProfile = findCreatorProfile_(em);
  }

  Logger.log(JSON.stringify(info, null, 2));
  return info;
}

var _sheetConfigCache = null;

function setupConfigTab() {
  var ss = getSpreadsheet_();
  var configSheetName = CONFIG.CONFIG_SHEET_NAME || "Config";
  var existing = getSheetIgnoreCase_(ss, configSheetName);
  if (existing) {
    Logger.log('Sheet "' + configSheetName + '" already exists.');
    return { status: "success", message: 'Sheet "' + configSheetName + '" already exists.' };
  }

  var sheet = ss.insertSheet(configSheetName);
  var headers = ["Key", "Value", "Description"];
  var hdrRange = sheet.getRange(1, 1, 1, headers.length);
  hdrRange.setValues([headers]);
  hdrRange.setFontWeight("bold");
  hdrRange.setBackground("#1e293b");
  hdrRange.setFontColor("#ffffff");
  sheet.setFrozenRows(1);

  var defaults = [
    ["ENV_MODE", "production", "production | dev | maintenance"],
    ["DEV_MODE", "false", "true | false (legacy dev toggle)"],
    ["DEV_DEFAULT_OTP", "", "Optional fixed OTP for dev/maintenance mode"],
    ["ADMIN_EMAILS", "", "Comma-separated admin email(s) allowed to log in and use ADMIN_REDIRECT_EMAIL in prod/maint/dev"],
    ["MAINTENANCE_ALLOWED_EMAILS", "", "Comma-separated email(s) allowed during maintenance mode"],
    ["ADMIN_REDIRECT_EMAIL", "", "Optional creator email to view when an allowed admin logs in during maintenance/dev mode"],
    ["MAINTENANCE_MESSAGE", "The Creator Dashboard is currently under maintenance. Please try again later.", "Custom message shown to blocked users during maintenance"],
    ["OTP_SENDER_EMAIL", "", "Verified Gmail alias for OTP From address"],
    ["CREATORS_SHEET_NAME", CONFIG.CREATORS_SHEET_NAME, "Tab name for Creators"],
    ["COUPON_SHEET_NAME", CONFIG.COUPON_SHEET_NAME, "Tab name for CouponData"],
    ["REVENUE_SHEET_NAME", CONFIG.REVENUE_SHEET_NAME, "Tab name for Revenue"],
    ["ACTIVITY_LOG_SHEET_NAME", CONFIG.ACTIVITY_LOG_SHEET_NAME, "Tab name for ActivityLogs"],
    ["AUDIT_LOG_SPREADSHEET_ID", "", "Optional separate Spreadsheet ID for ActivityLogs"]
  ];
  sheet.getRange(2, 1, defaults.length, 3).setValues(defaults);
  sheet.autoResizeColumn(1);
  sheet.autoResizeColumn(2);
  sheet.autoResizeColumn(3);

  Logger.log('Created "' + configSheetName + '" tab with ' + defaults.length + ' settings.');
  return { status: "success", message: 'Created "' + configSheetName + '" tab.' };
}

function getCacheVersion_() {
  try {
    var cache = CacheService.getScriptCache();
    var ver = cache.get("portal_cache_ver");
    if (!ver) {
      ver = "1";
      cache.put("portal_cache_ver", ver, 21600);
    }
    return ver;
  } catch (e) {
    return "1";
  }
}

function bumpPortalCacheVersion_() {
  _sheetConfigCache = null;
  try {
    CacheService.getScriptCache().put("portal_cache_ver", String(new Date().getTime()), 21600);
  } catch (e) {}
}

function clearAllPortalCache() {
  bumpPortalCacheVersion_();
  Logger.log("Cleared portal server cache.");
  return { status: "success", message: "Portal server cache cleared." };
}

function onEdit(e) {
  try {
    var sheetName = e && e.range && e.range.getSheet ? String(e.range.getSheet().getName() || "").toLowerCase() : "";
    if (sheetName && (sheetName.indexOf("activitylog") !== -1 || sheetName.indexOf("errorlog") !== -1 || sheetName.indexOf("session") !== -1)) {
      return;
    }
    bumpPortalCacheVersion_();
  } catch (err) {}
}

function cachePutJson_(key, obj, ttlSeconds) {
  try {
    var cache = CacheService.getScriptCache();
    var raw = JSON.stringify(obj);
    var chunkSize = 90000;
    if (raw.length <= chunkSize) {
      cache.put(key, raw, ttlSeconds);
      return;
    }
    var count = Math.ceil(raw.length / chunkSize);
    var batch = {};
    batch[key] = JSON.stringify({ __chunked: count });
    for (var i = 0; i < count; i++) {
      batch[key + ":c" + i] = raw.slice(i * chunkSize, (i + 1) * chunkSize);
    }
    cache.putAll(batch, ttlSeconds);
  } catch (e) {
    Logger.log("cachePutJson_ warning for " + key + ": " + e);
  }
}

function cacheGetJson_(key) {
  try {
    var cache = CacheService.getScriptCache();
    var raw = cache.get(key);
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    if (parsed && parsed.__chunked && parsed.__chunked > 0) {
      var chunkKeys = [];
      for (var i = 0; i < parsed.__chunked; i++) {
        chunkKeys.push(key + ":c" + i);
      }
      var chunks = cache.getAll(chunkKeys);
      var combined = "";
      for (var j = 0; j < chunkKeys.length; j++) {
        if (!chunks[chunkKeys[j]]) return null;
        combined += chunks[chunkKeys[j]];
      }
      return JSON.parse(combined);
    }
    return parsed;
  } catch (e) {
    return null;
  }
}

function getSheetConfigMap_(skipCache) {
  if (!skipCache && _sheetConfigCache !== null) {
    return _sheetConfigCache;
  }

  var cfgCacheKey = "v" + getCacheVersion_() + ":config_map";
  if (!skipCache) {
    var cachedMap = cacheGetJson_(cfgCacheKey);
    if (cachedMap && typeof cachedMap === "object") {
      _sheetConfigCache = cachedMap;
      return _sheetConfigCache;
    }
  }

  var map = {};
  try {
    var ss = getSpreadsheet_();
    var sheet = getSheetIgnoreCase_(ss, CONFIG.CONFIG_SHEET_NAME || "Config");
    if (sheet && sheet.getLastRow() >= 2) {
      var values = sheet.getDataRange().getValues();
      for (var r = 1; r < values.length; r++) {
        var k = String(values[r][0] || "").trim();
        if (!k) continue;
        map[k] = String(values[r][1] === null || values[r][1] === undefined ? "" : values[r][1]).trim();
      }
    }
  } catch (e) {
    Logger.log("getSheetConfigMap_ warning: " + e);
  }
  _sheetConfigCache = map;
  cachePutJson_(cfgCacheKey, map, CONFIG.PROFILE_CACHE_TTL_SECONDS);
  return _sheetConfigCache;
}

function debugEnvConfig() {
  _sheetConfigCache = null;
  var sheetMap = getSheetConfigMap_(true);
  var sp = PropertiesService.getScriptProperties();
  var info = {
    envModeResolved: getProp_("ENV_MODE"),
    envModeInConfigSheet: sheetMap.ENV_MODE || "(missing/blank)",
    envModeInScriptProps: sp.getProperty("ENV_MODE") || "(missing/blank)",
    devModeInConfigSheet: sheetMap.DEV_MODE || "(missing/blank)",
    devModeInScriptProps: sp.getProperty("DEV_MODE") || "(missing/blank)",
    isDevMode: isDevMode_(),
    isMaintenanceMode: isMaintenanceMode_(),
    adminEmails: getProp_("ADMIN_EMAILS"),
    maintenanceAllowed: getProp_("MAINTENANCE_ALLOWED_EMAILS"),
    adminRedirectEmail: getProp_("ADMIN_REDIRECT_EMAIL")
  };
  Logger.log(JSON.stringify(info, null, 2));
  return info;
}

function getProp_(key) {
  var cleanKey = String(key || "").trim();
  if (!cleanKey) return "";

  // SPREADSHEET_ID must be resolved without reading the sheet to avoid recursion
  if (cleanKey !== "SPREADSHEET_ID") {
    var sheetMap = getSheetConfigMap_();
    if (Object.prototype.hasOwnProperty.call(sheetMap, cleanKey) && sheetMap[cleanKey] !== "") {
      return sheetMap[cleanKey];
    }
  }

  try {
    return String(PropertiesService.getScriptProperties().getProperty(cleanKey) || "").trim();
  } catch (e) {
    return "";
  }
}

function getCreatorsSheetName_() {
  return getProp_("CREATORS_SHEET_NAME") || CONFIG.CREATORS_SHEET_NAME;
}

function getCouponSheetName_() {
  return getProp_("COUPON_SHEET_NAME") || CONFIG.COUPON_SHEET_NAME;
}

function getTransactionsSheetName_() {
  return getProp_("TRANSACTIONS_SHEET_NAME") || getProp_("REVENUE_SHEET_NAME") || CONFIG.REVENUE_SHEET_NAME;
}

function getSpreadsheet_() {
  var id = String(CONFIG.SPREADSHEET_ID || "").trim() || getProp_("SPREADSHEET_ID");
  if (id) {
    return SpreadsheetApp.openById(id);
  }
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) {
    throw new Error(
      "Spreadsheet not found. Set SPREADSHEET_ID in Apps Script Properties (or CONFIG.SPREADSHEET_ID in Code.gs) to your Google Sheet ID."
    );
  }
  return active;
}

function getSheetIgnoreCase_(ss, targetName) {
  var cleanTarget = String(targetName || "").trim();
  if (!cleanTarget) return null;
  var exact = ss.getSheetByName(cleanTarget);
  if (exact) return exact;
  var low = cleanTarget.toLowerCase();
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (String(sheets[i].getName() || "").trim().toLowerCase() === low) {
      return sheets[i];
    }
  }
  return null;
}

function normalizeEmail_(email) {
  var s = String(email || "").replace(/\u00A0/g, " ").trim().toLowerCase();
  if (!s || s.indexOf("@") === -1) return "";
  return s;
}

function cellContainsEmail_(cellValue, targetEmail) {
  var raw = String(cellValue || "").replace(/\u00A0/g, " ").trim().toLowerCase();
  if (!raw || raw.indexOf("@") === -1) return false;
  var parts = raw.split(/[,\s;]+/);
  for (var i = 0; i < parts.length; i++) {
    if (parts[i].trim() === targetEmail) return true;
  }
  return false;
}

function normalizeHeader_(h) {
  return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function findHeaderIdx_(headers, candidates) {
  for (var i = 0; i < candidates.length; i++) {
    var idx = headers.indexOf(candidates[i]);
    if (idx !== -1) return idx;
  }
  return -1;
}

function getCellStr_(row, idx) {
  if (idx < 0 || idx >= row.length) return "";
  var val = row[idx];
  return val === null || val === undefined ? "" : String(val).trim();
}

function parseNumber_(val) {
  if (typeof val === "number") return isNaN(val) ? 0 : val;
  var cleaned = String(val || "").replace(/[^0-9.-]/g, "");
  var n = parseFloat(cleaned);
  return isNaN(n) ? 0 : n;
}

function normalizeCommissionPct_(val) {
  var raw = String(val || "").trim();
  if (!raw) return 0;
  var n = parseNumber_(raw);
  // Google Sheets percentage-formatted cells (e.g. 15% stored as 0.15)
  if (n > 0 && n < 1 && raw.indexOf("%") === -1) {
    return n * 100;
  }
  return n;
}

function formatDateValue_(val) {
  if (!val) return "";
  if (Object.prototype.toString.call(val) === "[object Date]" && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), "yyyy-MM-dd");
  }
  var str = String(val).trim();
  var parsed = new Date(str);
  if (!isNaN(parsed.getTime()) && /^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  return str;
}

function round2_(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function escapeHtml_(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
