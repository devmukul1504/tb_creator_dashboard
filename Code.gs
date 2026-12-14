/**
 * ==============================================================================
 * TESTBOOK CONTENT SUBMISSION PORTAL — BACKEND (Google Apps Script)
 * ==============================================================================
 * 
 * Features:
 * - High-speed Direct Resumable Upload support for large videos (100MB - 5GB+)
 * - Automatically records all submissions directly into Google Sheets
 * - Automatically organizes uploaded files in Google Drive folder
 */

const CONFIG = {
  // If left blank, it automatically uses the Spreadsheet this script is bound to
  SPREADSHEET_ID: "", 
  
  // Sheet tab name
  SHEET_NAME: "Submissions",

  // Target Google Drive Folder ID for uploaded videos (from drive.google.com/drive/folders/ID)
  DRIVE_FOLDER_ID: "1BgCL_B84Vb-Wf-G7G8Z3WuMsivmxxr_C"
};

/**
 * Run this function once manually if Google Apps Script requests authorization.
 */
function authorizePermissions() {
  UrlFetchApp.fetch("https://www.google.com", { muteHttpExceptions: true });
  DriveApp.getRootFolder();
  try {
    SpreadsheetApp.getActiveSpreadsheet();
  } catch (e) {}
  Logger.log("✓ All permissions are successfully authorized!");
}

function doGet(e) {
  return HtmlService.createHtmlOutputFromFile("index")
    .setTitle("Testbook Content Submission")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag("viewport", "width=device-width, initial-scale=1.0");
}

