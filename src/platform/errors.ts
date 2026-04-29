export type PrinterErrorCode =
  | "NOT_FOUND"
  | "ACCESS_DENIED"
  | "TRANSFER_FAILED"
  | "BUSY";

export class PrinterError extends Error {
  constructor(
    public code: PrinterErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PrinterError";
  }
}
