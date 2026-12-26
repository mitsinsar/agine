import { defineConfig } from "vitest/config";
export default defineConfig({ test: { include: ["tests/**/*.test.ts"], testTimeout: process.env.GALLIUM_DRIVER ? 300_000 : 60_000, hookTimeout: 20_000 } });
