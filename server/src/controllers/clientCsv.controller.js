import { rm, stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { CLIENT_CSV_MAX_FILE_SIZE_BYTES } from "../constants/clientCsv.js";
import {
  ClientCsvError,
  importClientsFromCsv,
  streamClientsAsCsv,
} from "../services/clientCsv.service.js";

export async function exportClientsCsv(request, response, next) {
  response.setHeader("Content-Type", "text/csv; charset=utf-8");
  response.setHeader(
    "Content-Disposition",
    'attachment; filename="clientpulse-clients.csv"',
  );

  try {
    await pipeline(
      Readable.from(streamClientsAsCsv(request.user.workspace)),
      response,
    );
  } catch (error) {
    if (response.headersSent) {
      response.destroy(error);
      return;
    }
    return next(error);
  }
}

export async function importClientsCsv(request, response, next) {
  if (!request.file) {
    return response.status(400).json({
      status: "error",
      message: "Upload a CSV file using the multipart field name 'file'.",
    });
  }

  let result;
  try {
    const fileStats = await stat(request.file.path);
    if (fileStats.size === 0) {
      throw new ClientCsvError(400, "CSV file is empty.");
    }
    if (fileStats.size > CLIENT_CSV_MAX_FILE_SIZE_BYTES) {
      throw new ClientCsvError(413, "CSV file exceeds the 2 MB upload limit.");
    }

    result = await importClientsFromCsv(
      request.file.path,
      request.user.workspace,
      request.user._id,
    );
  } catch (error) {
    if (error instanceof ClientCsvError) {
      return response.status(error.statusCode).json({ status: "error", message: error.message });
    }
    return next(error);
  } finally {
    try {
      await rm(request.file.path, { force: true });
    } catch (cleanupError) {
      console.error("Failed to remove a temporary ClientPulse CSV upload.", cleanupError);
    }
  }

  return response.status(200).json({
    message: "Client CSV import completed.",
    ...result,
  });
}
