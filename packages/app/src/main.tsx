import "./monaco-setup.js";
import { mountApp } from "./mount-app.js";
import { forgetChatApiKey } from "./utils/forget-chat-api-key.js";

// The Chat panel was removed (#3978); delete an API key a user saved for it.
// Temporary, see #4004.
forgetChatApiKey();

mountApp();
