import { createReadStream } from "node:fs";
import { TextDecoder } from "node:util";
import { parse } from "csv-parse";
import Client from "../models/Client.js";
import { recordActivity } from "./activityLog.service.js";
import {
  CLIENT_CSV_COLUMNS,
  CLIENT_CSV_MAX_RECORD_SIZE_BYTES,
  CLIENT_CSV_MAX_ROWS,
} from "../constants/clientCsv.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_COLUMNS = new Set(CLIENT_CSV_COLUMNS);
const FIELD_MAX_LENGTHS = {
  companyName: 160,
  email: 254,
  phoneNumber: 50,
  website: 2048,
  address: 500,
};
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export class ClientCsvError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "ClientCsvError";
    this.statusCode = statusCode;
  }
}

function validateHeaders(cells) {
  if (!Array.isArray(cells) || cells.length === 0) {
    throw new ClientCsvError(400, "CSV must start with a header row.");
  }

  const headers = cells.map((cell) => cell.trim());
  if (headers.some((header) => !header)) {
    throw new ClientCsvError(400, "CSV headers cannot be empty.");
  }
  if (new Set(headers).size !== headers.length) {
    throw new ClientCsvError(400, "CSV headers cannot contain duplicate columns.");
  }

  const unsupportedColumns = headers.filter((header) => !ALLOWED_COLUMNS.has(header));
  if (unsupportedColumns.length > 0) {
    throw new ClientCsvError(
      400,
      `Unsupported CSV column(s): ${unsupportedColumns.join(", ")}. Workspace and system fields cannot be imported.`,
    );
  }
  if (!headers.includes("companyName")) {
    throw new ClientCsvError(400, "CSV must include the required companyName column.");
  }
  return headers;
}

function parseRenewalDate(value) {
  if (!DATE_ONLY_PATTERN.test(value) && !DATE_TIME_PATTERN.test(value)) return null;

  const date = new Date(value);
  const calendarDate = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  if (
    Number.isNaN(date.getTime()) ||
    Number.isNaN(calendarDate.getTime()) ||
    calendarDate.toISOString().slice(0, 10) !== value.slice(0, 10)
  ) {
    return null;
  }
  return date;
}

function validateClientRow(cells, headers, rowNumber) {
  if (cells.length !== headers.length) {
    throw new ClientCsvError(
      400,
      `CSV row ${rowNumber} has ${cells.length} columns; expected ${headers.length}.`,
    );
  }

  const row = Object.fromEntries(headers.map((header, index) => [header, cells[index].trim()]));
  if (Object.values(row).some((value) => value.includes("\0"))) {
    throw new ClientCsvError(400, `CSV row ${rowNumber} contains invalid binary data.`);
  }

  for (const [field, maxLength] of Object.entries(FIELD_MAX_LENGTHS)) {
    if ((row[field] ?? "").length > maxLength) {
      return { error: `${field} exceeds ${maxLength} characters.` };
    }
  }

  if (!row.companyName) return { error: "companyName is required." };
  if (row.email && !EMAIL_PATTERN.test(row.email)) {
    return { error: "email must be a valid email address." };
  }

  const values = {};
  for (const field of ["companyName", "email", "phoneNumber", "website", "address"]) {
    if (Object.hasOwn(row, field)) {
      values[field] = field === "email" ? row[field].toLowerCase() : row[field];
    }
  }
  if (row.contractRenewalDate) {
    const renewalDate = parseRenewalDate(row.contractRenewalDate);
    if (!renewalDate) {
      return {
        error: "contractRenewalDate must be a valid ISO date or date-time.",
      };
    }
    values.contractRenewalDate = renewalDate;
  }

  return { values };
}

async function assertUtf8File(filePath) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    for await (const chunk of createReadStream(filePath)) {
      decoder.decode(chunk, { stream: true });
    }
    decoder.decode();
  } catch (error) {
    if (error instanceof TypeError) {
      throw new ClientCsvError(400, "CSV must contain valid UTF-8 text.");
    }
    throw error;
  }
}

async function* readCsvRecords(filePath) {
  const input = createReadStream(filePath);
  const parser = input.pipe(
    parse({
      bom: true,
      skip_empty_lines: true,
      relax_column_count: true,
      max_record_size: CLIENT_CSV_MAX_RECORD_SIZE_BYTES,
    }),
  );

  try {
    for await (const record of parser) yield record;
  } finally {
    input.destroy();
    parser.destroy();
  }
}

