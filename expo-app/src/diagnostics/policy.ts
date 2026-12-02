export function shouldAutoReportApiFailure(status: number | null, cancelledByCaller = false): boolean {
  if (cancelledByCaller) return false;
  return status === null || status >= 500;
}
