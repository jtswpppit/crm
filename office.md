# Microsoft Excel Integration — Current State

## Root Cause

The previous implementation called:

`POST /beta/drives/{driveId}/items/{itemId}/workbook/runScript`

That endpoint is not part of the Microsoft Graph workbook API. The `400 BadRequest` with:

`Resource not found for the segment 'runScript'`

was caused by using a non-existent Graph route, not by the OAuth token flow.

## Current Approach

Weekly Reports now write directly to the Excel workbook through the supported Microsoft Graph workbook APIs:

1. Refresh delegated Microsoft token from the stored `msRefreshToken`
2. Open the workbook with Graph workbook APIs
3. List workbook worksheets
4. Match each person to a worksheet tab by name
5. Read `usedRange(valuesOnly=true)` to:
   - detect duplicate weeks in column A
   - find the next append row
6. PATCH the new block into the sheet with values + number formats
7. PATCH font styling for headers/totals

No Office Script is required anymore.

## Files Changed

- `src/lib/msGraph.ts`
  - removed the unsupported `runOfficeScript` flow
  - added direct workbook append helpers
- `src/routes/api/admin/weekly-reports/+server.ts`
  - Excel send now uses direct workbook writes
  - returns clearer "nothing written" messages for duplicates or missing tabs

## What Still Needs To Be Configured

### Microsoft / Azure

- Azure app still needs delegated permissions:
  - `Files.ReadWrite`
  - `offline_access`
  - `User.Read`
- OAuth flow still stores:
  - `msRefreshToken`
  - `excelDriveId`
  - `excelItemId`
  - `excelFileName`
- The Azure app registration can stay in our Azure account
- The connected Microsoft account can be the client's Microsoft 365 Business account
- This is the intended model for the integration

### Excel workbook

- The workbook must be an `.xlsx` file in OneDrive for Business or SharePoint
- Each staff member needs a worksheet tab
- Worksheet tab names must match FieldOps staff names closely enough to map by name
  - current matching is trimmed + case-insensitive
  - example: `John` in FieldOps writes to tab `John`
- The export writes to the respective matching person's sheet tab
- Personal OneDrive is not the target setup for this integration

## Send Behavior

When admin clicks `Send to Excel`:

- If at least one sheet is written, the send is treated as success
- Each person's weekly block is appended to their respective matching sheet tab
- If nothing is written, the API now explains why:
  - week already exists
  - matching worksheet tab is missing
  - no weekly data exists for that week

## Notes

- `scripts/office-script-AppendWeeklyReport.ts` is now obsolete reference material and is not used by the live export path
- `EXCEL_SCRIPT_NAME` is no longer needed for the current implementation

fieldops-prod


<redacted-client-secret>
Secret ID

3f12807d-e155-4c7d-af17-6fc8e345f078

AZURE_TENANT_ID=common
AZURE_CLIENT_ID=2f7725ab-5c14-41ee-acc3-7588ef71f784
AZURE_CLIENT_SECRET=<redacted-client-secret>
AZURE_REDIRECT_URI=https://fieldteam-production.up.railway.app/api/auth/microsoft/callback
