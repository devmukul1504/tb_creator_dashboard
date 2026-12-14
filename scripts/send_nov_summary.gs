/**
 * November (1 Nov - 30 Nov) Submission Summary Emailer
 * ====================================================
 * Standalone Google Apps Script helper.
 * Joins Submissions (by Coupon Code) with Creators/CouponData (for Email & Name),
 * filters entries from 2026-11-01 to 2026-11-30, and prepares/previews per-influencer
 * summary emails.
 *
 * SAFETY DEFAULT:
 *   DRY_RUN is true by default and CONFIRM_LIVE_SEND is blank.
 *   NO emails will be sent until you explicitly set:
 *     DRY_RUN: false
 *     CONFIRM_LIVE_SEND: "YES_SEND_EMAILS"
 */

var NOV_SUMMARY_CONFIG = {
  // Leave "" if this script is bound to the Submissions spreadsheet
  SUBMISSIONS_SPREADSHEET_ID: "",
  // Defaults to "Submissions" (matches Code.gs); falls back to first sheet if not found
  SUBMISSIONS_SHEET_NAME: "Submissions",

  // Leave "" if CouponData is in the same spreadsheet; otherwise paste its Sheet ID
  CREATORS_SPREADSHEET_ID: "",
  COUPON_SHEET_NAME: "CouponData",

  // Date range (inclusive)
  START_DATE: "2026-11-01",
  END_DATE: "2026-11-30",
  // "videoDate" = Column 7 (Video/Post Date) | "timestamp" = Column 1 (Submission Timestamp)
  DATE_FILTER_MODE: "videoDate",

  // STRICT SAFETY LOCKS — keep DRY_RUN: true to prevent sending any emails
  DRY_RUN: true,
  CONFIRM_LIVE_SEND: "",

  // Preview & audit tabs
  PREVIEW_SHEET_NAME: "NovSummaryPreview",
  SKIPPED_SHEET_NAME: "NovSummarySkipped",
  LOG_SHEET_NAME: "NovSummarySentLog",

  // Email options (used only when DRY_RUN === false && CONFIRM_LIVE_SEND === "YES_SEND_EMAILS")
  SENDER_NAME: "Testbook Creator Portal",
  SENDER_EMAIL: "", // Optional verified Gmail "Send mail as" alias
  EMAIL_SUBJECT: "Your November (1 Nov - 30 Nov) Content Submission Summary - Testbook",

  // Rate limiting & batch sleep
  PER_EMAIL_SLEEP_MS: 1000,   // 1 second pause after each email sent
  BATCH_SIZE: 25,             // Pause longer after every 25 emails sent
  BATCH_SLEEP_MS: 30000,      // 30 second pause every 25 emails
  MAX_RUNTIME_MS: 300000      // 5 minute safety stop (Apps Script max is 6 mins)
};

/**
 * Adds a custom "Nov Summary Mailer" menu in the Google Sheet toolbar.
 */
function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu("Nov Summary Mailer")
      .addItem("1. Preview / Refresh Sheet (Dry Run)", "previewNovSummaries")
      .addItem("2. Send Emails for PENDING Rows Only", "sendPendingFromPreview")
      .addToUi();
  } catch (e) {}
}

/**
 * Always runs in Dry-Run mode (guaranteed ZERO emails sent).
 * Writes a preview report to the "NovSummaryPreview" tab and logs summary counts.
 */
function previewNovSummaries() {
  return runNovSummaryMailer_(true);
}

/**
 * Processes ONLY rows in "NovSummaryPreview" whose Status column is marked "PENDING".
 * Shows a confirmation prompt in Google Sheets before sending.
 */
