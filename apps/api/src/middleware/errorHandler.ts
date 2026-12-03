import type { NextFunction, Request, Response } from "express";
import { logger } from "../lib/logger.js";
import { AppError } from "./validate.js";

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }

  const message = err instanceof Error ? err.message : "Unexpected server error";
  logger.error("Unhandled API error", { message });
  res.status(500).json({ error: "An internal error occurred. Please try again." });
}
