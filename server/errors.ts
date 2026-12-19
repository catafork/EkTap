/** Every refusal the API gives, in one shape: { error: "CODE", message: "plain words" }. */

import type { ErrorRequestHandler, RequestHandler, Response } from 'express';
import type { ApiError, ErrorCode } from '../shared/api.js';

const STATUS: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  INVALID_CARD_ID: 400,
  INVALID_TIER: 400,
  INVALID_TIER_EXPIRY: 400,
  INVALID_AMOUNT: 400,
  INVALID_REASON: 400,
  BALANCE_CAP_EXCEEDED: 400,
  UNKNOWN_ROLE: 400,
  NOT_AN_OWNER: 400,
  BAD_SIGNATURE: 400,
  PROVIDER_NOT_AVAILABLE: 400,
  INVALID_PHOTO: 400,
  NOT_SIGNED_IN: 401,
  NOT_PAIRED: 401,
  UNKNOWN_CODE_OR_BUS: 401,
  WRONG_ROLE: 403,
  DEVICE_REVOKED: 403,
  NOT_FOUND: 404,
  NO_SUCH_PROFILE: 404,
  UNKNOWN_CARD: 404,
  UNKNOWN_OPERATOR: 404,
  UNKNOWN_ROUTE: 404,
  UNKNOWN_FARE_TABLE: 404,
  UNKNOWN_VEHICLE: 404,
  UNKNOWN_DRIVER: 404,
  UNKNOWN_PHONE: 404,
  UNKNOWN_TRIP: 404,
  UNKNOWN_CARD_OR_CODE: 404,
  UNKNOWN_TOP_UP: 404,
  UNKNOWN_PAYOUT: 404,
  UNKNOWN_VERIFICATION: 404,
  UNKNOWN_ANOMALY: 404,
  UNKNOWN_REPLACEMENT: 404,
  CARD_ALREADY_REGISTERED: 409,
  LAST_ADMIN: 409,
  FARE_TABLE_IN_USE: 409,
  FARE_DATE_TAKEN: 409,
  PLATE_TAKEN: 409,
  VEHICLE_RETIRED: 409,
  DRIVER_DISABLED: 409,
  CARD_HAS_HOLDER: 409,
  CARD_BLOCKED: 409,
  TOP_UP_NOT_HELD: 409,
  PAYOUT_FAILED: 409,
  ALREADY_APPLIED: 409,
  CARD_TAKEN: 409,
  ALREADY_DECIDED: 409,
  CARD_CHANGED_HANDS: 409,
  ANOMALY_CLOSED: 409,
  CARD_REPLACED: 409,
  TOO_EARLY: 409,
  TOO_LARGE: 413,
  TOO_MANY_TRIES: 429,
  SERVER_ERROR: 500,
  PROVIDER_UNREACHABLE: 502,
  PHOTOS_NOT_AVAILABLE: 503,
};

/** A request that cannot be carried out. Throw it from any route. */
export class ApiProblem extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode, message: string, status = STATUS[code]) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** Postgres's code for a row that breaks a unique index. */
export const UNIQUE_VIOLATION = '23505';

/** What Postgres said, when it was Postgres. Drizzle wraps its errors and repeats the query's data. */
export function causeOf(error: unknown): { code?: unknown; message?: string } {
  const { cause } = error as { cause?: object };
  return cause ?? (error as Error);
}

/** Express itself refuses a body that is not JSON, or is too big, with an error that has a 4xx status. */
function asProblem(error: unknown): ApiProblem {
  if (error instanceof ApiProblem) return error;
  const { status } = error as { status?: number };
  if (status === 413) return new ApiProblem('TOO_LARGE', 'That is too much data for one request.');
  if (status !== undefined && status >= 400 && status < 500) {
    return new ApiProblem('BAD_REQUEST', 'The request could not be read. Is the body valid JSON?');
  }
  console.error(error);
  // Codes starting 22 mean Postgres was given a value it cannot hold.
  if (String(causeOf(error).code).startsWith('22')) {
    return new ApiProblem('BAD_REQUEST', 'The request has a value in it that cannot be used.');
  }
  return new ApiProblem('SERVER_ERROR', 'Something broke on the server. Try again.');
}

export const answerNoRoute: RequestHandler = () => {
  throw new ApiProblem('NOT_FOUND', 'There is nothing at this address.');
};

export const answerError: ErrorRequestHandler = (error, _req, res: Response<ApiError>, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  const { code, message, status } = asProblem(error);
  res.status(status).json({ error: code, message });
};
