import type { NextFunction, Request, Response } from "express";
import type { z } from "zod";

import type { User } from "./users.js";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const currentUser = (req: Request): User => {
  if (!req.user) throw new HttpError(401, "Nicht angemeldet");
  return req.user;
};

export function uuidParam(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== "string" || !UUID_RE.test(value)) throw new HttpError(404, "Nicht gefunden");
  return value;
}

export function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) throw new HttpError(400, result.error.issues.map((i) => i.message).join(", "));
  return result.data;
}

type Handler = (req: Request, res: Response) => Promise<void>;

export const handle =
  (fn: Handler) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      next(err);
    }
  };