function sendPendingFromPreview() {
  var subSs = openSpreadsheet_(NOV_SUMMARY_CONFIG.SUBMISSIONS_SPREADSHEET_ID);
  var previewSheet = subSs.getSheetByName(NOV_SUMMARY_CONFIG.PREVIEW_SHEET_NAME);
  if (!previewSheet || previewSheet.getLastRow() <= 1) {
    Logger.log("NovSummaryPreview tab is empty. Run Preview first.");
    return { status: "empty", sent: 0 };
  }

  var pValues = previewSheet.getDataRange().getValues();
  var pHeaders = pValues[0].map(function (h) {
    return String(h || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  });
  var idxEmail = findColOrDefault_(pHeaders, ["email"], 0);
  var idxName = findColOrDefault_(pHeaders, ["creatorname", "name"], 1);
  var idxCoupons = findColOrDefault_(pHeaders, ["coupons", "coupon"], 2);
  var idxStatus = findColOrDefault_(pHeaders, ["status"], 7);

  var pendingRows = [];
  for (var r = 1; r < pValues.length; r++) {
    var rowStatus = String(pValues[r][idxStatus] || "").replace(/\u00A0/g, " ").trim().toUpperCase();
    var rowEmail = String(pValues[r][idxEmail] || "").replace(/\u00A0/g, " ").trim().toLowerCase();
    var rowName = String(pValues[r][idxName] || "").trim();
    var rowCoupons = String(pValues[r][idxCoupons] || "").trim().toUpperCase()
      .split(",").map(function (c) { return c.trim(); }).filter(Boolean);
    if (rowStatus === "PENDING" && rowEmail && rowEmail.indexOf("@") !== -1) {
      pendingRows.push({ sheetRow: r + 1, email: rowEmail, name: rowName || rowEmail, coupons: rowCoupons });
    }
  }

  if (pendingRows.length === 0) {
    try {
      SpreadsheetApp.getUi().alert('No rows marked "PENDING" found in ' + NOV_SUMMARY_CONFIG.PREVIEW_SHEET_NAME + '.');
    } catch (e) {}
    return { status: "no_pending", pendingCount: 0, sent: 0 };
  }

  try {
    var ui = SpreadsheetApp.getUi();
    var resp = ui.alert(
      "Confirm Send (PENDING Rows Only)",
      "Send November summary emails to " + pendingRows.length + ' influencer(s) marked "PENDING"?',
      ui.ButtonSet.YES_NO
    );
    if (resp !== ui.Button.YES) {
      return { status: "cancelled", pendingCount: pendingRows.length, sent: 0 };
    }
  } catch (e) {}

  var collected = collectNovSummaries_();
  if (!collected || collected.status === "empty") {
    return { status: "empty", pendingCount: pendingRows.length, sent: 0 };
  }

  var sentCount = 0;
  var skippedMissing = 0;
  var startTimeMs = new Date().getTime();
  for (var i = 0; i < pendingRows.length; i++) {
    if (new Date().getTime() - startTimeMs >= NOV_SUMMARY_CONFIG.MAX_RUNTIME_MS) {
      Logger.log("Reached 5-minute safety limit. Re-run to continue remaining PENDING rows.");
      break;
    }
    var target = pendingRows[i];
    var group = collected.groupedByEmail[target.email];
    if ((!group || !group.items || group.items.length === 0) && target.coupons && target.coupons.length > 0 && collected.groupedByCoupon) {
      var fallbackItems = [];
      var fallbackCoupons = {};
      target.coupons.forEach(function (cp) {
        var cpItems = collected.groupedByCoupon[cp] || [];
        cpItems.forEach(function (it) {
          fallbackCoupons[cp] = true;
          fallbackItems.push(it);
        });
      });
      if (fallbackItems.length > 0) {
        group = { email: target.email, name: target.name, coupons: fallbackCoupons, items: fallbackItems };
      }
    }
    if (!group || !group.items || group.items.length === 0) {
      previewSheet.getRange(target.sheetRow, idxStatus + 1).setValue("SKIPPED (No Nov rows)");
      skippedMissing++;
      continue;
    }

    if (MailApp.getRemainingDailyQuota() <= 0) {
      Logger.log("Daily email quota exhausted. Stopping safely at pending row " + target.sheetRow);
      break;
    }

    group.items.sort(function (a, b) {
      return a.videoDate.localeCompare(b.videoDate);
    });
    var couponList = Object.keys(group.coupons).sort().join(", ");
    var htmlBody = buildNovSummaryHtml_(group.name, group.items);

    try {
      sendSummaryEmail_(target.email, NOV_SUMMARY_CONFIG.EMAIL_SUBJECT, htmlBody);
      var ts = Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd HH:mm:ss");
      previewSheet.getRange(target.sheetRow, idxStatus + 1).setValue("SENT (" + ts + ")");
      appendSentLog_(subSs, target.email, group.name, couponList, group.items.length);
      sentCount++;
      if (!throttleAfterSend_(sentCount, startTimeMs, i < pendingRows.length - 1)) {
        break;
      }
    } catch (sendErr) {
      previewSheet.getRange(target.sheetRow, idxStatus + 1).setValue("ERROR: " + String(sendErr).slice(0, 120));
    }
  }

  var result = {
    status: "success",
    pendingFound: pendingRows.length,
    sent: sentCount,
    skippedNoData: skippedMissing
  };
  Logger.log(JSON.stringify(result, null, 2));
  return result;
}

/**
 * Main entry point. Still refuses to send any email unless BOTH:
 *   NOV_SUMMARY_CONFIG.DRY_RUN === false
 *   AND NOV_SUMMARY_CONFIG.CONFIRM_LIVE_SEND === "YES_SEND_EMAILS"
 */
function sendNovSummaries() {
  var allowLiveSend =
    NOV_SUMMARY_CONFIG.DRY_RUN === false &&
    NOV_SUMMARY_CONFIG.CONFIRM_LIVE_SEND === "YES_SEND_EMAILS";

  return runNovSummaryMailer_(!allowLiveSend);
}

function collectNovSummaries_() {
  var subSs = openSpreadsheet_(NOV_SUMMARY_CONFIG.SUBMISSIONS_SPREADSHEET_ID);
  var creSs = NOV_SUMMARY_CONFIG.CREATORS_SPREADSHEET_ID
    ? openSpreadsheet_(NOV_SUMMARY_CONFIG.CREATORS_SPREADSHEET_ID)
    : subSs;

  var subSheet = (NOV_SUMMARY_CONFIG.SUBMISSIONS_SHEET_NAME && subSs.getSheetByName(NOV_SUMMARY_CONFIG.SUBMISSIONS_SHEET_NAME)) ||
                 subSs.getSheetByName("Submissions") ||
                 subSs.getSheets()[0];

  if (!subSheet || subSheet.getLastRow() <= 1) {
    return { status: "empty", subSs: subSs, subSheet: subSheet, groupedByEmail: {}, groupedByCoupon: {}, unmatchedCoupons: {}, skippedRows: [], inDateRangeRows: 0, matchedRows: 0, skippedBadDate: 0, skippedMissingCoupon: 0, skippedUnmatchedCoupon: 0 };
  }

  var couponMap = buildCouponToCreatorMap_(creSs);
  var subValues = subSheet.getDataRange().getValues();
  var subHeaders = subValues[0].map(function (h) {
    return String(h || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  });
  var colIdx = {
    ts: findColOrDefault_(subHeaders, ["timestamp", "submittedat", "createdat"], 0),
    id: findColOrDefault_(subHeaders, ["submissionid", "id"], 1),
    coupon: findColOrDefault_(subHeaders, ["couponcode", "coupon", "code"], 2),
    product: findColOrDefault_(subHeaders, ["producttype", "product"], 3),
    type: findColOrDefault_(subHeaders, ["contenttype", "type"], 4),
    duration: findColOrDefault_(subHeaders, ["duration"], 5),
    videoDate: findColOrDefault_(subHeaders, ["videopostdate", "videodate", "postdate", "contentdate", "publishdate"], 6),
    link: findColOrDefault_(subHeaders, ["contentlink", "link", "url"], 7),
    drive: findColOrDefault_(subHeaders, ["uploadedfilelink", "drivelink", "drivefilelink", "filelink"], 8),
    status: findColOrDefault_(subHeaders, ["status"], 9)
  };
  var sheetTz = (subSs.getSpreadsheetTimeZone && subSs.getSpreadsheetTimeZone()) || "Asia/Kolkata";

  var groupedByEmail = {};
  var groupedByCoupon = {};
  var unmatchedCoupons = {};
  var skippedRows = [];
  var inDateRangeRows = 0;
  var matchedRows = 0;
  var skippedBadDate = 0;
  var skippedMissingCoupon = 0;
  var skippedUnmatchedCoupon = 0;

  for (var r = 1; r < subValues.length; r++) {
    var row = subValues[r];
    var subId = String(row[colIdx.id] || "").trim();
    var rawDate = NOV_SUMMARY_CONFIG.DATE_FILTER_MODE === "timestamp" ? row[colIdx.ts] : row[colIdx.videoDate];
    var isoDate = formatIsoDate_(rawDate, sheetTz);
    if (!isoDate) {
      if (rawDate || subId || row[colIdx.coupon]) {
        skippedBadDate++;
        skippedRows.push([r + 1, subId, String(rawDate || ""), "", String(row[colIdx.coupon] || "").trim(), "UNPARSEABLE_DATE"]);
      }
      continue;
    }
    if (isoDate < NOV_SUMMARY_CONFIG.START_DATE || isoDate > NOV_SUMMARY_CONFIG.END_DATE) {
      continue;
    }

    inDateRangeRows++;
    var coupon = String(row[colIdx.coupon] || "").trim().toUpperCase();
    if (!coupon) {
      skippedMissingCoupon++;
      skippedRows.push([r + 1, subId, String(rawDate || ""), isoDate, "", "MISSING_COUPON"]);
      continue;
    }

    var itemObj = {
      submittedAt: formatIsoDateTime_(row[colIdx.ts], sheetTz),
      submissionId: subId,
      coupon: coupon,
      productType: String(row[colIdx.product] || "").trim(),
      contentType: String(row[colIdx.type] || "").trim(),
      duration: String(row[colIdx.duration] || "").trim().replace(/^'/, ""),
      videoDate: formatIsoDate_(row[colIdx.videoDate], sheetTz) || isoDate,
      contentLink: String(row[colIdx.link] || "").trim(),
      driveLinks: String(row[colIdx.drive] || "").trim(),
      status: String(row[colIdx.status] || "Submitted").trim()
    };

    if (!groupedByCoupon[coupon]) groupedByCoupon[coupon] = [];
    groupedByCoupon[coupon].push(itemObj);

    var creator = couponMap[coupon] || couponMap[coupon.replace(/\s+/g, "")];
    if (!creator || !creator.email) {
      skippedUnmatchedCoupon++;
      unmatchedCoupons[coupon] = (unmatchedCoupons[coupon] || 0) + 1;
      skippedRows.push([r + 1, subId, String(rawDate || ""), isoDate, coupon, "NOT_IN_COUPONDATA_OR_NO_EMAIL"]);
      continue;
    }

    matchedRows++;
    if (!groupedByEmail[creator.email]) {
      groupedByEmail[creator.email] = {
        email: creator.email,
        name: creator.name || creator.email,
        coupons: {},
        items: []
      };
    }
    groupedByEmail[creator.email].coupons[coupon] = true;
    groupedByEmail[creator.email].items.push(itemObj);
  }

  return {
    status: "ok",
    subSs: subSs,
    subSheet: subSheet,
    groupedByEmail: groupedByEmail,
    groupedByCoupon: groupedByCoupon,
    unmatchedCoupons: unmatchedCoupons,
    skippedRows: skippedRows,
    inDateRangeRows: inDateRangeRows,
    matchedRows: matchedRows,
    skippedBadDate: skippedBadDate,
    skippedMissingCoupon: skippedMissingCoupon,
    skippedUnmatchedCoupon: skippedUnmatchedCoupon
  };
}

function runNovSummaryMailer_(isDryRun) {
  var collected = collectNovSummaries_();
  if (collected.status === "empty") {
    Logger.log("No submission rows found.");
    return { status: "empty", dryRun: isDryRun, influencers: 0, sent: 0 };
  }

  var subSs = collected.subSs;
  var subSheet = collected.subSheet;
  var groupedByEmail = collected.groupedByEmail;
  var unmatchedCoupons = collected.unmatchedCoupons;
  var skippedRows = collected.skippedRows;
  var inDateRangeRows = collected.inDateRangeRows;
  var matchedRows = collected.matchedRows;
  var skippedBadDate = collected.skippedBadDate;
  var skippedMissingCoupon = collected.skippedMissingCoupon;
  var skippedUnmatchedCoupon = collected.skippedUnmatchedCoupon;

  var emails = Object.keys(groupedByEmail).sort();
  var sentSet = isDryRun ? {} : loadAlreadySentSet_(subSs);
  var previewRows = [];
  var sentCount = 0;
  var startTimeMs = new Date().getTime();

  for (var i = 0; i < emails.length; i++) {
    if (!isDryRun && (new Date().getTime() - startTimeMs >= NOV_SUMMARY_CONFIG.MAX_RUNTIME_MS)) {
      Logger.log("Reached 5-minute safety limit. Re-run to continue remaining unsent creators.");
      break;
    }
    var em = emails[i];
    var group = groupedByEmail[em];
    group.items.sort(function (a, b) {
      return a.videoDate.localeCompare(b.videoDate);
    });

    var couponCounts = {};
    var typeCounts = {};
    group.items.forEach(function (x) {
      couponCounts[x.coupon] = (couponCounts[x.coupon] || 0) + 1;
      var ct = x.contentType || "Unspecified";
      typeCounts[ct] = (typeCounts[ct] || 0) + 1;
    });
    var couponList = Object.keys(couponCounts).sort().join(", ");
    var couponBreakdownText = Object.keys(couponCounts).sort().map(function (c) {
      return c + ": " + couponCounts[c];
    }).join(", ");
    var contentTypeBreakdownText = Object.keys(typeCounts).sort().map(function (t) {
      return t + ": " + typeCounts[t];
    }).join(", ");
    var htmlBody = buildNovSummaryHtml_(group.name, group.items);

    if (isDryRun) {
      previewRows.push([
        em,
        group.name,
        couponList,
        couponBreakdownText,
        contentTypeBreakdownText,
        group.items.length,
        group.items.map(function (x) { return x.submissionId; }).join(", "),
        "DRY_RUN (Not Sent)",
        NOV_SUMMARY_CONFIG.EMAIL_SUBJECT
      ]);
      continue;
    }

    if (sentSet[em]) {
      previewRows.push([em, group.name, couponList, couponBreakdownText, contentTypeBreakdownText, group.items.length, "", "SKIPPED (Already Sent)", ""]);
      continue;
    }

    if (MailApp.getRemainingDailyQuota() <= 0) {
      Logger.log("Daily email quota exhausted. Stopping safely at index " + i);
      break;
    }

    sendSummaryEmail_(em, NOV_SUMMARY_CONFIG.EMAIL_SUBJECT, htmlBody);
    appendSentLog_(subSs, em, group.name, couponList, group.items.length);
    sentCount++;
    previewRows.push([em, group.name, couponList, couponBreakdownText, contentTypeBreakdownText, group.items.length, "", "SENT", NOV_SUMMARY_CONFIG.EMAIL_SUBJECT]);
    if (!throttleAfterSend_(sentCount, startTimeMs, i < emails.length - 1)) {
      break;
    }
  }

  writePreviewSheet_(subSs, previewRows);
  writeSkippedSheet_(subSs, skippedRows);

  var overallTypeCounts = {};
  emails.forEach(function (em) {
    groupedByEmail[em].items.forEach(function (x) {
      var ct = x.contentType || "Unspecified";
      overallTypeCounts[ct] = (overallTypeCounts[ct] || 0) + 1;
    });
  });

  var summary = {
    status: "success",
    dryRun: isDryRun,
    submissionsSheetUsed: subSheet.getName ? subSheet.getName() : "",
    dateRange: NOV_SUMMARY_CONFIG.START_DATE + " to " + NOV_SUMMARY_CONFIG.END_DATE,
    inDateRangeRows: inDateRangeRows,
    matchedSubmissionRows: matchedRows,
    contentTypeTotals: overallTypeCounts,
    skippedBadDate: skippedBadDate,
    skippedMissingCoupon: skippedMissingCoupon,
    skippedUnmatchedCoupon: skippedUnmatchedCoupon,
    influencersMatched: emails.length,
    emailsSent: sentCount,
    unmatchedCoupons: unmatchedCoupons
  };
  Logger.log(JSON.stringify(summary, null, 2));
  return summary;
}

function throttleAfterSend_(sentCount, startTimeMs, hasMore) {
  if (!hasMore) return true;
  var elapsed = new Date().getTime() - startTimeMs;
  if (elapsed >= NOV_SUMMARY_CONFIG.MAX_RUNTIME_MS) return false;

  if (NOV_SUMMARY_CONFIG.BATCH_SIZE > 0 && sentCount % NOV_SUMMARY_CONFIG.BATCH_SIZE === 0) {
    var batchWait = Math.min(NOV_SUMMARY_CONFIG.BATCH_SLEEP_MS, Math.max(0, NOV_SUMMARY_CONFIG.MAX_RUNTIME_MS - elapsed));
    if (batchWait > 0) {
      Logger.log("Batch of " + NOV_SUMMARY_CONFIG.BATCH_SIZE + " emails sent. Sleeping " + (batchWait / 1000) + "s...");
      Utilities.sleep(batchWait);
    }
  } else if (NOV_SUMMARY_CONFIG.PER_EMAIL_SLEEP_MS > 0) {
    Utilities.sleep(NOV_SUMMARY_CONFIG.PER_EMAIL_SLEEP_MS);
  }
  return (new Date().getTime() - startTimeMs) < NOV_SUMMARY_CONFIG.MAX_RUNTIME_MS;
}

function sendSummaryEmail_(toEmail, subject, htmlBody) {
  var senderEmail = String(NOV_SUMMARY_CONFIG.SENDER_EMAIL || "").trim();
  if (senderEmail) {
    GmailApp.sendEmail(toEmail, subject, "Please view this email in an HTML-capable client.", {
      htmlBody: htmlBody,
      name: NOV_SUMMARY_CONFIG.SENDER_NAME,
      from: senderEmail
    });
    return;
  }
  MailApp.sendEmail({
    to: toEmail,
    subject: subject,
    htmlBody: htmlBody,
    name: NOV_SUMMARY_CONFIG.SENDER_NAME
  });
}

function buildCouponToCreatorMap_(ss) {
  var map = {};
  var sheet = ss.getSheetByName(NOV_SUMMARY_CONFIG.COUPON_SHEET_NAME) ||
              ss.getSheetByName("Coupon Data");
  if (!sheet || sheet.getLastRow() <= 1) return map;

  var values = sheet.getDataRange().getValues();
  var headers = values[0].map(function (h) {
    return String(h || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  });

  var idxEmail = findCol_(headers, ["email", "creatoremail", "emailid", "mail", "emailaddress"]);
  var idxName = findCol_(headers, ["creatorname", "fullname", "name", "influencername"]);
  var idxCoupons = findCol_(headers, ["couponcode", "couponcodes", "code", "coupons", "coupon"]);

  if (idxEmail < 0 || idxCoupons < 0) return map;

  for (var r = 1; r < values.length; r++) {
    var rawEmail = String(values[r][idxEmail] || "").trim().toLowerCase();
    if (!rawEmail || rawEmail.indexOf("@") === -1) continue;
    var name = idxName >= 0 ? String(values[r][idxName] || "").trim() : "";
    var rawCoupons = String(values[r][idxCoupons] || "").trim();
    if (!rawCoupons) continue;

    rawCoupons.split(",").forEach(function (part) {
      var code = String(part || "").trim().toUpperCase();
      if (code && code !== "N/A" && !map[code]) {
        map[code] = { email: rawEmail, name: name || rawEmail };
      }
    });
  }
  return map;
}

function buildNovSummaryHtml_(creatorName, items) {
  var byCoupon = {};
  items.forEach(function (item) {
    if (!byCoupon[item.coupon]) {
      byCoupon[item.coupon] = { coupon: item.coupon, items: [], passCount: 0, superCount: 0, types: {} };
    }
    var g = byCoupon[item.coupon];
    g.items.push(item);
    var prod = String(item.productType || "").toLowerCase();
    if (prod === "pass") g.passCount++;
    else if (prod === "super") g.superCount++;
    if (item.contentType) {
      g.types[item.contentType] = (g.types[item.contentType] || 0) + 1;
    }
  });

  var couponKeys = Object.keys(byCoupon).sort();
  var breakdownRowsHtml = couponKeys.map(function (cp) {
    var g = byCoupon[cp];
    var typesSummary = Object.keys(g.types).sort().map(function (t) {
      return esc_(t) + " (" + g.types[t] + ")";
    }).join(", ") || "-";
    return (
      '<tr style="border-bottom:1px solid #e2e8f0;">' +
        '<td style="padding:8px 10px;font-size:13px;font-weight:700;color:#0f172a;">' + esc_(cp) + '</td>' +
        '<td style="padding:8px 10px;font-size:13px;font-weight:700;">' + g.items.length + '</td>' +
        '<td style="padding:8px 10px;font-size:13px;">' + g.passCount + '</td>' +
        '<td style="padding:8px 10px;font-size:13px;">' + g.superCount + '</td>' +
        '<td style="padding:8px 10px;font-size:12.5px;color:#475569;">' + typesSummary + '</td>' +
      '</tr>'
    );
  }).join("");

  var couponSectionsHtml = couponKeys.map(function (cp) {
    var g = byCoupon[cp];
    var rowsHtml = g.items.map(function (item, idx) {
      var linkCell = item.contentLink
        ? '<a href="' + esc_(item.contentLink) + '" style="color:#008c99;">View Link</a>'
        : (item.driveLinks ? '<a href="' + esc_(item.driveLinks.split("\n")[0]) + '" style="color:#008c99;">Drive File</a>' : "-");
      return (
        '<tr style="border-bottom:1px solid #e2e8f0;">' +
          '<td style="padding:8px 10px;font-size:13px;">' + (idx + 1) + '</td>' +
          '<td style="padding:8px 10px;font-size:13px;">' + esc_(item.videoDate) + '</td>' +
          '<td style="padding:8px 10px;font-size:13px;">' + esc_(item.productType) + '</td>' +
          '<td style="padding:8px 10px;font-size:13px;">' + esc_(item.contentType) + '</td>' +
          '<td style="padding:8px 10px;font-size:13px;">' + esc_(item.duration || "-") + '</td>' +
          '<td style="padding:8px 10px;font-size:13px;">' + linkCell + '</td>' +
        '</tr>'
      );
    }).join("");

    return (
      '<div style="margin-bottom:20px;">' +
        '<div style="background:#f0fdff;border:1px solid #bceef4;border-radius:8px 8px 0 0;padding:8px 12px;font-size:13px;font-weight:700;color:#00737f;">' +
          'Coupon: ' + esc_(cp) + ' &mdash; ' + g.items.length + ' submission(s)' +
        '</div>' +
        '<table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-top:none;">' +
          '<thead>' +
            '<tr style="background:#f8fafc;text-align:left;border-bottom:2px solid #cbd5e1;">' +
              '<th style="padding:7px 10px;font-size:12px;">#</th>' +
              '<th style="padding:7px 10px;font-size:12px;">Post Date</th>' +
              '<th style="padding:7px 10px;font-size:12px;">Product</th>' +
              '<th style="padding:7px 10px;font-size:12px;">Type</th>' +
              '<th style="padding:7px 10px;font-size:12px;">Duration</th>' +
              '<th style="padding:7px 10px;font-size:12px;">Content</th>' +
            '</tr>' +
          '</thead>' +
          '<tbody>' + rowsHtml + '</tbody>' +
        '</table>' +
      '</div>'
    );
  }).join("");

  var totalTypes = {};
  items.forEach(function (item) {
    var ct = item.contentType || "Unspecified";
    totalTypes[ct] = (totalTypes[ct] || 0) + 1;
  });
  var contentTypeSummaryHtml = Object.keys(totalTypes).sort().map(function (t) {
    return (
      '<span style="display:inline-block;margin:0 8px 8px 0;padding:5px 10px;background:#f0fdff;border:1px solid #bceef4;border-radius:8px;font-size:12.5px;font-weight:700;color:#00737f;">' +
        esc_(t) + ': ' + totalTypes[t] +
      '</span>'
    );
  }).join("");

  return (
    '<div style="font-family:Inter,Arial,sans-serif;max-width:760px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;">' +
      '<h2 style="margin:0 0 8px;color:#008c99;">November Content Submission Summary</h2>' +
      '<p style="margin:0 0 12px;font-size:14px;color:#475569;">Hi ' + esc_(creatorName) + ',</p>' +
      '<p style="margin:0 0 16px;font-size:14px;color:#334155;">Here is the coupon-wise breakdown of your <strong>' + items.length + '</strong> submission(s) recorded on the Testbook Creator Portal between <strong>1 Nov 2026</strong> and <strong>30 Nov 2026</strong>:</p>' +
      '<div style="margin:0 0 10px;padding:12px 14px;background:#fefce8;border:1px solid #fde047;border-left:4px solid #d97706;border-radius:8px;font-size:13px;line-height:1.55;color:#78350f;">' +
        '<strong>Important Update:</strong> All creators must submit videos that went live between <strong>1st&ndash;30th November 2026</strong> by <strong>9th December, 3:00 PM IST</strong>.<br>' +
        'Going forward, all videos must be submitted within <strong>48 hours</strong> of going live. Late submissions will not be accepted by the portal and will not be eligible for payment.' +
      '</div>' +
      '<div style="margin:0 0 10px;padding:12px 14px;background:#fffbeb;border:1px solid #fcd34d;border-left:4px solid #b45309;border-radius:8px;font-size:13px;line-height:1.55;color:#78350f;">' +
        '<strong>Payment Policy:</strong> Payments will be processed <strong>only for content submitted through this portal</strong>.' +
      '</div>' +
      '<div style="margin:0 0 18px;padding:12px 14px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;line-height:1.55;color:#334155;">' +
        '<strong>Found any discrepancy?</strong> Please reply directly to this email with the details.<br>' +
        'If you still have any pending November submissions, please submit them through the portal: ' +
        '<a href="https://testbook-content-portal.vercel.app/" style="color:#008c99;font-weight:700;">https://testbook-content-portal.vercel.app/</a>' +
      '</div>' +
      '<h3 style="margin:0 0 8px;font-size:13.5px;color:#0f172a;">Content Type Summary</h3>' +
      '<div style="margin-bottom:16px;">' + contentTypeSummaryHtml + '</div>' +
      '<h3 style="margin:0 0 8px;font-size:13.5px;color:#0f172a;">Coupon-Wise Breakdown</h3>' +
      '<table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;margin-bottom:20px;">' +
        '<thead>' +
          '<tr style="background:#f8fafc;text-align:left;border-bottom:2px solid #cbd5e1;">' +
            '<th style="padding:8px 10px;font-size:12px;">Coupon Code</th>' +
            '<th style="padding:8px 10px;font-size:12px;">Total</th>' +
            '<th style="padding:8px 10px;font-size:12px;">Pass</th>' +
            '<th style="padding:8px 10px;font-size:12px;">Super</th>' +
            '<th style="padding:8px 10px;font-size:12px;">Content Types</th>' +
          '</tr>' +
        '</thead>' +
        '<tbody>' + breakdownRowsHtml + '</tbody>' +
      '</table>' +
      '<h3 style="margin:0 0 10px;font-size:13.5px;color:#0f172a;">Submission Details by Coupon</h3>' +
      couponSectionsHtml +
    '</div>'
  );
}

function writePreviewSheet_(ss, rows) {
  var name = NOV_SUMMARY_CONFIG.PREVIEW_SHEET_NAME;
  var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  sheet.clearContents();
  var headers = ["Email", "Creator Name", "Coupons", "Coupon Breakdown", "Content Type Breakdown", "Submissions Count", "Submission IDs", "Status", "Subject"];
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold");
  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  }
}

function writeSkippedSheet_(ss, rows) {
  var name = NOV_SUMMARY_CONFIG.SKIPPED_SHEET_NAME;
  var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  sheet.clearContents();
  var headers = ["Sheet Row #", "Submission ID", "Raw Date", "Parsed Date", "Coupon Code", "Reason"];
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold");
  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  }
}

function loadAlreadySentSet_(ss) {
  var set = {};
  var sheet = ss.getSheetByName(NOV_SUMMARY_CONFIG.LOG_SHEET_NAME);
  if (!sheet || sheet.getLastRow() <= 1) return set;
  var vals = sheet.getDataRange().getValues();
  for (var r = 1; r < vals.length; r++) {
    var em = String(vals[r][1] || "").trim().toLowerCase();
    if (em) set[em] = true;
  }
  return set;
}

function appendSentLog_(ss, email, name, coupons, count) {
  var nameTab = NOV_SUMMARY_CONFIG.LOG_SHEET_NAME;
  var sheet = ss.getSheetByName(nameTab);
  if (!sheet) {
    sheet = ss.insertSheet(nameTab);
    sheet.getRange(1, 1, 1, 5).setValues([["Sent At (IST)", "Email", "Creator Name", "Coupons", "Count"]]).setFontWeight("bold");
  }
  var ts = Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd HH:mm:ss");
  sheet.appendRow([ts, email, name, coupons, count]);
}

function openSpreadsheet_(id) {
  var clean = String(id || "").trim();
  if (clean) return SpreadsheetApp.openById(clean);
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) throw new Error("Set spreadsheet ID in NOV_SUMMARY_CONFIG or bind script to spreadsheet.");
  return active;
}

function findCol_(headers, candidates) {
  for (var i = 0; i < candidates.length; i++) {
    var idx = headers.indexOf(candidates[i]);
    if (idx !== -1) return idx;
  }
  return -1;
}

function findColOrDefault_(headers, candidates, fallbackIdx) {
  var idx = findCol_(headers, candidates);
  return idx !== -1 ? idx : fallbackIdx;
}

function formatIsoDate_(val, tz) {
  if (!val) return "";
  var zone = tz || "Asia/Kolkata";
  if ((val instanceof Date || typeof val.getTime === "function") && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, zone, "yyyy-MM-dd");
  }
  var s = String(val).trim();
  if (!s) return "";

  // YYYY-MM-DD or YYYY/MM/DD
  var ymd = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
  if (ymd) {
    return ymd[1] + "-" + pad2_(ymd[2]) + "-" + pad2_(ymd[3]);
  }

  // DD-MM-YYYY / DD/MM/YYYY or MM/DD/YYYY (e.g. 30/11/2026 or 11/30/2026)
  var dmy = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/);
  if (dmy) {
    var p1 = parseInt(dmy[1], 10);
    var p2 = parseInt(dmy[2], 10);
    var month = p2 > 12 ? p1 : p2;
    var day = p2 > 12 ? p2 : p1;
    return dmy[3] + "-" + pad2_(month) + "-" + pad2_(day);
  }

  var parsed = new Date(s);
  if (!isNaN(parsed.getTime())) {
    return Utilities.formatDate(parsed, zone, "yyyy-MM-dd");
  }
  return "";
}

function formatIsoDateTime_(val, tz) {
  if (!val) return "";
  var zone = tz || "Asia/Kolkata";
  if ((val instanceof Date || typeof val.getTime === "function") && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, zone, "yyyy-MM-dd HH:mm:ss");
  }
  return String(val).trim();
}

function pad2_(n) {
  var num = parseInt(n, 10);
  return num < 10 ? ("0" + num) : String(num);
}

function esc_(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
