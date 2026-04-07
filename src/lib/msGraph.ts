// Microsoft Graph API helper — token refresh + Excel workbook writes via Graph

const TOKEN_URL = (tenantId: string) =>
	`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;

const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';

interface TokenResponse {
	access_token: string;
	refresh_token?: string;
	expires_in: number;
}

/**
 * Exchange an auth code for tokens (used in OAuth callback).
 */
export async function exchangeCodeForTokens(code: string): Promise<TokenResponse> {
	const clientId = process.env.AZURE_CLIENT_ID!;
	const clientSecret = process.env.AZURE_CLIENT_SECRET!;
	const redirectUri = process.env.AZURE_REDIRECT_URI!;
	const tenantId = process.env.AZURE_TENANT_ID ?? 'common';

	const body = new URLSearchParams({
		grant_type: 'authorization_code',
		client_id: clientId,
		client_secret: clientSecret,
		redirect_uri: redirectUri,
		code,
		scope: 'Files.ReadWrite offline_access User.Read'
	});

	const res = await fetch(TOKEN_URL(tenantId), {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: body.toString()
	});

	if (!res.ok) {
		const text = await res.text();
		throw new Error(`Token exchange failed: ${res.status} ${text}`);
	}

	return res.json();
}

/**
 * Use a stored refresh token to get a fresh access token.
 */
export async function refreshAccessToken(refreshToken: string): Promise<TokenResponse> {
	const clientId = process.env.AZURE_CLIENT_ID!;
	const clientSecret = process.env.AZURE_CLIENT_SECRET!;
	const tenantId = process.env.AZURE_TENANT_ID ?? 'common';

	const body = new URLSearchParams({
		grant_type: 'refresh_token',
		client_id: clientId,
		client_secret: clientSecret,
		refresh_token: refreshToken,
		scope: 'Files.ReadWrite offline_access User.Read'
	});

	const res = await fetch(TOKEN_URL(tenantId), {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: body.toString()
	});

	if (!res.ok) {
		const text = await res.text();
		throw new Error(`Token refresh failed: ${res.status} ${text}`);
	}

	return res.json();
}

export interface WeeklyExcelRow {
	label: string;
	rate: number | null;
	qty: number;
	total: number | null;
}

export interface WeeklyExcelPersonReport {
	personName: string;
	dateLabel: string;
	rows: WeeklyExcelRow[];
	subtotal: number;
	reimbursements: number;
	mileageRate: number;
	miles: number;
	milesTotal: number;
	grandTotal: number;
}

export interface AppendWeeklyReportResult {
	writtenPeople: string[];
	skippedDuplicateWeeks: string[];
	skippedMissingSheets: string[];
}

interface WorkbookSessionInfo {
	id: string;
}

interface WorkbookWorksheet {
	id: string;
	name: string;
}

interface WorkbookRangeResponse {
	values?: unknown[][];
}

type GraphMethod = 'GET' | 'POST' | 'PATCH';

async function workbookRequest<T>(
	accessToken: string,
	driveId: string,
	itemId: string,
	path: string,
	options: {
		method?: GraphMethod;
		body?: unknown;
		sessionId?: string | null;
	}
): Promise<T> {
	const { method = 'GET', body, sessionId } = options;
	const res = await fetch(`${GRAPH_BASE}/drives/${driveId}/items/${itemId}/workbook/${path}`, {
		method,
		headers: {
			Authorization: `Bearer ${accessToken}`,
			...(body ? { 'Content-Type': 'application/json' } : {}),
			...(sessionId ? { 'Workbook-Session-Id': sessionId } : {})
		},
		...(body ? { body: JSON.stringify(body) } : {})
	});

	if (!res.ok) {
		const text = await res.text();
		throw new Error(`Excel Graph ${method} ${path} failed: ${res.status} ${text}`);
	}

	if (res.status === 204) {
		return undefined as T;
	}

	return res.json() as Promise<T>;
}

async function createWorkbookSession(
	accessToken: string,
	driveId: string,
	itemId: string
): Promise<string | null> {
	try {
		const session = await workbookRequest<WorkbookSessionInfo>(accessToken, driveId, itemId, 'createSession', {
			method: 'POST',
			body: { persistChanges: true }
		});
		return session.id;
	} catch {
		return null;
	}
}

function normalizeName(value: string): string {
	return value.trim().toLowerCase();
}

function isNonEmptyCell(value: unknown): boolean {
	return value !== null && value !== undefined && String(value).trim() !== '';
}

function columnToLetter(columnNumber: number): string {
	let dividend = columnNumber;
	let columnName = '';
	while (dividend > 0) {
		const modulo = (dividend - 1) % 26;
		columnName = String.fromCharCode(65 + modulo) + columnName;
		dividend = Math.floor((dividend - modulo) / 26);
	}
	return columnName;
}

function buildRangeAddress(startRow: number, startColumn: number, endRow: number, endColumn: number): string {
	return `${columnToLetter(startColumn)}${startRow}:${columnToLetter(endColumn)}${endRow}`;
}

async function listWorkbookWorksheets(
	accessToken: string,
	driveId: string,
	itemId: string,
	sessionId: string | null
): Promise<WorkbookWorksheet[]> {
	const response = await workbookRequest<{ value?: WorkbookWorksheet[] }>(
		accessToken,
		driveId,
		itemId,
		'worksheets?$select=id,name',
		{ sessionId }
	);
	return response.value ?? [];
}

async function getWorksheetUsedRange(
	accessToken: string,
	driveId: string,
	itemId: string,
	worksheetId: string,
	sessionId: string | null
): Promise<WorkbookRangeResponse> {
	return workbookRequest<WorkbookRangeResponse>(
		accessToken,
		driveId,
		itemId,
		`worksheets/${encodeURIComponent(worksheetId)}/usedRange(valuesOnly=true)?$select=values`,
		{ sessionId }
	);
}

async function updateWorksheetRange(
	accessToken: string,
	driveId: string,
	itemId: string,
	worksheetId: string,
	address: string,
	body: unknown,
	sessionId: string | null
): Promise<void> {
	await workbookRequest(
		accessToken,
		driveId,
		itemId,
		`worksheets/${encodeURIComponent(worksheetId)}/range(address='${address}')`,
		{
			method: 'PATCH',
			body,
			sessionId
		}
	);
}

async function updateWorksheetRangeFont(
	accessToken: string,
	driveId: string,
	itemId: string,
	worksheetId: string,
	address: string,
	body: unknown,
	sessionId: string | null
): Promise<void> {
	await workbookRequest(
		accessToken,
		driveId,
		itemId,
		`worksheets/${encodeURIComponent(worksheetId)}/range(address='${address}')/format/font`,
		{
			method: 'PATCH',
			body,
			sessionId
		}
	);
}

function buildPersonBlock(report: WeeklyExcelPersonReport) {
	const totalRows = report.rows.length + 6;
	const values: unknown[][] = Array.from({ length: totalRows }, () => Array.from({ length: 5 }, () => null));
	const numberFormat: (string | null)[][] = Array.from({ length: totalRows }, () => Array.from({ length: 5 }, () => null));

	values[0][0] = report.dateLabel;
	values[1][1] = 'Task';
	values[1][2] = 'Rate';
	values[1][3] = 'Qty';
	values[1][4] = 'Total';

	for (const [index, row] of report.rows.entries()) {
		const targetRow = index + 2;
		values[targetRow][1] = row.label;
		values[targetRow][2] = row.rate;
		values[targetRow][3] = row.qty;
		values[targetRow][4] = row.total;
		numberFormat[targetRow][2] = typeof row.rate === 'number' ? '$#,##0.00' : null;
		numberFormat[targetRow][4] = typeof row.total === 'number' ? '$#,##0.00' : null;
	}

	const subtotalRow = report.rows.length + 2;
	const reimbursementsRow = subtotalRow + 1;
	const milesRow = subtotalRow + 2;
	const grandTotalRow = subtotalRow + 3;

	values[subtotalRow][1] = 'Total, less Reimbursements';
	values[subtotalRow][4] = report.subtotal;
	numberFormat[subtotalRow][4] = '$#,##0.00';

	values[reimbursementsRow][1] = 'Reimbursements';

	values[milesRow][1] = 'Miles';
	values[milesRow][2] = report.mileageRate;
	values[milesRow][3] = report.miles;
	values[milesRow][4] = report.milesTotal;
	numberFormat[milesRow][2] = '$#,##0.00';
	numberFormat[milesRow][4] = '$#,##0.00';

	values[grandTotalRow][1] = 'Total';
	values[grandTotalRow][4] = report.grandTotal;
	numberFormat[grandTotalRow][4] = '$#,##0.00';

	return {
		values,
		numberFormat,
		subtotalRowOffset: subtotalRow,
		reimbursementsRowOffset: reimbursementsRow,
		grandTotalRowOffset: grandTotalRow
	};
}

async function appendPersonReport(
	accessToken: string,
	driveId: string,
	itemId: string,
	worksheetId: string,
	report: WeeklyExcelPersonReport,
	sessionId: string | null
): Promise<'written' | 'duplicate'> {
	const usedRange = await getWorksheetUsedRange(accessToken, driveId, itemId, worksheetId, sessionId);
	const values = Array.isArray(usedRange.values) ? usedRange.values : [];

	let lastNonEmptyRowIndex = -1;
	for (const [index, row] of values.entries()) {
		const cells = Array.isArray(row) ? row : [];
		if (cells.some(isNonEmptyCell)) {
			lastNonEmptyRowIndex = index;
		}
		if (normalizeName(String(cells[0] ?? '')) === normalizeName(report.dateLabel)) {
			return 'duplicate';
		}
	}

	const startRow = lastNonEmptyRowIndex === -1 ? 1 : lastNonEmptyRowIndex + 4;
	const { values: blockValues, numberFormat, subtotalRowOffset, reimbursementsRowOffset, grandTotalRowOffset } =
		buildPersonBlock(report);

	const startAddress = buildRangeAddress(startRow, 1, startRow + blockValues.length - 1, 5);
	await updateWorksheetRange(
		accessToken,
		driveId,
		itemId,
		worksheetId,
		startAddress,
		{
			values: blockValues,
			numberFormat
		},
		sessionId
	);

	await updateWorksheetRangeFont(
		accessToken,
		driveId,
		itemId,
		worksheetId,
		buildRangeAddress(startRow, 1, startRow, 1),
		{ bold: true, size: 12 },
		sessionId
	);

	await updateWorksheetRangeFont(
		accessToken,
		driveId,
		itemId,
		worksheetId,
		buildRangeAddress(startRow + 1, 2, startRow + 1, 5),
		{ italic: true, color: '#888888' },
		sessionId
	);

	if (report.rows.length > 0) {
		await updateWorksheetRangeFont(
			accessToken,
			driveId,
			itemId,
			worksheetId,
			buildRangeAddress(startRow + 2, 2, startRow + 1 + report.rows.length, 5),
			{ bold: true },
			sessionId
		);
	}

	const subtotalRow = startRow + subtotalRowOffset;
	const reimbursementsRow = startRow + reimbursementsRowOffset;
	const grandTotalRow = startRow + grandTotalRowOffset;

	await updateWorksheetRangeFont(
		accessToken,
		driveId,
		itemId,
		worksheetId,
		buildRangeAddress(subtotalRow, 2, subtotalRow, 2),
		{ bold: true },
		sessionId
	);
	await updateWorksheetRangeFont(
		accessToken,
		driveId,
		itemId,
		worksheetId,
		buildRangeAddress(subtotalRow, 5, subtotalRow, 5),
		{ bold: true },
		sessionId
	);
	await updateWorksheetRangeFont(
		accessToken,
		driveId,
		itemId,
		worksheetId,
		buildRangeAddress(reimbursementsRow, 2, reimbursementsRow, 2),
		{ bold: true },
		sessionId
	);
	await updateWorksheetRangeFont(
		accessToken,
		driveId,
		itemId,
		worksheetId,
		buildRangeAddress(grandTotalRow, 2, grandTotalRow, 2),
		{ bold: true },
		sessionId
	);
	await updateWorksheetRangeFont(
		accessToken,
		driveId,
		itemId,
		worksheetId,
		buildRangeAddress(grandTotalRow, 5, grandTotalRow, 5),
		{ bold: true },
		sessionId
	);

	return 'written';
}

/**
 * Append weekly report blocks directly into workbook worksheets using the supported Graph workbook APIs.
 */
export async function appendWeeklyReportToWorkbook(
	accessToken: string,
	payload: WeeklyExcelPersonReport[],
	driveId: string,
	itemId: string
): Promise<AppendWeeklyReportResult> {
	const sessionId = await createWorkbookSession(accessToken, driveId, itemId);
	const worksheets = await listWorkbookWorksheets(accessToken, driveId, itemId, sessionId);
	const worksheetByName = new Map(worksheets.map((sheet) => [normalizeName(sheet.name), sheet]));

	const result: AppendWeeklyReportResult = {
		writtenPeople: [],
		skippedDuplicateWeeks: [],
		skippedMissingSheets: []
	};

	for (const person of payload) {
		const worksheet = worksheetByName.get(normalizeName(person.personName));
		if (!worksheet) {
			result.skippedMissingSheets.push(person.personName);
			continue;
		}

		const status = await appendPersonReport(accessToken, driveId, itemId, worksheet.id, person, sessionId);
		if (status === 'duplicate') {
			result.skippedDuplicateWeeks.push(person.personName);
		} else {
			result.writtenPeople.push(person.personName);
		}
	}

	return result;
}

/**
 * List the user's OneDrive files — used once to find the Excel file's driveId + itemId.
 */
export async function listOneDriveFiles(accessToken: string): Promise<{ id: string; name: string; driveId: string }[]> {
	const res = await fetch(`${GRAPH_BASE}/me/drive/root/children?$select=id,name,parentReference`, {
		headers: { Authorization: `Bearer ${accessToken}` }
	});

	if (!res.ok) {
		const text = await res.text();
		throw new Error(`List files failed: ${res.status} ${text}`);
	}

	const data = await res.json();
	return (data.value ?? []).map((f: { id: string; name: string; parentReference?: { driveId?: string } }) => ({
		id: f.id,
		name: f.name,
		driveId: f.parentReference?.driveId ?? ''
	}));
}
