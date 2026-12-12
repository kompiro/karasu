// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { CHAT_API_KEY_STORAGE_KEYS, forgetChatApiKey } from "./forget-chat-api-key.js";

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("forgetChatApiKey (#3978)", () => {
  it("removes the Chat API key and its persist setting from localStorage and sessionStorage", () => {
    for (const storage of [localStorage, sessionStorage]) {
      storage.setItem("karasu.ai.anthropic.apiKey", "sk-ant-test");
      storage.setItem("karasu.ai.settings.persist", "local");
    }

    forgetChatApiKey();

    for (const storage of [localStorage, sessionStorage]) {
      for (const key of CHAT_API_KEY_STORAGE_KEYS) {
        expect(storage.getItem(key)).toBeNull();
      }
    }
  });

  it("leaves every other key alone", () => {
    localStorage.setItem("karasu-locale", "ja");
    sessionStorage.setItem("karasu:sidebar:width", "240");

    forgetChatApiKey();

    expect(localStorage.getItem("karasu-locale")).toBe("ja");
    expect(sessionStorage.getItem("karasu:sidebar:width")).toBe("240");
  });

  it("is a no-op when nothing was saved", () => {
    expect(() => forgetChatApiKey()).not.toThrow();
  });

  it("keeps going when a storage throws", () => {
    const throwing = {
      removeItem: () => {
        throw new DOMException("blocked", "SecurityError");
      },
    } as unknown as Storage;
    localStorage.setItem("karasu.ai.anthropic.apiKey", "sk-ant-test");

    expect(() => forgetChatApiKey([throwing, localStorage])).not.toThrow();
    expect(localStorage.getItem("karasu.ai.anthropic.apiKey")).toBeNull();
  });
});
