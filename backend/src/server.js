require("dotenv").config();
const app = require("./app");
const connectDB = require("./config/db");
const { startAlertScheduler } = require("./services/webhook.service");

const PORT = process.env.PORT || 5001;

const startServer = async () => {
  try {
    await connectDB();
    startAlertScheduler();

    app.listen(PORT, () => {
      console.log("================================");
      console.log(`  Server running on port ${PORT}`);
      console.log(`  API Base: http://localhost:${PORT}/api`);
    });
  } catch (error) {
    console.error("Failed to start server:", error.message);
    process.exit(1);
  }
};

startServer();