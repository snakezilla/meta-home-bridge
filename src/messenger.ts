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
 *
 * Selector Strategy:
 * - Uses multiple fallback selectors for resilience
 * - Messenger's DOM changes frequently with deployments
 * - Run `npm run debug:dom` to capture current selectors if these fail
 */

import puppeteer, { Browser, Page, CookieParam, ElementHandle } from "puppeteer";
import * as fs from "node:fs";
import type { MessengerMessage } from "./types.js";

// Helper to wait for a specified time
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// ============================================================================
// Selector Configuration
// ============================================================================

/**
 * Fallback selectors for Messenger elements.
 * Ordered by specificity - first match wins.
 * These may need updating as Messenger's DOM changes.
 *
 * Run `npm run debug:dom` to capture current selectors.
 */
const SELECTORS = {
  // Message containers in the chat view
  messages: [
    '[data-scope="messages_table"] [role="row"]',
    '[role="main"] [role="row"]',
    '[role="main"] [role="listitem"]',
    '[aria-label*="Messages"] [role="row"]',
    '[data-testid*="message-container"]',
  ],

  // Text content within a message
  messageText: [
    '[dir="auto"]',
    '[data-ad-preview="message"]',
    'span[dir="auto"]',
    '[role="none"] span',
  ],

  // Chat list in the sidebar
  chatList: [
    '[role="navigation"] [role="grid"]',
    '[role="navigation"] [role="list"]',
    '[aria-label*="Chats"] [role="list"]',
    '[role="navigation"]',
  ],

  // Search input for finding chats
  search: [
    '[aria-label="Search Messenger"]',
    '[aria-label*="Search"]',
    '[placeholder*="Search"]',
    'input[type="search"]',
  ],

  // Message input for sending messages
  input: [
    '[role="textbox"][contenteditable="true"]',
    '[aria-label*="Message"][contenteditable="true"]',
    '[data-lexical-editor="true"]',
    '[role="textbox"]',
  ],

  // Search results when looking for a chat
  searchResults: [
    '[role="listbox"] [role="option"]',
    '[role="listbox"] [role="row"]',
    '[aria-label*="Search results"] [role="option"]',
  ],

  // Chat rows in the sidebar
  chatRows: [
    '[role="row"]',
    '[role="listitem"]',
    '[data-testid*="chat-row"]',
  ],
} as const;

const MESSENGER_URL = "https://www.messenger.com";

// ============================================================================
// Selector Utilities
// ============================================================================

/**
 * Try multiple selectors and return the first one that matches elements.
 * Returns null if none match.
 */
async function findWithFallback(
  page: Page,
  selectors: readonly string[],
  description: string
): Promise<ElementHandle[]> {
  for (const selector of selectors) {
    try {
      const elements = await page.$$(selector);
      if (elements.length > 0) {
        return elements;
      }
    } catch {
      // Selector syntax error or other issue, try next
      continue;
    }
  }

  console.warn(`[Messenger] No elements found for ${description}`);
  console.warn(`[Messenger] Tried selectors: ${selectors.join(", ")}`);
  console.warn(`[Messenger] Run 'npm run debug:dom' to capture current selectors`);

  return [];
}

/**
 * Wait for any of the fallback selectors to appear.
 * Returns the first selector that matches.
 */
