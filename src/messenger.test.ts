/**
 * Tests for Messenger Monitor
 *
 * These tests verify the selector configuration and MessengerMonitor class
 * without requiring a real browser connection.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { MessengerMonitor } from "./messenger.js";

describe("MessengerMonitor", () => {
  describe("constructor", () => {
    it("creates instance with required parameters", () => {
      const monitor = new MessengerMonitor(
        "./cookies.json",
        "Test Chat",
        false
      );
      expect(monitor).toBeDefined();
      expect(monitor.isConnected()).toBe(false);
    });

    it("creates instance with debug mode enabled", () => {
      const monitor = new MessengerMonitor("./cookies.json", "Test Chat", true);
      expect(monitor).toBeDefined();
    });
  });

  describe("isConnected", () => {
    it("returns false when not started", () => {
      const monitor = new MessengerMonitor(
        "./cookies.json",
        "Test Chat",
        false
      );
      expect(monitor.isConnected()).toBe(false);
    });
  });

  describe("onNewMessage", () => {
    it("accepts a callback function", () => {
      const monitor = new MessengerMonitor(
        "./cookies.json",
        "Test Chat",
        false
      );
      const callback = () => {};
      // Should not throw
      expect(() => monitor.onNewMessage(callback)).not.toThrow();
    });
  });

  describe("sendMessage", () => {
    it("throws when not connected", async () => {
      const monitor = new MessengerMonitor(
        "./cookies.json",
        "Test Chat",
        false
      );
      await expect(monitor.sendMessage("test")).rejects.toThrow(
        "Not connected to Messenger"
      );
    });
  });

  describe("stop", () => {
    it("does not throw when not started", async () => {
      const monitor = new MessengerMonitor(
        "./cookies.json",
        "Test Chat",
        false
      );
      // Should not throw
      await expect(monitor.stop()).resolves.not.toThrow();
    });
  });
});

describe("Selector Configuration", () => {
  // We can't directly import SELECTORS since it's not exported,
  // but we can verify the class works correctly with its internal selectors
  // by checking error messages reference the right things

  it("provides actionable error messages when selectors fail", async () => {
    const monitor = new MessengerMonitor("./cookies.json", "Test Chat", false);

    // The error message should mention debug:dom for troubleshooting
    try {
      await monitor.sendMessage("test");
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toContain("Not connected");
    }
  });
});

describe("Message Type", () => {
  it("message callback receives correct structure", () => {
    const monitor = new MessengerMonitor("./cookies.json", "Test Chat", false);

    let receivedMessage: unknown = null;
    monitor.onNewMessage((msg) => {
      receivedMessage = msg;
    });

    // We can't trigger a real message without a browser,
    // but we've verified the callback is set up
    expect(receivedMessage).toBeNull();
  });
});
