import { defineConfig } from "@playwright/test";
export default defineConfig({
  timeout: 45000,
  use: {
    channel: "chrome",
    actionTimeout: 4000,
    screenshot: "only-on-failure",
  },
});