async function waitForAnySelector(
  page: Page,
  selectors: readonly string[],
  timeout: number
): Promise<string | null> {
  const startTime = Date.now();

  while (Date.now() - startTime < timeout) {
    for (const selector of selectors) {
      try {
        const element = await page.$(selector);
        if (element) {
          return selector;
        }
      } catch {
        continue;
      }
    }
    await delay(500);
  }

  return null;
}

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
  private pollInterval: NodeJS.Timeout | null = null;

  // Track which selectors are working for this session
  private workingSelectors: {
    messages?: string;
    messageText?: string;
    input?: string;
  } = {};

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
   * Check if the monitor is currently connected
   */
  isConnected(): boolean {
    return this.browser !== null && this.page !== null && this.isMonitoring;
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
        "--window-size=1920,1080",
      ],
    });

    this.page = await this.browser.newPage();

    // Set viewport for consistent rendering
    await this.page.setViewport({ width: 1920, height: 1080 });

    // Set a realistic user agent
    await this.page.setUserAgent(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
    );

    // Handle page errors gracefully
    this.page.on("error", (err) => {
      console.error("[Messenger] Page error:", err.message);
    });

    this.page.on("pageerror", (err) => {
      // Ignore common Messenger JS errors
      if (!err.message.includes("ResizeObserver")) {
        this.log(`Page JS error: ${err.message}`);
      }
    });

    // Load cookies if they exist
    await this.loadCookies();

    // Navigate to Messenger
    this.log("Navigating to Messenger...");
    await this.page.goto(MESSENGER_URL, {
      waitUntil: "networkidle2",
      timeout: 30000,
    });

    // Check if we're logged in
    const isLoggedIn = await this.checkLoggedIn();
    if (!isLoggedIn) {
      throw new Error(
        "Not logged in to Messenger. Run 'npm run login' first to authenticate."
      );
    }

    this.log("Successfully logged in to Messenger");

    // Save cookies after successful login (may have been refreshed)
    await this.saveCookies();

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

    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }

    if (this.browser) {
      try {
        await this.browser.close();
      } catch {
        // Browser may already be closed
      }
      this.browser = null;
      this.page = null;
    }
  }

  /**
   * Send a message to the current chat
   */
  async sendMessage(text: string): Promise<void> {
    if (!this.page) {
      throw new Error("Not connected to Messenger");
    }

    // Find the message input using fallback selectors
    const inputSelector = this.workingSelectors.input || await this.findWorkingSelector("input");

    if (!inputSelector) {
      throw new Error("Could not find message input. Run 'npm run debug:dom' to update selectors.");
    }

    try {
      await this.page.waitForSelector(inputSelector, { timeout: 5000 });

      // Clear any existing text and type the new message
      await this.page.click(inputSelector);
      await delay(100);

      // Type message
      await this.page.keyboard.type(text, { delay: 10 });
      await delay(100);

      // Press Enter to send
      await this.page.keyboard.press("Enter");

      this.log(`Sent message: ${text}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      throw new Error(`Failed to send message: ${message}`);
    }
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

    try {
      const cookies = await this.page.cookies();
      fs.writeFileSync(this.cookiesPath, JSON.stringify(cookies, null, 2));
      this.log("Saved cookies to file");
    } catch (error) {
      this.log(`Failed to save cookies: ${error}`);
    }
  }

  private async checkLoggedIn(): Promise<boolean> {
    if (!this.page) return false;

    // Wait a moment for redirects
    await delay(2000);

    // Check URL first
    const url = this.page.url();
    if (url.includes("login") || url.includes("checkpoint")) {
      return false;
    }

    // Try to find chat list using fallback selectors
    const matchedSelector = await waitForAnySelector(
      this.page,
      SELECTORS.chatList,
      10000
    );

    return matchedSelector !== null;
  }

  private async findWorkingSelector(
    type: keyof typeof SELECTORS
  ): Promise<string | null> {
    if (!this.page) return null;

    for (const selector of SELECTORS[type]) {
      try {
        const element = await this.page.$(selector);
        if (element) {
          return selector;
        }
      } catch {
        continue;
      }
    }

    return null;
  }

  private async openTargetChat(): Promise<void> {
    if (!this.page) throw new Error("Not connected");

    this.log(`Looking for chat: "${this.targetChatName}"`);

    // Wait for chat list to load
    const chatListSelector = await waitForAnySelector(
      this.page,
      SELECTORS.chatList,
      15000
    );

    if (!chatListSelector) {
      throw new Error(
        "Could not find chat list. Run 'npm run debug:dom' to update selectors."
      );
    }

    // Try to find chat using search
    const searchSelector = await this.findWorkingSelector("search");

    if (searchSelector) {
      try {
        await this.page.waitForSelector(searchSelector, { timeout: 5000 });
        await this.page.click(searchSelector);
        await delay(500);
        await this.page.keyboard.type(this.targetChatName, { delay: 50 });
        await delay(2000); // Wait for search results

        // Click on the first matching result
        const searchResults = await findWithFallback(
          this.page,
          SELECTORS.searchResults,
          "search results"
        );

        if (searchResults.length > 0) {
          await searchResults[0].click();
          this.log(`Opened chat via search: ${this.targetChatName}`);
          await delay(2000); // Wait for chat to load
          return;
        }
      } catch (error) {
        this.log(`Search failed, trying sidebar: ${error}`);
      }

      // Clear search if we're still in it
      await this.page.keyboard.press("Escape");
      await delay(500);
    }

    // Fallback: look for chat by name in sidebar
    const chatRows = await findWithFallback(
      this.page,
      SELECTORS.chatRows,
      "chat rows"
    );

    for (const row of chatRows) {
      try {
        const text = await row.evaluate((el) => el.textContent || "");
        if (text.toLowerCase().includes(this.targetChatName.toLowerCase())) {
          await row.click();
          this.log(`Opened chat from sidebar: ${this.targetChatName}`);
          await delay(2000);
          return;
        }
      } catch {
        continue;
      }
    }

    throw new Error(
      `Could not find chat: "${this.targetChatName}". Make sure the chat exists and is visible.`
    );
  }

  private startMessageMonitor(): void {
    if (!this.page || this.isMonitoring) return;

    this.isMonitoring = true;
    this.log("Starting message monitor...");

    // Poll for new messages
    this.pollInterval = setInterval(async () => {
      if (!this.isMonitoring || !this.page) {
        if (this.pollInterval) {
          clearInterval(this.pollInterval);
          this.pollInterval = null;
        }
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

    // Get all visible messages using fallback selectors
    const messages = await findWithFallback(
      this.page,
      SELECTORS.messages,
      "messages"
    );

    if (messages.length === 0) {
      return;
    }

    // Remember which selector worked
    if (!this.workingSelectors.messages) {
      for (const selector of SELECTORS.messages) {
        const elements = await this.page.$$(selector);
        if (elements.length > 0) {
          this.workingSelectors.messages = selector;
          this.log(`Found working message selector: ${selector}`);
          break;
        }
      }
    }

    // Get the last message
    const lastMessage = messages[messages.length - 1];

    // Try to extract text using fallback selectors
    let messageText = "";

    for (const selector of SELECTORS.messageText) {
      try {
        const textElement = await lastMessage.$(selector);
        if (textElement) {
          messageText = await textElement.evaluate((el) => el.textContent || "");
          if (messageText.trim()) {
            if (!this.workingSelectors.messageText) {
              this.workingSelectors.messageText = selector;
              this.log(`Found working text selector: ${selector}`);
            }
            break;
          }
        }
      } catch {
        continue;
      }
    }

    if (!messageText.trim()) {
      return;
    }

    // Check if this is a new message
    if (messageText !== this.lastMessageText) {
      this.lastMessageText = messageText;

      // Try to get sender name
      const sender = await this.extractSender(lastMessage);

      const message: MessengerMessage = {
        text: messageText.trim(),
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

  private async extractSender(
    messageElement: ElementHandle<Element>
  ): Promise<string | null> {
    try {
      // Try multiple strategies to get sender name
      const strategies = [
        // Avatar aria-label
        async () => {
          const avatar = await messageElement.$('[role="img"]');
          if (avatar) {
            return avatar.evaluate((el) => el.getAttribute("aria-label") || "");
          }
          return "";
        },
        // Sender name element
        async () => {
          const nameEl = await messageElement.$('[data-testid*="sender"]');
          if (nameEl) {
            return nameEl.evaluate((el) => el.textContent || "");
          }
          return "";
        },
      ];

      for (const strategy of strategies) {
        const result = await strategy();
        if (result && result.trim()) {
          return result.trim();
        }
      }

      return null;
    } catch {
      return null;
    }
  }
}
