/**
 * Core types for meta-home-bridge
 *
 * Data Flow:
 * ┌─────────────┐    ┌─────────────┐    ┌─────────────┐
 * │ MessengerMsg│───▶│ ParsedCmd   │───▶│ HAServiceCall│
 * └─────────────┘    └─────────────┘    └─────────────┘
 */

// ============================================================================
// Messenger Types
// ============================================================================

export interface MessengerMessage {
  /** Raw text content of the message */
  text: string;
  /** Sender name (for filtering bot's own messages) */
  sender: string;
  /** Timestamp when message was received */
  timestamp: Date;
  /** Optional: image URL if message contains an image */
  imageUrl?: string;
}

// ============================================================================
// Command Parser Types
// ============================================================================

export type CommandAction =
  | "turn_on"
  | "turn_off"
  | "toggle"
  | "dim"
  | "brighten"
  | "set_brightness"
  | "set_color"
  | "status"
  | "scene"
  | "unknown";

export interface ParsedCommand {
  /** The action to perform */
  action: CommandAction;
  /** Target entity/room name (e.g., "living room", "kitchen lights") */
  target: string;
  /** Optional brightness value (0-100) */
  brightness?: number;
  /** Optional color value */
  color?: string;
  /** Optional scene name */
  scene?: string;
  /** Confidence score (0-1) for fuzzy matches */
  confidence: number;
  /** Original raw text */
  rawText: string;
}

// ============================================================================
// Home Assistant Types
// ============================================================================

export interface HAEntity {
  /** Entity ID (e.g., "light.living_room") */
  entity_id: string;
  /** Friendly name (e.g., "Living Room Light") */
  friendly_name: string;
  /** Current state (e.g., "on", "off", "unavailable") */
  state: string;
  /** Entity domain (e.g., "light", "switch", "scene") */
  domain: string;
  /** Additional attributes */
  attributes: Record<string, unknown>;
}

export interface HAServiceCall {
  /** Domain (e.g., "light", "switch", "scene") */
  domain: string;
  /** Service to call (e.g., "turn_on", "turn_off", "toggle") */
  service: string;
  /** Target entity IDs */
  entity_id: string | string[];
  /** Optional service data */
  data?: Record<string, unknown>;
}

export interface HACallResult {
  success: boolean;
  /** Human-readable response message */
  message: string;
  /** Entity states after the call */
  affectedEntities?: HAEntity[];
}

// ============================================================================
// Configuration Types
// ============================================================================

export interface Config {
  /** Home Assistant WebSocket URL */
  haUrl: string;
  /** Home Assistant long-lived access token */
  haAccessToken: string;
  /** Name of Messenger chat to monitor */
  messengerChatName: string;
  /** Path to cookies file for Messenger auth */
  cookiesPath: string;
  /** Whether to send confirmation messages back to chat */
  sendConfirmations: boolean;
  /** Debug mode */
  debug: boolean;
}

// ============================================================================
// Event Types
// ============================================================================

export type BridgeEvent =
  | { type: "connected"; service: "messenger" | "home-assistant" }
  | { type: "disconnected"; service: "messenger" | "home-assistant"; error?: Error }
  | { type: "message_received"; message: MessengerMessage }
  | { type: "command_parsed"; command: ParsedCommand }
  | { type: "command_executed"; result: HACallResult }
  | { type: "error"; error: Error; context: string };
