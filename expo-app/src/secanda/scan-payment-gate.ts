/** One QR starts one operation. Only an explicit new scan may unlock it. */
export class ScanPaymentGate {
  private captured = false;
  private operation: AbortController | null = null;

  capture(payload: string): boolean {
    if (this.captured || this.operation || !payload.trim() || payload.length > 8192) return false;
    this.captured = true;
    return true;
  }

  begin(): AbortController | null {
    if (this.operation) return null;
    this.operation = new AbortController();
    return this.operation;
  }

  finish(controller: AbortController): void {
    if (this.operation === controller) this.operation = null;
  }

  cancel(): void {
    this.operation?.abort();
  }

  reset(): boolean {
    if (this.operation) return false;
    this.captured = false;
    return true;
  }
}
