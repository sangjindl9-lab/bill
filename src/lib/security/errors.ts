export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export const badRequest = (message: string, code?: string) => new HttpError(400, message, code);
export const unauthorized = (message = "접근 권한이 없습니다.", code = "unauthorized") =>
  new HttpError(401, message, code);
export const forbidden = (message = "이 프로젝트에 접근할 수 없습니다.") => new HttpError(403, message, "forbidden");
export const notFound = (message = "찾을 수 없습니다.") => new HttpError(404, message, "not_found");
export const conflict = (message: string, code?: string) => new HttpError(409, message, code);
export const tooLarge = (message: string) => new HttpError(413, message, "too_large");
export const unprocessable = (message: string, code?: string) => new HttpError(422, message, code);
export const paymentRequired = (message: string, code = "budget_exceeded") => new HttpError(402, message, code);
