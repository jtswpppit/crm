/**
 * FieldOps — Google Apps Script
 *
 * Paste this entire file into your Google Apps Script project (script.google.com),
 * then deploy as a Web App (Execute as: Me, Who has access: Anyone).
 * Copy the Web App URL into FieldOps admin Settings → Sheet Webhook URL.
 *
 * Handles two payload shapes:
 *
 *   1. Invoice export (single object):
 *      { dateLabel, rows[], subtotal, mileageRate, miles, milesTotal, grandTotal }
 *      → writes a formatted block to the "Invoices" sheet tab
 *
 *   2. Weekly reports (array of per-person objects):
 *      [{ personName, dateLabel, rows[], subtotal, mileageRate, miles, milesTotal, grandTotal }, ...]
 *      → writes a formatted block per person to their own sheet tab (created if missing)
 */

function doPost(e) {
  try {
    const raw = e.postData.contents;
    const data = JSON.parse(raw);

    if (Array.isArray(data)) {
      // Weekly reports — per-person array
      for (const person of data) {
        appendPersonBlock(person);
      }
    } else {
      // Invoice export — single object
      appendInvoiceBlock(data);
    }

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);

  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * Append a weekly block to the person's own sheet tab.
 * Creates the tab if it doesn't exist yet.
 */
function appendPersonBlock(person) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tabName = person.personName;

  let sheet = ss.getSheetByName(tabName);
  if (!sheet) {
    sheet = ss.insertSheet(tabName);
  }

  writeBlock(sheet, person);
}

/**
 * Append an invoice block to the "Invoices" sheet tab.
 * Creates the tab if it doesn't exist yet.
 */
function appendInvoiceBlock(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tabName = 'Invoices';

  let sheet = ss.getSheetByName(tabName);
  if (!sheet) {
    sheet = ss.insertSheet(tabName);
  }

  writeBlock(sheet, data);
}

/**
 * Write a formatted weekly block at the bottom of a sheet.
 *
 * Block structure (mirrors client Excel format):
 *   Row 1: [dateLabel]                          ← bold header, col A
 *   Row 2: [blank] [Task] [Rate] [Qty] [Total]  ← column headers, italic
 *   Row N: [blank] [task rows...]
 *   Row +: [blank] [Total, less Reimbursements] [blank] [blank] [subtotal]  ← bold
 *   Row +: [blank] [Reimbursements]                                           ← bold
 *   Row +: [blank] [Miles] [mileageRate] [miles] [milesTotal]
 *   Row +: [blank] [Total] [blank] [blank] [grandTotal]                      ← bold
 *   Row +: (blank gap row)
 *   Row +: (blank gap row)
 */
function writeBlock(sheet, data) {
  const lastRow = sheet.getLastRow();
  const startRow = lastRow === 0 ? 1 : lastRow + 1;
  let r = startRow;

  // Date header
  sheet.getRange(r, 1).setValue(data.dateLabel);
  sheet.getRange(r, 1).setFontWeight('bold');
  r++;

  // Column headers
  const headers = ['', 'Task', 'Rate', 'Qty', 'Total'];
  sheet.getRange(r, 1, 1, headers.length).setValues([headers]);
  sheet.getRange(r, 1, 1, headers.length).setFontStyle('italic').setFontColor('#888888');
  r++;

  // Task rows
  for (const row of data.rows) {
    sheet.getRange(r, 1, 1, 5).setValues([[
      '',
      row.label,
      row.rate != null ? row.rate : '',
      row.qty,
      row.total != null ? row.total : ''
    ]]);
    // Bold rows with qty > 0
    if (row.qty > 0) {
      sheet.getRange(r, 2).setFontWeight('bold');
      sheet.getRange(r, 5).setFontWeight('bold');
    }
    r++;
  }

  // Subtotal row
  sheet.getRange(r, 1, 1, 5).setValues([['', 'Total, less Reimbursements', '', '', data.subtotal]]);
  sheet.getRange(r, 2).setFontWeight('bold');
  sheet.getRange(r, 5).setFontWeight('bold');
  r++;

  // Reimbursements header
  sheet.getRange(r, 1, 1, 2).setValues([['', 'Reimbursements']]);
  sheet.getRange(r, 2).setFontWeight('bold');
  r++;

  // Miles row
  sheet.getRange(r, 1, 1, 5).setValues([[
    '',
    'Miles',
    data.mileageRate,
    data.miles,
    data.milesTotal
  ]]);
  r++;

  // Grand total row
  sheet.getRange(r, 1, 1, 5).setValues([['', 'Total', '', '', data.grandTotal]]);
  sheet.getRange(r, 2).setFontWeight('bold');
  sheet.getRange(r, 5).setFontWeight('bold');
  r++;

  // Format currency columns (C=rate, E=total) for the block
  const blockHeight = r - startRow;
  sheet.getRange(startRow, 3, blockHeight, 1).setNumberFormat('$#,##0.00');
  sheet.getRange(startRow, 5, blockHeight, 1).setNumberFormat('$#,##0.00');

  // Two blank gap rows
  r++;
  r++;
}
