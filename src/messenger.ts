/**
 * Messenger Monitor for meta-home-bridge
 *
 * Uses Puppeteer to monitor a Facebook Messenger group chat.
 * Intercepts messages and emits them for processing.
 *
 * Authentication Flow:
 * ┌─────────────┐    ┌─────────────┐    ┌─────────────┐
 * │ Load Cookies│───▶│ Navigate to │───▶│ Find Target │
 * │ from File   │    │ Messenger   │    │ Chat        │
 * └─────────────┘    └─────────────┘    └─────────────┘
 *                                              │
 *                                              ▼
 *                                    ┌─────────────────┐
 *                                    │ Watch for New   │
 *                                    │ Messages (DOM)  │
 *                                    └─────────────────┘
 */

import puppeteer, { Browser, Page, CookieParam } from "puppeteer";
import * as fs from "node:fs";
import type { MessengerMessage } from "./types.js";

// Helper to wait for a specified time
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// ============================================================================
// Constants
// ============================================================================

const MESSENGER_URL = "https://www.messenger.com";
const MESSAGE_SELECTOR = '[data-scope="messages_table"] [role="row"]';
const MESSAGE_TEXT_SELECTOR = '[dir="auto"]';
const CHAT_LIST_SELECTOR = '[role="navigation"] [role="grid"]';

// ============================================================================
// Messenger Monitor
// ============================================================================

export class MessengerMonitor {
  private browser: Browser | null = null;
  private page: Page | null = null;
  private cookiesPath: string;
  private targetChatName: string;
  private onMessage?: (message: MessengerMessage) => void;
  private isMonitoring = false;
  private lastMessageText: string | null = null;
  private debug: boolean;

  constructor(cookiesPath: string, targetChatName: string, debug = false) {
    this.cookiesPath = cookiesPath;
    this.targetChatName = targetChatName;
    this.debug = debug;
  }

  /**
   * Set the callback for new messages
   */
  onNewMessage(callback: (message: MessengerMessage) => void): void {
    this.onMessage = callback;
  }

  /**
   * Start the browser and connect to Messenger
   */
  async start(): Promise<void> {
    this.log("Starting Puppeteer browser...");

    this.browser = await puppeteer.launch({
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-accelerated-2d-canvas",
        "--disable-gpu",
      ],
    });

    this.page = await this.browser.newPage();

    // Set a realistic user agent
    await this.page.setUserAgent(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    );

    // Load cookies if they exist
    await this.loadCookies();

    // Navigate to Messenger
    this.log("Navigating to Messenger...");
    await this.page.goto(MESSENGER_URL, { waitUntil: "networkidle2" });

    // Check if we're logged in
    const isLoggedIn = await this.checkLoggedIn();
    if (!isLoggedIn) {
      throw new Error(
        "Not logged in to Messenger. Run 'npm run login' first to authenticate."
      );
    }

    this.log("Successfully logged in to Messenger");

    // Find and open the target chat
    await this.openTargetChat();

