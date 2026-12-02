export async function deviceToken(_isCurrent: () => boolean): Promise<string | null> {
  return null;
}
export const pushEnvironment = "development";
export function observePush(_onToken: () => void, _onResults: () => void) {
  return () => {};
}
