/**
 * The keys the removed Chat panel stored its Anthropic API key and its
 * "persist across sessions" choice under (#3978).
 */
export const CHAT_API_KEY_STORAGE_KEYS = [
  "karasu.ai.anthropic.apiKey",
  "karasu.ai.settings.persist",
] as const;

/**
 * Delete the API key a user saved for the removed Chat panel, so an unused
 * secret does not stay in the browser in plain text. Runs on every start;
 * a missing key is a no-op.
 *
 * Storage is per origin: this reaches only the origin the app is opened on.
 * A key saved on another origin stays there until the app is opened on it.
 *
 * Temporary: kompiro decided to keep this for about six months after the
 * removal ships and then delete it. Tracked in #4004.
 */
export function forgetChatApiKey(storages: readonly Storage[] = defaultStorages()): void {
  for (const storage of storages) {
    for (const key of CHAT_API_KEY_STORAGE_KEYS) {
      try {
        storage.removeItem(key);
      } catch {
        // Storage can throw (blocked storage, some private modes). The
        // cleanup is best effort and must never stop the app from starting.
      }
    }
  }
}

function defaultStorages(): Storage[] {
  const storages: Storage[] = [];
  // Reading the property itself can throw when storage is blocked.
  try {
    storages.push(window.localStorage);
  } catch {
    // ignore
  }
  try {
    storages.push(window.sessionStorage);
  } catch {
    // ignore
  }
  return storages;
}
