/**
 * Configuration loader for meta-home-bridge
 * Loads from environment variables with sensible defaults
 */

import { config as loadEnv } from "dotenv";
import type { Config } from "./types.js";

// Load .env file
loadEnv();

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function optionalEnv(key: string, defaultValue: string): string {
  return process.env[key] || defaultValue;
}

function boolEnv(key: string, defaultValue: boolean): boolean {
  const value = process.env[key];
  if (!value) return defaultValue;
  return value.toLowerCase() === "true" || value === "1";
}

export function loadConfig(): Config {
  return {
    haUrl: requireEnv("HA_URL"),
    haAccessToken: requireEnv("HA_ACCESS_TOKEN"),
    messengerChatName: optionalEnv("MESSENGER_CHAT_NAME", "Home Control"),
    cookiesPath: optionalEnv("COOKIES_PATH", "./cookies.json"),
    sendConfirmations: boolEnv("SEND_CONFIRMATIONS", true),
    debug: boolEnv("DEBUG", false),
  };
}

export function validateConfig(config: Config): void {
  // Validate HA URL format
  try {
    new URL(config.haUrl);
  } catch {
    throw new Error(`Invalid HA_URL: ${config.haUrl}`);
  }

  // Validate access token format (should be a long string)
  if (config.haAccessToken.length < 100) {
    console.warn(
      "Warning: HA_ACCESS_TOKEN seems short. Make sure you're using a long-lived access token."
    );
  }
}
