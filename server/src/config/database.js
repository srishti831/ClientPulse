import mongoose from "mongoose";

const connectionState = {
  0: "disconnected",
  1: "connected",
  2: "connecting",
  3: "disconnecting",
};

export function getDatabaseStatus() {
  return connectionState[mongoose.connection.readyState] ?? "unknown";
}

export async function connectDatabase(uri = process.env.MONGODB_URI) {
  if (!uri) {
    console.warn("MONGODB_URI is not set; starting without a database connection.");
    return;
  }

  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    console.info("Connected to MongoDB.");
  } catch (error) {
    console.error(`MongoDB connection failed: ${error.message}`);
  }
}
