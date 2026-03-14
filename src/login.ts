/**
 * Login Helper for meta-home-bridge
 *
 * Launches a headed browser for manual Facebook login.
 * Saves cookies for later headless use.
 *
 * Usage: npm run login
 */

import puppeteer from "puppeteer";
import * as fs from "node:fs";
import * as readline from "node:readline";
import { loadConfig } from "./config.js";

const MESSENGER_URL = "https://www.messenger.com";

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

async function main(): Promise<void> {
  console.log("===========================================");
  console.log("  Meta Home Bridge - Facebook Login Helper");
  console.log("===========================================\n");

  const config = loadConfig();

  console.log("This will open a browser window for you to log in to Facebook.");
  console.log("Your session cookies will be saved for the background service.\n");

  // Launch a visible browser
  const browser = await puppeteer.launch({
    headless: false, // Show the browser window
    args: ["--start-maximized"],
    defaultViewport: null,
  });

  const page = await browser.newPage();

  // Navigate to Messenger
  console.log("Opening Messenger...\n");
  await page.goto(MESSENGER_URL, { waitUntil: "networkidle2" });

  console.log("Please log in to Facebook in the browser window.");
  console.log("Once you're logged in and can see your chats, press Enter here.\n");

  await prompt("Press Enter when you're logged in...");

  // Check if logged in
  const url = page.url();
  if (url.includes("login") || url.includes("checkpoint")) {
    console.log("\nIt doesn't look like you're fully logged in yet.");
    console.log("Please complete the login process and try again.\n");
    await browser.close();
    process.exit(1);
  }

  // Save cookies
  const cookies = await page.cookies();
  fs.writeFileSync(config.cookiesPath, JSON.stringify(cookies, null, 2));

  console.log(`\nCookies saved to: ${config.cookiesPath}`);
  console.log("You can now close the browser window.\n");

  // Navigate to the target chat to ensure it's synced
  console.log(`Looking for chat: "${config.messengerChatName}"`);
  console.log("Please make sure this chat exists and you can see it in your chat list.\n");

  // Give user time to verify
  await prompt("Press Enter to close the browser and finish setup...");

  await browser.close();

  console.log("\nSetup complete!");
  console.log("You can now start the bridge with: npm run dev\n");
}

main().catch((error) => {
  console.error("Login failed:", error);
  process.exit(1);
});
