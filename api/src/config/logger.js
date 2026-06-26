const { createLogger, format, transports } = require("winston");

const isProd = process.env.NODE_ENV === "production";

const logger = createLogger({
  level: isProd ? "warn" : "debug",
  format: format.combine(
    format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
    format.errors({ stack: true }),
    isProd
      ? format.json()                              // JSON structuré en prod (Loki, Datadog, etc.)
      : format.combine(format.colorize(), format.simple())
  ),
  defaultMeta: { service: "api" },
  transports: [
    new transports.Console(),
    ...(isProd ? [
      new transports.File({ filename: "/var/log/app/error.log", level: "error" }),
      new transports.File({ filename: "/var/log/app/combined.log" }),
    ] : []),
  ],
  // Ne pas crasher si le logger échoue
  exceptionHandlers: [new transports.Console()],
  rejectionHandlers: [new transports.Console()],
});

module.exports = logger;