function mapCsvParserError(error) {
  if (error instanceof ClientCsvError) return error;
  if (typeof error.code === "string" && error.code.startsWith("CSV_")) {
    if (error.code === "CSV_MAX_RECORD_SIZE") {
      return new ClientCsvError(
        400,
        `A CSV record exceeds the ${CLIENT_CSV_MAX_RECORD_SIZE_BYTES / 1024} KB record limit.`,
      );
    }
    return new ClientCsvError(400, "CSV content is malformed. Check the quoting and separators.");
  }
  return error;
}

async function inspectCsv(filePath) {
  await assertUtf8File(filePath);

  let headers = null;
  let totalRows = 0;
  const emails = new Set();
  const rowErrors = new Map();

  try {
    for await (const cells of readCsvRecords(filePath)) {
      if (!headers) {
        headers = validateHeaders(cells);
        continue;
      }

      totalRows += 1;
      const rowNumber = totalRows + 1;
      if (totalRows > CLIENT_CSV_MAX_ROWS) {
        throw new ClientCsvError(
          413,
          `CSV contains more than the ${CLIENT_CSV_MAX_ROWS} row upload limit.`,
        );
      }

      const { values, error } = validateClientRow(cells, headers, rowNumber);
      if (error) {
        rowErrors.set(rowNumber, error);
      } else if (values.email) {
        emails.add(values.email);
      }
    }
  } catch (error) {
    throw mapCsvParserError(error);
  }

  if (!headers) throw new ClientCsvError(400, "CSV must contain a header row.");
  if (totalRows === 0) throw new ClientCsvError(400, "CSV contains a header but no client rows.");

  return { headers, totalRows, emails, rowErrors };
}

export async function importClientsFromCsv(filePath, workspace, performedBy) {
  const inspection = await inspectCsv(filePath);
  const { headers, totalRows, emails, rowErrors } = inspection;
  const existingClients = emails.size > 0
    ? await Client.find({ workspace, email: { $in: [...emails] } }).select("email").lean()
    : [];
  const existingEmails = new Set(existingClients.map((client) => client.email.toLowerCase()));
  const seenEmails = new Set();
  const skippedByRow = new Map(rowErrors);
  const importedRows = [];
  let activeHeaders = null;
  let rowNumber = 0;

  try {
    for await (const cells of readCsvRecords(filePath)) {
      if (!activeHeaders) {
        activeHeaders = validateHeaders(cells);
        continue;
      }

      rowNumber += 1;
      const currentRowNumber = rowNumber + 1;
      if (skippedByRow.has(currentRowNumber)) continue;

      const { values } = validateClientRow(cells, headers, currentRowNumber);
      if (values.email) {
        if (seenEmails.has(values.email)) {
          skippedByRow.set(currentRowNumber, "Duplicate email in this CSV file.");
          continue;
        }
        seenEmails.add(values.email);
        if (existingEmails.has(values.email)) {
          skippedByRow.set(currentRowNumber, "Email already exists in this workspace.");
          continue;
        }
      }

      const client = await Client.create({
        ...values,
        workspace,
        createdBy: performedBy,
        assignedEmployees: [performedBy],
      });
      await recordActivity({
        workspace,
        performedBy,
        actionType: "created",
        recordType: "client",
        recordId: client._id,
        changedFields: Object.keys(values),
        description: "Client imported from CSV.",
      });
      importedRows.push({ row: currentRowNumber, clientId: client._id });
    }
  } catch (error) {
    throw mapCsvParserError(error);
  }

  const skippedRows = [...skippedByRow.entries()]
    .map(([row, reason]) => ({ row, reason }))
    .sort((left, right) => left.row - right.row);

  return {
    summary: {
      totalRows,
      importedCount: importedRows.length,
      skippedCount: skippedRows.length,
    },
    importedRows,
    skippedRows,
  };
}

function escapeCsvCell(value) {
  let cell = value instanceof Date ? value.toISOString() : value == null ? "" : String(value);
  if (/^[\s\u0000-\u001f]*[=+\-@]/u.test(cell)) {
    cell = `'${cell}`;
  }
  return `"${cell.replaceAll('"', '""')}"`;
}

function formatCsvRow(values) {
  return `${values.map(escapeCsvCell).join(",")}\r\n`;
}

export async function* streamClientsAsCsv(workspace) {
  yield `\uFEFF${formatCsvRow(CLIENT_CSV_COLUMNS)}`;

  const cursor = Client.find({ workspace })
    .select(CLIENT_CSV_COLUMNS.join(" "))
    .sort({ companyName: 1, _id: 1 })
    .cursor({ batchSize: 100 });

  try {
    for await (const client of cursor) {
      yield formatCsvRow(CLIENT_CSV_COLUMNS.map((field) => client[field]));
    }
  } finally {
    await cursor.close();
  }
}
