/**
 * DOM Debug Script for meta-home-bridge
 *
 * Captures the actual Messenger DOM structure to help validate and fix selectors.
 * Run this when selectors stop working or during initial setup.
 *
 * Usage: npm run debug:dom
 */

import puppeteer from "puppeteer";
import * as fs from "node:fs";
import * as readline from "node:readline";

interface DOMSnapshot {
  timestamp: string;
  url: string;
  viewport: { width: number; height: number };
  selectors: {
    chatList: SelectorInfo | null;
    searchBox: SelectorInfo | null;
    messageInput: SelectorInfo | null;
    messages: SelectorInfo[];
  };
  recommendations: {
    MESSAGE_SELECTOR: string;
    MESSAGE_TEXT_SELECTOR: string;
    CHAT_LIST_SELECTOR: string;
    SEARCH_SELECTOR: string;
    INPUT_SELECTOR: string;
  };
}

interface SelectorInfo {
  selector: string;
  tagName: string;
  roles: string[];
  ariaLabels: string[];
  dataAttributes: Record<string, string>;
  textPreview: string;
}

async function prompt(question: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function debugMessengerDOM(): Promise<void> {
  console.log("===========================================");
  console.log("  Meta Home Bridge - DOM Debug Tool");
  console.log("===========================================\n");

  // Check for cookies
  const cookiesPath = process.env.COOKIES_PATH || "./cookies.json";
  if (!fs.existsSync(cookiesPath)) {
    console.error(`No cookies file found at ${cookiesPath}`);
    console.error("Run 'npm run login' first to authenticate.\n");
    process.exit(1);
  }

  console.log("Launching browser...\n");

  const browser = await puppeteer.launch({
    headless: false, // Show browser for debugging
    defaultViewport: null,
    args: ["--start-maximized"],
  });

  const page = await browser.newPage();

  // Load cookies
  try {
    const cookiesJson = fs.readFileSync(cookiesPath, "utf-8");
    const cookies = JSON.parse(cookiesJson);
    await page.setCookie(...cookies);
    console.log("Loaded session cookies.\n");
  } catch (error) {
    console.error("Failed to load cookies:", error);
    await browser.close();
    process.exit(1);
  }

  // Navigate to Messenger
  console.log("Navigating to Messenger...\n");
  await page.goto("https://www.messenger.com", { waitUntil: "networkidle2" });

  // Check if logged in
  const url = page.url();
  if (url.includes("login") || url.includes("checkpoint")) {
    console.error("Not logged in! Session may have expired.");
    console.error("Run 'npm run login' again.\n");
    await browser.close();
    process.exit(1);
  }

  console.log("Successfully loaded Messenger.\n");
  console.log("INSTRUCTIONS:");
  console.log("1. Navigate to the chat you want to monitor (e.g., 'Home Control')");
  console.log("2. Send a test message to ensure messages are visible");
  console.log("3. Press Enter here when ready to capture DOM structure\n");

  await prompt("Press Enter when ready...");

  console.log("\nCapturing DOM structure...\n");

  // Capture DOM snapshot
  const snapshot = await page.evaluate((): DOMSnapshot => {
    function getElementInfo(el: Element): SelectorInfo {
      const roles: string[] = [];
      const ariaLabels: string[] = [];
      const dataAttributes: Record<string, string> = {};

      // Collect role
      const role = el.getAttribute("role");
      if (role) roles.push(role);

      // Collect aria-label
      const ariaLabel = el.getAttribute("aria-label");
      if (ariaLabel) ariaLabels.push(ariaLabel);

      // Collect data-* attributes
      for (const attr of el.attributes) {
        if (attr.name.startsWith("data-")) {
          dataAttributes[attr.name] = attr.value;
        }
      }

      // Build a useful selector
      let selector = el.tagName.toLowerCase();
      if (el.id) selector = `#${el.id}`;
      else if (role) selector = `[role="${role}"]`;
      else if (ariaLabel) selector = `[aria-label="${ariaLabel}"]`;

      return {
        selector,
        tagName: el.tagName.toLowerCase(),
        roles,
        ariaLabels,
        dataAttributes,
        textPreview: (el.textContent || "").slice(0, 100).trim(),
      };
    }

    function findBestSelector(candidates: NodeListOf<Element> | Element[]): SelectorInfo | null {
      const elements = Array.from(candidates);
      if (elements.length === 0) return null;
      return getElementInfo(elements[0]);
    }

    // Find chat list
    const chatListCandidates = [
      ...document.querySelectorAll('[role="navigation"]'),
      ...document.querySelectorAll('[role="list"]'),
      ...document.querySelectorAll('[aria-label*="Chats"]'),
      ...document.querySelectorAll('[aria-label*="conversations"]'),
    ];

    // Find search box
    const searchCandidates = [
      ...document.querySelectorAll('[aria-label*="Search"]'),
      ...document.querySelectorAll('[placeholder*="Search"]'),
      ...document.querySelectorAll('input[type="search"]'),
    ];

    // Find message input
    const inputCandidates = [
      ...document.querySelectorAll('[role="textbox"][contenteditable="true"]'),
      ...document.querySelectorAll('[aria-label*="Message"]'),
      ...document.querySelectorAll('[data-lexical-editor="true"]'),
    ];

    // Find messages - try multiple strategies
    const messageCandidates = [
      ...document.querySelectorAll('[data-scope="messages_table"] [role="row"]'),
      ...document.querySelectorAll('[role="main"] [role="row"]'),
      ...document.querySelectorAll('[role="listitem"]'),
      ...document.querySelectorAll('[data-testid*="message"]'),
    ];

    // Get info for first few messages
    const messageInfos = Array.from(messageCandidates)
      .slice(0, 5)
      .map(getElementInfo);

    // Generate recommended selectors based on what we found
    const recommendations = {
      MESSAGE_SELECTOR: messageCandidates.length > 0
        ? buildSelector(messageCandidates[0])
        : '[role="row"]',
      MESSAGE_TEXT_SELECTOR: '[dir="auto"], [data-ad-preview="message"]',
      CHAT_LIST_SELECTOR: chatListCandidates.length > 0
        ? buildSelector(chatListCandidates[0])
        : '[role="navigation"]',
      SEARCH_SELECTOR: searchCandidates.length > 0
        ? buildSelector(searchCandidates[0])
        : '[aria-label*="Search"]',
      INPUT_SELECTOR: inputCandidates.length > 0
        ? buildSelector(inputCandidates[0])
        : '[role="textbox"]',
    };

    function buildSelector(el: Element): string {
      const parts: string[] = [];

      // Prefer stable attributes
      if (el.getAttribute("data-scope")) {
        parts.push(`[data-scope="${el.getAttribute("data-scope")}"]`);
      }
      if (el.getAttribute("role")) {
        parts.push(`[role="${el.getAttribute("role")}"]`);
      }
      if (el.getAttribute("aria-label")) {
        const label = el.getAttribute("aria-label");
        // Use partial match for flexibility
        parts.push(`[aria-label*="${label?.split(" ")[0]}"]`);
      }

      return parts.join("") || el.tagName.toLowerCase();
    }

    return {
      timestamp: new Date().toISOString(),
      url: window.location.href,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
      },
      selectors: {
        chatList: findBestSelector(chatListCandidates),
        searchBox: findBestSelector(searchCandidates),
        messageInput: findBestSelector(inputCandidates),
        messages: messageInfos,
      },
      recommendations,
    };
  });

  // Display results
  console.log("=== DOM SNAPSHOT RESULTS ===\n");

  console.log("Chat List:");
  if (snapshot.selectors.chatList) {
    console.log(`  Selector: ${snapshot.selectors.chatList.selector}`);
    console.log(`  Roles: ${snapshot.selectors.chatList.roles.join(", ") || "none"}`);
  } else {
    console.log("  NOT FOUND - Chat list detection failed");
  }

  console.log("\nSearch Box:");
  if (snapshot.selectors.searchBox) {
    console.log(`  Selector: ${snapshot.selectors.searchBox.selector}`);
    console.log(`  Aria Labels: ${snapshot.selectors.searchBox.ariaLabels.join(", ") || "none"}`);
  } else {
    console.log("  NOT FOUND");
  }

  console.log("\nMessage Input:");
  if (snapshot.selectors.messageInput) {
    console.log(`  Selector: ${snapshot.selectors.messageInput.selector}`);
  } else {
    console.log("  NOT FOUND - Cannot send messages");
  }

  console.log("\nMessages Found:", snapshot.selectors.messages.length);
  for (const msg of snapshot.selectors.messages.slice(0, 3)) {
    console.log(`  - ${msg.selector}: "${msg.textPreview.slice(0, 50)}..."`);
  }

  console.log("\n=== RECOMMENDED SELECTORS ===\n");
  console.log("Copy these to src/messenger.ts:\n");
  console.log("```typescript");
  console.log(`const MESSAGE_SELECTOR = '${snapshot.recommendations.MESSAGE_SELECTOR}';`);
  console.log(`const MESSAGE_TEXT_SELECTOR = '${snapshot.recommendations.MESSAGE_TEXT_SELECTOR}';`);
  console.log(`const CHAT_LIST_SELECTOR = '${snapshot.recommendations.CHAT_LIST_SELECTOR}';`);
  console.log(`const SEARCH_SELECTOR = '${snapshot.recommendations.SEARCH_SELECTOR}';`);
  console.log(`const INPUT_SELECTOR = '${snapshot.recommendations.INPUT_SELECTOR}';`);
  console.log("```\n");

  // Save to file
  const outputPath = "./dom-snapshot.json";
  fs.writeFileSync(outputPath, JSON.stringify(snapshot, null, 2));
  console.log(`Full snapshot saved to: ${outputPath}\n`);

  await prompt("Press Enter to close browser...");
  await browser.close();

  console.log("Done!\n");
}

debugMessengerDOM().catch((error) => {
  console.error("Debug failed:", error);
  process.exit(1);
});
