/**
 * Meta Home Bridge - Main Entry Point
 *
 * Bridges Meta AI Ray-Ban glasses to Home Assistant via Messenger.
 *
 * System Architecture:
 * ┌─────────────────────────────────────────────────────────────────────────┐
 * │                          META HOME BRIDGE                               │
 * │                                                                         │
 * │  ┌─────────────────┐   ┌─────────────────┐   ┌─────────────────────┐  │
 * │  │   Messenger     │   │    Command      │   │   Home Assistant    │  │
 * │  │   Monitor       │──▶│    Parser       │──▶│   Client            │  │
 * │  │   (Puppeteer)   │   │    (Regex+Fuse) │   │   (WebSocket)       │  │
 * │  └─────────────────┘   └─────────────────┘   └─────────────────────┘  │
 * │          ▲                                             │              │
 * │          │                                             │              │
 * │          └─────────────────────────────────────────────┘              │
 * │                        Response Message                                │
 * └─────────────────────────────────────────────────────────────────────────┘
 */

import { loadConfig, validateConfig } from "./config.js";
import { HomeAssistantClient } from "./home-assistant.js";
import { MessengerMonitor } from "./messenger.js";
import { CommandParser, describeCommand } from "./parser.js";
import type { MessengerMessage, ParsedCommand } from "./types.js";

// ============================================================================
// Bridge Class
// ============================================================================

class MetaHomeBridge {
  private config = loadConfig();
  private ha: HomeAssistantClient;
  private messenger: MessengerMonitor;
  private parser: CommandParser;
  private isRunning = false;

  constructor() {
    validateConfig(this.config);

    this.ha = new HomeAssistantClient(this.config.haUrl, this.config.haAccessToken);
    this.messenger = new MessengerMonitor(
      this.config.cookiesPath,
      this.config.messengerChatName,
      this.config.debug
    );
    this.parser = new CommandParser();
  }

  async start(): Promise<void> {
    console.log("Starting Meta Home Bridge...\n");

    // Connect to Home Assistant
    console.log(`Connecting to Home Assistant at ${this.config.haUrl}...`);
    await this.ha.connect();
    console.log("Connected to Home Assistant");

    // Update parser with entity list
    this.ha.onEntitiesChanged((entities) => {
      this.parser.setEntities(entities);
      if (this.config.debug) {
        console.log(`Updated parser with ${entities.length} entities`);
      }
    });

    // Wait a moment for entities to load
    await new Promise((resolve) => setTimeout(resolve, 2000));

    const entities = this.ha.getEntities();
    console.log(`Loaded ${entities.length} entities from Home Assistant`);

    // List controllable entities for debugging
    const lights = this.ha.getEntitiesByDomain("light");
    const switches = this.ha.getEntitiesByDomain("switch");
    const scenes = this.ha.getEntitiesByDomain("scene");
    console.log(`  - ${lights.length} lights`);
    console.log(`  - ${switches.length} switches`);
    console.log(`  - ${scenes.length} scenes\n`);

    // Connect to Messenger
    console.log(`Connecting to Messenger (chat: "${this.config.messengerChatName}")...`);
    this.messenger.onNewMessage((msg) => this.handleMessage(msg));
    await this.messenger.start();
    console.log("Connected to Messenger\n");

    this.isRunning = true;
    console.log("===========================================");
    console.log("  Meta Home Bridge is running!");
    console.log("  Listening for commands...");
    console.log("===========================================\n");

    // Handle graceful shutdown
    process.on("SIGINT", () => this.stop());
    process.on("SIGTERM", () => this.stop());

    // Keep the process alive
    await new Promise(() => {}); // Infinite promise
  }

  async stop(): Promise<void> {
    if (!this.isRunning) return;

    console.log("\nShutting down...");
    this.isRunning = false;

    await this.messenger.stop();
    this.ha.disconnect();

    console.log("Goodbye!");
    process.exit(0);
  }

  private async handleMessage(msg: MessengerMessage): Promise<void> {
    console.log(`\n[Message] ${msg.sender}: ${msg.text}`);

    // Parse the command
    const command = this.parser.parse(msg.text);
    console.log(`[Parsed] ${describeCommand(command)} (confidence: ${command.confidence})`);

    // Handle unknown commands
    if (command.action === "unknown" || command.confidence < 0.5) {
      console.log("[Skip] Could not parse command");
      if (this.config.sendConfirmations) {
        await this.sendResponse(
          `Sorry, I didn't understand "${msg.text}". Try "turn on living room" or "dim bedroom to 50%".`
        );
      }
      return;
    }

    // Handle status commands
    if (command.action === "status") {
      await this.handleStatusCommand(command);
      return;
    }

    // Find matching entity
    const domain = this.getDomainForAction(command.action);
    const match = this.parser.findEntity(command.target, domain);

    if (!match || match.confidence < 0.4) {
      console.log(`[Skip] No matching entity found for "${command.target}"`);
      if (this.config.sendConfirmations) {
        await this.sendResponse(`Couldn't find a device matching "${command.target}".`);
      }
      return;
    }

    console.log(
      `[Match] ${match.entity.friendly_name} (${match.entity.entity_id}) - confidence: ${match.confidence.toFixed(2)}`
    );

    // Execute the command
    const result = await this.ha.executeCommand(command, match.entity.entity_id);
    console.log(`[Result] ${result.success ? "Success" : "Failed"}: ${result.message}`);

    // Send confirmation
    if (this.config.sendConfirmations) {
      await this.sendResponse(result.message);
    }
  }

  private async handleStatusCommand(command: ParsedCommand): Promise<void> {
    const match = this.parser.findEntity(command.target);

    if (!match || match.confidence < 0.4) {
      if (this.config.sendConfirmations) {
        await this.sendResponse(`Couldn't find a device matching "${command.target}".`);
      }
      return;
    }

    const status = this.ha.getEntityStatus(match.entity.entity_id);
    console.log(`[Status] ${status}`);

    if (this.config.sendConfirmations) {
      await this.sendResponse(status);
    }
  }

  private getDomainForAction(action: string): string | undefined {
    switch (action) {
      case "turn_on":
      case "turn_off":
      case "toggle":
      case "dim":
      case "brighten":
      case "set_brightness":
        return "light"; // Prefer lights, but switches will also work
      case "scene":
        return "scene";
      default:
        return undefined;
    }
  }

  private async sendResponse(message: string): Promise<void> {
    try {
      await this.messenger.sendMessage(message);
    } catch (error) {
      console.error(`Failed to send response: ${error}`);
    }
  }
}

// ============================================================================
// Entry Point
// ============================================================================

async function main(): Promise<void> {
  const bridge = new MetaHomeBridge();
  await bridge.start();
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