function doPost(e) {
  try {
    const postData = JSON.parse(e.postData.contents);

    // Route 1: Direct Resumable Upload Session Handshake
    if (postData.action === "getUploadSession") {
      const sessionResult = createUploadSession(postData);
      return ContentService.createTextOutput(JSON.stringify(sessionResult))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // Route 2: Check Duplicate Link
    if (postData.action === "checkDuplicateLink") {
      const isDuplicate = checkLinkDuplicateInSheet(postData.link);
      return ContentService.createTextOutput(JSON.stringify({ success: true, exists: isDuplicate }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // Route 3: Final Form Submission (STRICT CHECK: Only save if action === "saveSubmission")
    if (postData.action === "saveSubmission") {
      const result = handleSubmission(postData);
      return ContentService.createTextOutput(JSON.stringify({ success: true, data: result }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // Unknown action: DO NOT SAVE ANY DATA
    return ContentService.createTextOutput(JSON.stringify({ success: false, error: "Invalid or missing action" }))
      .setMimeType(ContentService.MimeType.JSON);

  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({ success: false, error: error.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * Initiates a direct resumable upload session with Google Drive.
 * The browser then streams raw binary chunks directly to Google Drive storage,
 * bypassing Apps Script payload limits and cutting upload time by 3x-5x!
 */
/**
 * Automatically organizes Google Drive uploads into monthly subfolders (e.g. "2026-11 (November)").
 * Creates the subfolder inside the root parent folder if it doesn't already exist.
 */
function getOrCreateMonthFolder(parentFolderId) {
  if (!parentFolderId || parentFolderId === "YOUR_GOOGLE_DRIVE_FOLDER_ID_HERE") {
    return "";
  }
  try {
    const parent = DriveApp.getFolderById(parentFolderId);
    const timeZone = Session.getScriptTimeZone() || "GMT+5:30";
    const monthFolderName = Utilities.formatDate(new Date(), timeZone, "yyyy-MM (MMMM)");

    const subfolders = parent.getFoldersByName(monthFolderName);
    if (subfolders.hasNext()) {
      return subfolders.next().getId();
    } else {
      const newFolder = parent.createFolder(monthFolderName);
      try {
        newFolder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch (e) {}
      return newFolder.getId();
    }
  } catch (err) {
    Logger.log("Error finding/creating month subfolder: " + err.toString());
    return parentFolderId;
  }
}

function createUploadSession(data) {
  const token = ScriptApp.getOAuthToken();
  const url = "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable";
  
  const cleanCoupon = (data.couponCode || "COUPON").replace(/[/\\?%*:|"<>]/g, "").trim().toUpperCase() || "COUPON";
  const cleanProd = (data.productType || "Content").replace(/[/\\?%*:|"<>]/g, "").trim();
  const cleanType = (data.contentType || "Video").replace(/[/\\?%*:|"<>]/g, "").trim();
  const originalExt = data.fileName && data.fileName.includes(".") ? data.fileName.substring(data.fileName.lastIndexOf(".")) : ".mp4";
  const timestamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || "GMT+5:30", "yyMMdd-HHmmss");
  const fileName = `[${cleanCoupon}]_[${cleanProd}]_[${cleanType}]_${timestamp}${originalExt}`;

  const payload = {
    name: fileName
  };
  
  const baseFolderId = CONFIG.DRIVE_FOLDER_ID && CONFIG.DRIVE_FOLDER_ID !== "YOUR_GOOGLE_DRIVE_FOLDER_ID_HERE" ? CONFIG.DRIVE_FOLDER_ID : "";
  const targetFolderId = baseFolderId ? getOrCreateMonthFolder(baseFolderId) : "";
  if (targetFolderId) {
    payload.parents = [targetFolderId];
  }

  // Enable CORS for client origin so the browser can directly PUT chunks to Google Drive
  const clientOrigin = (data.origin && data.origin !== "null") ? data.origin : "http://127.0.0.1:5500";

  const fetchHeaders = {
    Authorization: "Bearer " + token,
    "X-Upload-Content-Type": data.mimeType || "application/octet-stream",
    "X-Upload-Content-Length": (data.fileSize || 0).toString(),
    "Origin": clientOrigin
  };

  const response = UrlFetchApp.fetch(url, {
    method: "POST",
    contentType: "application/json; charset=UTF-8",
    headers: fetchHeaders,
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  const headers = response.getAllHeaders();
  const sessionUrl = headers["Location"] || headers["location"];
  
  if (!sessionUrl) {
    return { success: false, error: "Failed to initiate Drive upload session: " + response.getContentText() };
  }
  
  return { success: true, sessionUrl: sessionUrl, fileName: fileName };
}

function submitFormFromClient(data) {
  try {
    return { success: true, data: handleSubmission(data) };
  } catch (err) {
    return { success: false, error: err.toString() };
  }
}

function handleSubmission(data) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000); // Prevent concurrent duplicate submissions
  } catch (e) {
    throw new Error("Server is busy processing another submission. Please try again.");
  }

  try {
    const timestamp = new Date();
    const timeZone = Session.getScriptTimeZone() || "GMT+5:30";
    const baseSubmissionId = "TB-" + Utilities.formatDate(timestamp, timeZone, "yyMMdd-HHmmss");
    const formattedDate = Utilities.formatDate(timestamp, timeZone, "yyyy-MM-dd HH:mm:ss");
    const sheet = getTargetSheet();

    // Check if multiple entries were submitted or fallback to single entry
    const entries = (data.entries && Array.isArray(data.entries) && data.entries.length > 0)
      ? data.entries
      : [{
          contentType: data.contentType,
          duration: data.duration,
          videoDate: data.videoDate,
          contentLink: data.contentLink || (data.links && data.links[0]) || "",
          driveFileId: data.driveFileId,
          files: data.files
        }];

    const allDriveLinks = [];
    const submissionIds = [];

    // Pre-validate all entries for sheet & same-batch duplicates BEFORE uploading Drive files or appending rows
    const batchSeenLinks = {};
    const existingSheetLinks = getExistingNormalizedLinksSet(sheet);
    for (let i = 0; i < entries.length; i++) {
      const preEntry = entries[i];
      const preLinks = preEntry.links || [];
      const preLink = preLinks[0] || preEntry.contentLink || "";
      if (!preLink) continue;
      const normPre = normalizeUrl(preLink);
      if (!normPre) continue;
      if (batchSeenLinks[normPre]) {
        throw new Error("Already submitted (duplicate in this submission): " + preLink);
      }
      if (existingSheetLinks[normPre]) {
        throw new Error("Already submitted: " + preLink);
      }
      batchSeenLinks[normPre] = true;
    }

    // Process and append each entry as its own row
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const entrySubmissionId = entries.length > 1 ? `${baseSubmissionId}-${i + 1}` : baseSubmissionId;
      submissionIds.push(entrySubmissionId);

      // 1. Process Google Drive File (if uploaded via Direct Resumable or Base64)
      let entryDriveLinks = [];
      if (entry.driveFileId) {
        try {
          const driveFile = DriveApp.getFileById(entry.driveFileId);
          try {
            driveFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
          } catch (sErr) {}
          entryDriveLinks.push(driveFile.getUrl());
        } catch (gErr) {
          entryDriveLinks.push("https://drive.google.com/file/d/" + entry.driveFileId + "/view?usp=drivesdk");
        }
      } else if (entry.files && Array.isArray(entry.files) && entry.files.length > 0) {
        entryDriveLinks = saveFilesToDrive(entry.files, data.couponCode || data.creatorName, data.productType, entry.contentType, entrySubmissionId);
      }
      allDriveLinks.push(...entryDriveLinks);

      // 2. Content Link & Standardized Duration
      const links = entry.links || [];
      const contentLink = links[0] || entry.contentLink || "";
      const standardizedDuration = standardizeDuration(entry.duration, entry.contentType);

      // Prevent Google Sheets from auto-converting duration to AM/PM Time with 1899 date
      const durationCell = (standardizedDuration && standardizedDuration !== "-")
        ? ("'" + standardizedDuration)
        : (standardizedDuration || "-");

      const rowData = [
        formattedDate,
        entrySubmissionId,
        (data.couponCode || "").toUpperCase(), // Testbook Coupon Code
        data.productType || "",      // "Pass" or "Super"
        entry.contentType || "",      // Content Type (e.g. YT Short, YT Long, Other: Podcast)
        durationCell,                // Uniform Duration (HH:MM:SS) stored strictly as Plain Text
        entry.videoDate || "",        // Video Date (Type: Date, e.g. YYYY-MM-DD)
        contentLink,                 // Clean Content Link
        entryDriveLinks.join("\n"),
        "Submitted"                  // Status
      ];

      sheet.appendRow(rowData);
      const newRow = sheet.getLastRow();

      // Explicitly lock Duration (Column 6) as Plain Text "@" so Google Sheets never interprets it as AM/PM
      sheet.getRange(newRow, 6).setNumberFormat("@");
      if (entry.videoDate) {
        sheet.getRange(newRow, 7).setNumberFormat("yyyy-mm-dd");
      }
    }

    SpreadsheetApp.flush();

    return {
      submissionId: baseSubmissionId,
      submissionIds: submissionIds,
      driveLinks: allDriveLinks
    };
  } finally {
    lock.releaseLock();
  }
}

function saveFilesToDrive(files, creatorName, productType, contentType, submissionId) {
  let folder;
  const baseFolderId = CONFIG.DRIVE_FOLDER_ID && CONFIG.DRIVE_FOLDER_ID !== "YOUR_GOOGLE_DRIVE_FOLDER_ID_HERE" ? CONFIG.DRIVE_FOLDER_ID : "";
  const targetFolderId = baseFolderId ? getOrCreateMonthFolder(baseFolderId) : "";
  if (targetFolderId) {
    try {
      folder = DriveApp.getFolderById(targetFolderId);
    } catch (e) {
      folder = DriveApp.getRootFolder();
    }
  } else {
    folder = DriveApp.getRootFolder();
  }

  const driveLinks = [];
  const cleanCoupon = (creatorName || "COUPON").toUpperCase().replace(/[/\\?%*:|"<>]/g, "").trim() || "Creator";
  const cleanProd = (productType || "Content").replace(/[/\\?%*:|"<>]/g, "").trim();
  const cleanType = (contentType || "Video").replace(/[/\\?%*:|"<>]/g, "").trim();

  files.forEach((fileObj, idx) => {
    try {
      let rawBase64 = fileObj.base64 || "";
      if (rawBase64.indexOf(",") > -1) {
        rawBase64 = rawBase64.split(",")[1];
      }
      
      const decodedBytes = Utilities.base64Decode(rawBase64);
      const mimeType = fileObj.mimeType || "application/octet-stream";
      
      const originalExt = fileObj.name.includes(".") ? fileObj.name.substring(fileObj.name.lastIndexOf(".")) : "";
      const fileName = `[${cleanCoupon}]_[${cleanProd}]_[${cleanType}]_${submissionId}_file${idx + 1}${originalExt}`;

      const blob = Utilities.newBlob(decodedBytes, mimeType, fileName);
      const createdFile = folder.createFile(blob);
      
      try {
        createdFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch (e) {}

      driveLinks.push(createdFile.getUrl());
    } catch (fErr) {
      driveLinks.push("Upload Error: " + fErr.message);
    }
  });

  return driveLinks;
}

function getTargetSheet() {
  let ss;
  if (CONFIG.SPREADSHEET_ID && CONFIG.SPREADSHEET_ID.trim()) {
    ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID.trim());
  } else {
    try {
      ss = SpreadsheetApp.getActiveSpreadsheet();
    } catch (e) {
      throw new Error("Spreadsheet ID is required if script is not bound to a Google Sheet.");
    }
  }

  let sheet = ss.getSheetByName(CONFIG.SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.SHEET_NAME);
  }

  // Setup Clean Headers if sheet is empty
  if (sheet.getLastRow() === 0) {
    const headers = [
      "Timestamp",
      "Submission ID",
      "Coupon Code",
      "Product Type",
      "Content Type",
      "Duration",
      "Video / Post Date",
      "Content Link",
      "Uploaded File Link",
      "Status"
    ];

    sheet.appendRow(headers);

    // Format Header Row
    const headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange.setBackground("#0284C7");     // Testbook Blue
    headerRange.setFontColor("#FFFFFF");     // White
    headerRange.setFontWeight("bold");
    headerRange.setHorizontalAlignment("center");
    sheet.setRowHeight(1, 34);
    sheet.setFrozenRows(1);

    for (let c = 1; c <= headers.length; c++) {
      sheet.autoResizeColumn(c);
    }
  } else {
    // If the sheet already exists from an older version without "Video / Post Date" column
    const lastCol = sheet.getLastColumn();
    if (lastCol > 0) {
      const existingHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
      const hasDateHeader = existingHeaders.some(h => 
        h === "Video / Post Date" || h === "Video Date" || h === "Post Date" || h === "Content Date"
      );
      if (!hasDateHeader) {
        // Insert "Video / Post Date" column before "Content Link" (or at position 7)
        const contentLinkIdx = existingHeaders.indexOf("Content Link");
        const insertCol = contentLinkIdx !== -1 ? (contentLinkIdx + 1) : 7;
        sheet.insertColumnBefore(insertCol);
        const cell = sheet.getRange(1, insertCol);
        cell.setValue("Video / Post Date");
        cell.setBackground("#0284C7");
        cell.setFontColor("#FFFFFF");
        cell.setFontWeight("bold");
        cell.setHorizontalAlignment("center");
        sheet.autoResizeColumn(insertCol);
      }
    }
  }

  return sheet;
}

/**
 * Normalizes any duration string to a uniform HH:MM:SS format
 * E.g., "45s", "0:45", "12 min", "1:15:00" -> "00:00:45", "00:12:00", "01:15:00"
 */
function standardizeDuration(durationStr, contentType) {
  if (contentType === "Insta Post" || contentType === "Telegram Post") {
    return "-";
  }
  if (!durationStr || durationStr === "N/A" || durationStr === "-") {
    return "-";
  }

  const str = String(durationStr).trim().toLowerCase();

  // Pattern 1: HH:MM:SS or MM:SS
  const parts = str.split(":");
  if (parts.length === 3) {
    const h = parseInt(parts[0], 10) || 0;
    const m = parseInt(parts[1], 10) || 0;
    const s = parseInt(parts[2], 10) || 0;
    return pad2(h) + ":" + pad2(m) + ":" + pad2(s);
  } else if (parts.length === 2) {
    const m = parseInt(parts[0], 10) || 0;
    const s = parseInt(parts[1], 10) || 0;
    const totalMins = m + Math.floor(s / 60);
    const remSecs = s % 60;
    const h = Math.floor(totalMins / 60);
    const remMins = totalMins % 60;
    return pad2(h) + ":" + pad2(remMins) + ":" + pad2(remSecs);
  }

  // Pattern 2: Text like "1h 15m 20s" or "45s" or "12 min"
  let h = 0, m = 0, s = 0;
  const hMatch = str.match(/(\d+)\s*(?:h|hr|hour|hours)/);
  if (hMatch) h = parseInt(hMatch[1], 10);
  const mMatch = str.match(/(\d+)\s*(?:m|min|mins|minute|minutes)/);
  if (mMatch) m = parseInt(mMatch[1], 10);
  const sMatch = str.match(/(\d+)\s*(?:s|sec|secs|second|seconds)/);
  if (sMatch) s = parseInt(sMatch[1], 10);

  if (h || m || s) {
    m += Math.floor(s / 60);
    s = s % 60;
    h += Math.floor(m / 60);
    m = m % 60;
    return pad2(h) + ":" + pad2(m) + ":" + pad2(s);
  }

  // Pure digits: e.g. "45"
  const digits = str.match(/\d+/);
  if (digits) {
    const num = parseInt(digits[0], 10);
    if (num < 60) {
      return "00:00:" + pad2(num);
    } else {
      const min = Math.floor(num / 60);
      const sec = num % 60;
      const hr = Math.floor(min / 60);
      return pad2(hr) + ":" + pad2(min % 60) + ":" + pad2(sec);
    }
  }

  return str;
}

function pad2(n) {
  return (n < 10 ? "0" : "") + n;
}

function normalizeUrl(url) {
  if (!url) return "";
  let raw = String(url).trim();
  if (!raw) return "";
  if (!/^https?:\/\//i.test(raw)) {
    raw = "https://" + raw.replace(/^\/+/, "");
  }

  const m = raw.match(/^https?:\/\/([^\/?#]+)([^?#]*)(\?[^#]*)?(#.*)?$/i);
  if (!m) {
    return raw.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
  }

  let host = (m[1] || "").toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
  let path = (m[2] || "").replace(/\/+$/, "");
  const queryStr = m[3] ? m[3].slice(1) : "";

  // Parse query params (preserving case for values like YouTube video IDs)
  const queryMap = {};
  const keptPairs = [];
  const trackingKeys = {
    si: true, feature: true, igsh: true, igshid: true, fbclid: true,
    gclid: true, mc_cid: true, mc_eid: true, ref: true, ref_src: true,
    ref_url: true, pp: true, app: true, usp: true, single: true, embed: true
  };
  if (queryStr) {
    const parts = queryStr.split("&");
    for (let i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      const eqIdx = parts[i].indexOf("=");
      const k = (eqIdx >= 0 ? parts[i].slice(0, eqIdx) : parts[i]).toLowerCase();
      const v = eqIdx >= 0 ? parts[i].slice(eqIdx + 1) : "";
      if (!k) continue;
      if (!Object.prototype.hasOwnProperty.call(queryMap, k)) {
        queryMap[k] = v;
      }
      if (k.indexOf("utm_") === 0 || trackingKeys[k]) continue;
      keptPairs.push(k + (eqIdx >= 0 ? ("=" + v) : ""));
    }
  }

  // 1. YouTube (shorts, watch?v=, youtu.be, live, embed) -> canonical yt:<videoId>
  if (host === "youtu.be") {
    const ytId = path.replace(/^\/+/, "").split("/")[0];
    if (ytId) return "yt:" + ytId;
  }
  if (host === "youtube.com" || host === "music.youtube.com" || host === "youtube-nocookie.com") {
    const pathMatch = path.match(/^\/(?:shorts|live|embed|v)\/([^\/?#]+)/i);
    if (pathMatch && pathMatch[1]) {
      return "yt:" + pathMatch[1];
    }
    if (path.toLowerCase() === "/watch" && queryMap["v"]) {
      return "yt:" + queryMap["v"];
    }
  }

  // 2. Instagram (/reel/, /reels/, /p/, /tv/, /stories/) -> strip all query params, preserve shortcode case
  if (host === "instagram.com" || host === "instagr.am") {
    const igMatch = path.match(/^\/(reel|reels|p|tv)\/([^\/?#]+)/i);
    if (igMatch) {
      const kind = igMatch[1].toLowerCase() === "reels" ? "reel" : igMatch[1].toLowerCase();
      return "instagram.com/" + kind + "/" + igMatch[2];
    }
    return "instagram.com" + path.toLowerCase();
  }

  // 3. Telegram (t.me / telegram.me / telegram.dog) -> strip query params
  if (host === "t.me" || host === "telegram.me" || host === "telegram.dog") {
    return "t.me" + path.toLowerCase();
  }

  // 4. General URLs (keep meaningful query params, strip tracking params & hash)
  keptPairs.sort();
  return host + path.toLowerCase() + (keptPairs.length ? ("?" + keptPairs.join("&")) : "");
}

function getExistingNormalizedLinksSet(sheet) {
  const existing = {};
  try {
    const targetSheet = sheet || getTargetSheet();
    const lastRow = targetSheet.getLastRow();
    if (lastRow <= 1) return existing;

    const headers = targetSheet.getRange(1, 1, 1, targetSheet.getLastColumn()).getValues()[0];
    let linkColIdx = -1;
    for (let i = 0; i < headers.length; i++) {
      if (String(headers[i]).trim().toLowerCase() === "content link") {
        linkColIdx = i;
        break;
      }
    }
    if (linkColIdx === -1) return existing;

    const linkValues = targetSheet.getRange(2, linkColIdx + 1, lastRow - 1, 1).getValues();
    for (let r = 0; r < linkValues.length; r++) {
      const val = linkValues[r][0];
      if (!val) continue;
      const lines = String(val).split(/[\r\n]+/);
      for (let l = 0; l < lines.length; l++) {
        const norm = normalizeUrl(lines[l]);
        if (norm) existing[norm] = true;
      }
    }
  } catch (e) {
    Logger.log("Error building normalized links set: " + e.toString());
  }
  return existing;
}

function checkLinkDuplicateInSheet(targetLink) {
  if (!targetLink) return false;
  const targetNorm = normalizeUrl(targetLink);
  if (!targetNorm) return false;
  const existing = getExistingNormalizedLinksSet();
  return Boolean(existing[targetNorm]);
}