    // Start monitoring for new messages
    this.startMessageMonitor();
  }

  /**
   * Stop monitoring and close the browser
   */
  async stop(): Promise<void> {
    this.isMonitoring = false;
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      this.page = null;
    }
  }

  /**
   * Send a message to the current chat
   */
  async sendMessage(text: string): Promise<void> {
    if (!this.page) throw new Error("Not connected to Messenger");

    // Find the message input
    const inputSelector = '[role="textbox"][contenteditable="true"]';
    await this.page.waitForSelector(inputSelector, { timeout: 5000 });

    // Type the message
    await this.page.click(inputSelector);
    await this.page.keyboard.type(text);

    // Press Enter to send
    await this.page.keyboard.press("Enter");

    this.log(`Sent message: ${text}`);
  }

  // ============================================================================
  // Private Methods
  // ============================================================================

  private log(message: string): void {
    if (this.debug) {
      console.log(`[Messenger] ${message}`);
    }
  }

  private async loadCookies(): Promise<void> {
    if (!fs.existsSync(this.cookiesPath)) {
      this.log("No cookies file found");
      return;
    }

    try {
      const cookiesJson = fs.readFileSync(this.cookiesPath, "utf-8");
      const cookies = JSON.parse(cookiesJson) as CookieParam[];
      await this.page!.setCookie(...cookies);
      this.log("Loaded cookies from file");
    } catch (error) {
      this.log(`Failed to load cookies: ${error}`);
    }
  }

  private async saveCookies(): Promise<void> {
    if (!this.page) return;

    const cookies = await this.page.cookies();
    fs.writeFileSync(this.cookiesPath, JSON.stringify(cookies, null, 2));
    this.log("Saved cookies to file");
  }

  private async checkLoggedIn(): Promise<boolean> {
    if (!this.page) return false;

    // Check for the chat list which only appears when logged in
    try {
      await this.page.waitForSelector(CHAT_LIST_SELECTOR, { timeout: 10000 });
      return true;
    } catch {
      // Check if we're on the login page
      const url = this.page.url();
      return !url.includes("login");
    }
  }

  private async openTargetChat(): Promise<void> {
    if (!this.page) throw new Error("Not connected");

    this.log(`Looking for chat: "${this.targetChatName}"`);

    // Wait for chat list to load
    await this.page.waitForSelector(CHAT_LIST_SELECTOR, { timeout: 15000 });

    // Search for the chat
    const searchSelector = '[aria-label="Search Messenger"]';
    try {
      await this.page.waitForSelector(searchSelector, { timeout: 5000 });
      await this.page.click(searchSelector);
      await this.page.keyboard.type(this.targetChatName);
      await delay(2000); // Wait for search results

      // Click on the first matching result
      const chatResults = await this.page.$$('[role="listbox"] [role="option"]');
      if (chatResults.length > 0) {
        await chatResults[0].click();
        this.log(`Opened chat: ${this.targetChatName}`);
        await delay(2000); // Wait for chat to load
        return;
      }
    } catch (error) {
      this.log(`Search failed, trying direct navigation: ${error}`);
    }

    // Alternative: look for chat by name in sidebar
    const chatLinks = await this.page.$$('[role="row"]');
    for (const link of chatLinks) {
      const text = await link.evaluate((el) => el.textContent || "");
      if (text.toLowerCase().includes(this.targetChatName.toLowerCase())) {
        await link.click();
        this.log(`Opened chat: ${this.targetChatName}`);
        await delay(2000);
        return;
      }
    }

    throw new Error(`Could not find chat: "${this.targetChatName}"`);
  }

  private startMessageMonitor(): void {
    if (!this.page || this.isMonitoring) return;

    this.isMonitoring = true;
    this.log("Starting message monitor...");

    // Poll for new messages
    const pollInterval = setInterval(async () => {
      if (!this.isMonitoring || !this.page) {
        clearInterval(pollInterval);
        return;
      }

      try {
        await this.checkForNewMessages();
      } catch (error) {
        this.log(`Error checking messages: ${error}`);
      }
    }, 2000); // Check every 2 seconds
  }

  private async checkForNewMessages(): Promise<void> {
    if (!this.page) return;

    // Get all visible messages
    const messages = await this.page.$$(MESSAGE_SELECTOR);
    if (messages.length === 0) return;

    // Get the last message
    const lastMessage = messages[messages.length - 1];
    const textElement = await lastMessage.$(MESSAGE_TEXT_SELECTOR);
    if (!textElement) return;

    const messageText = await textElement.evaluate((el) => el.textContent || "");

    // Check if this is a new message
    if (messageText && messageText !== this.lastMessageText) {
      this.lastMessageText = messageText;

      // Try to get sender name (this is tricky with Messenger's DOM)
      const sender = await this.extractSender(lastMessage);

      const message: MessengerMessage = {
        text: messageText,
        sender: sender || "Unknown",
        timestamp: new Date(),
      };

      this.log(`New message from ${message.sender}: ${message.text}`);

      // Emit the message if we have a callback
      if (this.onMessage) {
        this.onMessage(message);
      }
    }
  }

  private async extractSender(messageElement: puppeteer.ElementHandle): Promise<string | null> {
    try {
      // Messenger shows sender avatars/names in various ways
      // This is a best-effort extraction
      const senderElement = await messageElement.$('[role="img"]');
      if (senderElement) {
        const ariaLabel = await senderElement.evaluate(
          (el) => el.getAttribute("aria-label") || ""
        );
        if (ariaLabel) return ariaLabel;
      }
      return null;
    } catch {
      return null;
    }
  }
}
