import { useState } from "react";
import RecordDialog from "./RecordDialog.jsx";

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 1000;
const MAX_RECORD_BYTES = 16 * 1024;
const CSV_COLUMNS = ["companyName", "email", "phoneNumber", "website", "address", "contractRenewalDate"];
const CSV_MIME_TYPES = new Set(["text/csv", "application/csv", "application/vnd.ms-excel"]);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const FIELD_MAX_LENGTHS = { companyName: 160, email: 254, phoneNumber: 50, website: 2048, address: 500 };

function parseCsvRecords(source) {
  const text = source.startsWith("\uFEFF") ? source.slice(1) : source;
  const records = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  let afterQuote = false;
  let touched = false;

  function finishRow() {
    row.push(field);
    if (touched || row.length > 1 || row.some((value) => value.length > 0)) records.push(row);
    row = [];
    field = "";
    inQuotes = false;
    afterQuote = false;
    touched = false;
  }

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (inQuotes) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
          afterQuote = true;
        }
      } else {
        field += character;
      }
      continue;
    }

    if (afterQuote) {
      if (character === ",") {
        row.push(field);
        field = "";
        afterQuote = false;
        touched = true;
      } else if (character === "\n" || character === "\r") {
        if (character === "\r" && text[index + 1] === "\n") index += 1;
        finishRow();
      } else {
        throw new Error("CSV contains invalid text after a quoted value.");
      }
      continue;
    }

    if (character === '"') {
      if (field.length > 0) throw new Error("CSV contains invalid quoting in an unquoted value.");
      inQuotes = true;
      touched = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
      touched = true;
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      finishRow();
    } else {
      field += character;
      touched = true;
    }
  }

  if (inQuotes) throw new Error("CSV has an unterminated quoted value.");
  if (touched || row.length > 0 || field.length > 0 || afterQuote) finishRow();
  return records;
}

function validateIsoDate(value) {
  if (!DATE_ONLY_PATTERN.test(value) && !DATE_TIME_PATTERN.test(value)) return false;
  const date = new Date(value);
  const calendarDate = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && !Number.isNaN(calendarDate.getTime()) && calendarDate.toISOString().slice(0, 10) === value.slice(0, 10);
}

function validateRow(row) {
  for (const [field, maxLength] of Object.entries(FIELD_MAX_LENGTHS)) {
    if ((row[field] || "").length > maxLength) return `${field} exceeds ${maxLength} characters.`;
  }
  if (!row.companyName) return "companyName is required.";
  if (row.email && !EMAIL_PATTERN.test(row.email)) return "email must be a valid email address.";
  if (row.contractRenewalDate && !validateIsoDate(row.contractRenewalDate)) return "contractRenewalDate must be a valid ISO date or date-time.";
  return "";
}

function createPreview(records, clients) {
  if (records.length < 2) throw new Error("CSV must include a header row and at least one client row.");
  const headers = records[0].map((header) => header.trim());
  if (headers.some((header) => !header)) throw new Error("CSV headers cannot be empty.");
  if (new Set(headers).size !== headers.length) throw new Error("CSV headers cannot contain duplicate columns.");
  const unsupported = headers.filter((header) => !CSV_COLUMNS.includes(header));
  if (unsupported.length) throw new Error(`Unsupported CSV column(s): ${unsupported.join(", ")}. Workspace and system fields cannot be imported.`);
  if (!headers.includes("companyName")) throw new Error("CSV must include the required companyName column.");

  const rows = records.slice(1);
  if (rows.length > MAX_ROWS) throw new Error(`CSV contains more than the ${MAX_ROWS} row upload limit.`);
  if (rows.length === 0) throw new Error("CSV contains a header but no client rows.");

  const existingEmails = new Set(clients.map((client) => String(client.email || "").trim().toLowerCase()).filter(Boolean));
  const seenEmails = new Set();
  const previewRows = rows.map((cells, index) => {
    const rowNumber = index + 2;
    if (cells.length !== headers.length) throw new Error(`CSV row ${rowNumber} has ${cells.length} columns; expected ${headers.length}.`);
    if (new TextEncoder().encode(cells.join(",")).byteLength > MAX_RECORD_BYTES) throw new Error(`CSV row ${rowNumber} exceeds the 16 KB record limit.`);
    const data = Object.fromEntries(headers.map((header, headerIndex) => [header, cells[headerIndex].trim()]));
    if (Object.values(data).some((value) => value.includes("\0"))) throw new Error(`CSV row ${rowNumber} contains invalid binary data.`);
    const row = { ...data, email: (data.email || "").toLowerCase() };
    let reason = validateRow(row);
    if (!reason && row.email) {
      if (seenEmails.has(row.email)) reason = "Duplicate email in this CSV file.";
      else {
        seenEmails.add(row.email);
        if (existingEmails.has(row.email)) reason = "Email already exists in this workspace.";
      }
    }
    return { rowNumber, companyName: row.companyName || "", email: row.email || "", reason, data: row };
  });
  const skippedCount = previewRows.filter((row) => row.reason).length;
  return { headers, rows: previewRows, totalRows: previewRows.length, skippedCount, importCount: previewRows.length - skippedCount };
}

