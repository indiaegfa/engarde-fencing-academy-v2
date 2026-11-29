/**
 * En Garde Fencing Academy — Google Apps Script Inquiry Handler
 *
 * Setup:
 * 1. Open your Google Sheet -> Extensions -> Apps Script.
 * 2. Paste this file into Code.gs and update NOTIFY_EMAIL if needed.
 * 3. Deploy -> New deployment -> Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 4. Copy the Web App URL into VITE_INQUIRY_WEBHOOK_URL (Cloudflare Pages env var & .env.local).
 */

var SHEET_NAME = "Enquiries";
var NOTIFY_EMAIL = "india.egfa@gmail.com"; // Change to your official email (e.g. info@egfa.in) if preferred
var ACADEMY_NAME = "En Garde Fencing Academy";
// Leave empty if you opened Extensions -> Apps Script from inside your Google Sheet.
// If you created a standalone script at script.google.com, paste the Sheet ID from its URL:
// https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit
var SPREADSHEET_ID = "";

/**
 * Run this once inside the Apps Script editor (Run -> testSetup) to trigger
 * Google's permission prompt and verify your Sheet + Mail setup.
 */
function testSetup() {
  var ss = getTargetSpreadsheet_();
  Logger.log("Connected to spreadsheet: " + ss.getName() + " (" + ss.getUrl() + ")");
  Logger.log("Remaining daily MailApp quota: " + MailApp.getRemainingDailyQuota());
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var payload = parsePayload_(e);

    // Silently accept honeypot bot submissions without saving or emailing
    if (payload.website && String(payload.website).trim() !== "") {
      return jsonResponse_({ ok: true });
    }

    var name = cleanText_(payload.name, 120);
    var phone = cleanText_(payload.phone, 30);
    var email = cleanText_(payload.email, 160);
    var message = cleanText_(payload.message, 2000);
    var source = cleanText_(payload.source, 300);

    if (!name || !phone || !email || email.indexOf("@") === -1) {
      return jsonResponse_({
        ok: false,
        error: "Name, phone number, and a valid email address are required.",
      });
    }

    lock.waitLock(10000);

    var ss = getTargetSpreadsheet_();
    var sheet = ss.getSheetByName(SHEET_NAME);
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_NAME);
    }

    if (sheet.getLastRow() === 0) {
      sheet.appendRow([
        "Timestamp (IST)",
        "Name",
        "Phone",
        "Email",
        "Message",
        "Status",
        "Email Alert",
        "Source Page",
      ]);
      sheet.getRange(1, 1, 1, 8).setFontWeight("bold");
      sheet.setFrozenRows(1);
    }

    var timestamp = Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd HH:mm:ss");

    // Save to Google Sheet first so the enquiry is never lost even if email sending fails.
    sheet.appendRow([
      timestamp,
      safeSheetCell_(name),
      safeSheetCell_(phone),
      safeSheetCell_(email),
      safeSheetCell_(message),
      "New",
      "Pending",
      safeSheetCell_(source),
    ]);
    var insertedRow = sheet.getLastRow();

    var emailStatus = "Sent";
    try {
      var subject = "[" + ACADEMY_NAME + "] New Trial Enquiry — " + name;
      var bodyLines = [
        "You have received a new Free Trial / Enrollment enquiry from the website:",
        "",
        "Name:    " + name,
        "Phone:   " + phone,
        "Email:   " + email,
        "Time:    " + timestamp + " IST",
        "",
        "Message:",
        message || "(No message provided)",
        "",
        "---",
        "Reply directly to this email to respond to " + name + " (" + email + ").",
        "Saved in Google Sheet: " + ss.getUrl(),
      ];

      MailApp.sendEmail({
        to: NOTIFY_EMAIL,
        replyTo: email,
        subject: subject,
        body: bodyLines.join("\n"),
      });
    } catch (mailErr) {
      emailStatus = "Failed: " + String(mailErr);
    }

    sheet.getRange(insertedRow, 7).setValue(emailStatus);

    return jsonResponse_({ ok: true });
  } catch (err) {
    console.error("doPost error:", err);
    return jsonResponse_({
      ok: false,
      error: "Server error while saving enquiry. Please try again or reach us on WhatsApp.",
    });
  } finally {
    if (lock.hasLock()) {
      lock.releaseLock();
    }
  }
}

function getTargetSpreadsheet_() {
  var id = cleanText_(SPREADSHEET_ID, 200);
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error(
      "No Google Sheet found. Open this script via Extensions -> Apps Script from your Sheet, or set SPREADSHEET_ID."
    );
  }
  return ss;
}

function parsePayload_(e) {
  if (e && e.postData && e.postData.contents) {
    return JSON.parse(e.postData.contents);
  }
  if (e && e.parameter) {
    return e.parameter;
  }
  return {};
}

function cleanText_(value, maxLen) {
  if (value === null || value === undefined) return "";
  return String(value).trim().slice(0, maxLen);
}

/**
 * Prevents Google Sheets from interpreting values starting with +, =, -, or @ as formulas
 * (also preserves leading + in phone numbers like +91 ...).
 */
function safeSheetCell_(value) {
  if (!value) return "";
  var first = value.charAt(0);
  if (first === "=" || first === "+" || first === "-" || first === "@" || first === "\t" || first === "\r") {
    return "'" + value;
  }
  return value;
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
