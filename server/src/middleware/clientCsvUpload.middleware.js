import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import multer from "multer";
import { CLIENT_CSV_MAX_FILE_SIZE_BYTES } from "../constants/clientCsv.js";

const acceptedMimeTypes = new Set([
  "text/csv",
  "application/csv",
  "application/vnd.ms-excel",
]);

const storage = multer.diskStorage({
  destination: os.tmpdir(),
  filename(_request, _file, callback) {
    callback(null, `clientpulse-${crypto.randomUUID()}.csv`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: CLIENT_CSV_MAX_FILE_SIZE_BYTES,
    files: 1,
    fields: 0,
    parts: 1,
    fieldNameSize: 64,
  },
  fileFilter(_request, file, callback) {
    const originalName = typeof file.originalname === "string" ? file.originalname : "";
    const mimeType = typeof file.mimetype === "string" ? file.mimetype.toLowerCase() : "";
    const extension = path.extname(path.basename(originalName)).toLowerCase();
    if (extension !== ".csv" || !acceptedMimeTypes.has(mimeType)) {
      const error = new Error("Only CSV files with a CSV content type are accepted.");
      error.statusCode = 415;
      callback(error);
      return;
    }
    callback(null, true);
  },
});

function multerErrorMessage(error) {
  if (error.code === "LIMIT_FILE_SIZE") {
    return {
      statusCode: 413,
      message: "CSV file exceeds the 2 MB upload limit.",
    };
  }
  if (error.code === "LIMIT_UNEXPECTED_FILE") {
    return {
      statusCode: 400,
      message: "Upload one CSV file using the multipart field name 'file'.",
    };
  }
  if (error.code === "LIMIT_FIELD_COUNT" || error.code === "LIMIT_PART_COUNT") {
    return {
      statusCode: 400,
      message: "Upload only one file and no additional form fields.",
    };
  }
  return {
    statusCode: 400,
    message: "The CSV upload could not be processed.",
  };
}

export function uploadClientCsv(request, response, next) {
  upload.single("file")(request, response, (error) => {
    if (!error) return next();

    if (error instanceof multer.MulterError) {
      const result = multerErrorMessage(error);
      return response.status(result.statusCode).json({
        status: "error",
        message: result.message,
      });
    }

    if (error.statusCode) {
      return response.status(error.statusCode).json({ status: "error", message: error.message });
    }
    return next(error);
  });
}