async function responseError(response) {
  try {
    const payload = await response.json();
    if (payload?.message) return payload.message;
  } catch { /* a proxy may return non-JSON errors */ }
  return `Request failed with status ${response.status}.`;
}

function safeDownloadName(disposition) {
  const match = disposition?.match(/filename\s*=\s*"?([^";]+)"?/i);
  const proposed = match?.[1]?.trim() || "clientpulse-clients.csv";
  return proposed.replace(/[\\/:*?"<>|\r\n\u0000-\u001f]/g, "_");
}

function getRequestError(error, fallback) {
  if (error instanceof TypeError) return "Unable to connect to ClientPulse. Check that the backend is running and try again.";
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function ClientCsvTools({ token, clients, clientsLoading, clientsError, onImportComplete }) {
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [exportMessage, setExportMessage] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState("");
  const [importResult, setImportResult] = useState(null);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [inputKey, setInputKey] = useState(0);

  async function exportClients() {
    setIsExporting(true);
    setExportError("");
    setExportMessage("");
    try {
      const response = await fetch("/api/clients/export", { headers: { Authorization: `Bearer ${token}`, Accept: "text/csv" } });
      if (!response.ok) throw new Error(await responseError(response));
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = safeDownloadName(response.headers.get("Content-Disposition"));
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setExportMessage("Your workspace clients CSV has been downloaded.");
    } catch (error) {
      setExportError(getRequestError(error, "CSV export failed. Please try again."));
    } finally {
      setIsExporting(false);
    }
  }

  async function selectFile(file) {
    setSelectedFile(null);
    setPreview(null);
    setPreviewError("");
    setImportError("");
    setImportResult(null);
    if (!file) return;
    setSelectedFile(file);
    setIsAnalyzing(true);
    try {
      if (!file.name.toLowerCase().endsWith(".csv")) throw new Error("Choose a .csv file.");
      if (file.size === 0) throw new Error("CSV file is empty.");
      if (file.size > MAX_FILE_BYTES) throw new Error("CSV file exceeds the 2 MB upload limit.");
      if (!CSV_MIME_TYPES.has(file.type.toLowerCase())) throw new Error("Only CSV files with a CSV content type are accepted.");
      if (clientsLoading) throw new Error("Wait for the workspace client list to finish loading before previewing duplicates.");
      if (clientsError) throw new Error("Workspace clients could not be loaded, so duplicate emails can’t be previewed. Retry the client list and try again.");
      const bytes = await file.arrayBuffer();
      let text;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw new Error("CSV must contain valid UTF-8 text.");
      }
      if (!text.trim()) throw new Error("CSV file is empty.");
      if (text.includes("\0")) throw new Error("CSV contains invalid binary data.");
      const records = parseCsvRecords(text);
      const nextPreview = createPreview(records, clients);
      setPreview(nextPreview);
    } catch (error) {
      setPreviewError(error instanceof Error ? error.message : "CSV file could not be validated.");
    } finally {
      setIsAnalyzing(false);
    }
  }

  async function importClients() {
    if (!selectedFile || !preview || preview.importCount === 0 || clientsLoading || clientsError) return;
    setIsImporting(true);
    setImportError("");
    setShowConfirmation(false);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile, selectedFile.name);
      const response = await fetch("/api/clients/import", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        body: formData,
      });
      let result;
      try { result = await response.json(); } catch { result = null; }
      if (!response.ok) throw new Error(result?.message || `Import failed with status ${response.status}.`);
      if (!result?.summary || !Array.isArray(result?.skippedRows)) throw new Error("The server returned an incomplete import summary.");
      setImportResult(result);
      setSelectedFile(null);
      setPreview(null);
      setInputKey((value) => value + 1);
      onImportComplete?.();
    } catch (error) {
      setImportError(getRequestError(error, "Client import failed. Please try again."));
    } finally {
      setIsImporting(false);
    }
  }

  function resetFile() {
    setSelectedFile(null);
    setPreview(null);
    setPreviewError("");
    setImportError("");
    setImportResult(null);
    setInputKey((value) => value + 1);
  }

  const visiblePreviewRows = preview?.rows || [];
  const importSummary = importResult?.summary;

  return (
    <section className="client-csv-panel" aria-label="Client CSV import and export">
      <div className="client-csv-panel-heading"><div><span className="panel-eyebrow">BULK CLIENT TOOLS</span><h2>Import & export</h2><p>Move workspace clients with a CSV file.</p></div><span className="client-csv-lock" title="Workspace scoped and protected by your role" aria-label="Workspace scoped">CSV</span></div>
      <div className="client-csv-actions">
        <div className="client-csv-action-card"><div><strong>Export clients</strong><p>Download all clients in this workspace as a CSV file.</p></div><button className="secondary-button csv-export-button" type="button" onClick={exportClients} disabled={isExporting}>{isExporting ? <><span className="spinner spinner-dark" /> Preparing…</> : <>Download CSV <span aria-hidden="true">↓</span></>}</button></div>
        <div className="client-csv-action-card"><div><strong>Import clients</strong><p>Preview up to {MAX_ROWS.toLocaleString()} rows before adding them.</p></div><label className={`secondary-button csv-file-button${clientsLoading || Boolean(clientsError) || isAnalyzing ? " csv-file-disabled" : ""}`} htmlFor="clients-csv-file">{isAnalyzing ? <><span className="spinner spinner-dark" /> Checking…</> : <>Choose CSV <span aria-hidden="true">↑</span></>}<input key={inputKey} id="clients-csv-file" type="file" accept=".csv,text/csv,application/csv,application/vnd.ms-excel" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void selectFile(file); }} disabled={clientsLoading || Boolean(clientsError) || isAnalyzing || isImporting} /></label></div>
      </div>
      <p className="client-csv-columns">Expected columns: <code>companyName, email, phoneNumber, website, address, contractRenewalDate</code>. Only <code>companyName</code> is required.</p>
      {exportError && <div className="csv-inline-alert" role="alert">{exportError}</div>}
      {exportMessage && <div className="csv-inline-success" role="status">{exportMessage}</div>}
      {previewError && <div className="csv-inline-alert" role="alert">{previewError}</div>}
      {importError && <div className="csv-inline-alert" role="alert">{importError}</div>}

      {preview && <div className="csv-preview-panel">
        <div className="csv-preview-heading"><div><strong>Preview: {selectedFile?.name}</strong><span>{preview.totalRows} rows · {preview.importCount} ready · {preview.skippedCount} will be skipped</span></div><button type="button" className="csv-remove-file" onClick={resetFile} disabled={isImporting}>Remove file</button></div>
        {preview.importCount === 0 && <div className="csv-inline-alert" role="alert">There are no importable rows. Fix the skipped rows and upload a corrected CSV.</div>}
        <div className="csv-preview-table-wrap"><table className="csv-preview-table"><thead><tr><th>Row</th><th>Company</th><th>Email</th><th>Phone</th><th>Website</th><th>Address</th><th>Renewal date</th><th>Preview result</th></tr></thead><tbody>{visiblePreviewRows.map((row) => <tr key={row.rowNumber} className={row.reason ? "csv-row-skipped" : "csv-row-ready"}><td>{row.rowNumber}</td><td>{row.companyName || "—"}</td><td>{row.email || "—"}</td><td>{row.data.phoneNumber || "—"}</td><td>{row.data.website || "—"}</td><td>{row.data.address || "—"}</td><td>{row.data.contractRenewalDate || "—"}</td><td>{row.reason ? <span className="csv-row-reason">Skip · {row.reason}</span> : <span className="csv-row-ok">Ready to import</span>}</td></tr>)}</tbody></table></div>
        <div className="csv-preview-footer"><span>Imports are assigned to your current workspace. Workspace IDs in CSV files aren’t accepted.</span><button className="primary-button" type="button" onClick={() => setShowConfirmation(true)} disabled={preview.importCount === 0 || isImporting || isAnalyzing}>{isImporting ? <><span className="spinner" /> Importing…</> : <>Import {preview.importCount} clients <span aria-hidden="true">→</span></>}</button></div>
      </div>}

      {importResult && importSummary && <div className="csv-import-result" role="status"><div className="csv-result-summary"><span className="csv-result-check" aria-hidden="true">✓</span><div><strong>Import complete</strong><span>{importSummary.importedCount} imported · {importSummary.skippedCount} skipped · {importSummary.totalRows} rows total</span></div></div>{importResult.skippedRows.length > 0 && <details className="csv-skipped-details"><summary>View skipped rows and reasons ({importResult.skippedRows.length})</summary><ul>{importResult.skippedRows.map((row) => <li key={`${row.row}-${row.reason}`}><strong>Row {row.row}:</strong> {row.reason}</li>)}</ul></details>}</div>}

      {showConfirmation && preview && <RecordDialog title="Start client import?" description="Review the import totals before sending these rows to your workspace." onClose={() => setShowConfirmation(false)}><div className="csv-confirmation-content"><p><strong>{preview.importCount}</strong> client {preview.importCount === 1 ? "record is" : "records are"} ready to import. <strong>{preview.skippedCount}</strong> {preview.skippedCount === 1 ? "row will" : "rows will"} be skipped.</p><p>Only ready rows will be added. The server will check workspace duplicates again before saving.</p><div className="record-form-actions"><button className="secondary-button" type="button" onClick={() => setShowConfirmation(false)}>Review file</button><button className="primary-button" type="button" onClick={() => void importClients()} disabled={isImporting}>{isImporting ? "Importing…" : "Confirm import"}</button></div></div></RecordDialog>}
    </section>
  );
}
