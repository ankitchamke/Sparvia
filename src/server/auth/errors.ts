import { NextResponse } from "next/server";

export type AuthHttpStatus = 401 | 403 | 404 | 409;

export class AuthHttpError extends Error {
  readonly status: AuthHttpStatus;
  readonly code: string;

  constructor(status: AuthHttpStatus, code: string, message: string) {
    super(message);
    this.name = "AuthHttpError";
    this.status = status;
    this.code = code;
  }
}

export class UnauthenticatedError extends AuthHttpError {
  constructor(message = "Authentication required") {
    super(401, "UNAUTHENTICATED", message);
    this.name = "UnauthenticatedError";
  }
}

export class ForbiddenError extends AuthHttpError {
  constructor(message = "Permission denied", code = "FORBIDDEN") {
    super(403, code, message);
    this.name = "ForbiddenError";
  }
}

export class NotFoundError extends AuthHttpError {
  constructor(message = "Resource not found", code = "NOT_FOUND") {
    super(404, code, message);
    this.name = "NotFoundError";
  }
}

export class ConflictError extends AuthHttpError {
  constructor(message = "Conflicting application state", code = "CONFLICT") {
    super(409, code, message);
    this.name = "ConflictError";
  }
}

/**
 * Converts auth/authorisation failures into predictable, sanitised HTTP responses
 * without ever exposing database errors, stack traces, or internal config.
 */
export function toAuthErrorResponse(error: unknown): NextResponse {
  if (error instanceof AuthHttpError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status },
    );
  }

  return NextResponse.json(
    { error: "Internal server error", code: "INTERNAL_ERROR" },
    { status: 500 },
  );
}
