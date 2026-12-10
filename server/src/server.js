import "dotenv/config";
import app from "./app.js";
import { connectDatabase } from "./config/database.js";

const port = Number(process.env.PORT) || 5000;

app.listen(port, () => {
  console.info(`ClientPulse API listening on port ${port}.`);
  void connectDatabase();
});
