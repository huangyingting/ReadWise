import { ApiError } from "@/lib/errors/api-error";

export class AccountAdmissionError extends ApiError {
  declare readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(status, message, { code });
    this.name = "AccountAdmissionError";
  }
}
