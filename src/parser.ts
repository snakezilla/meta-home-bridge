/**
 * Command Parser for meta-home-bridge
 *
 * Parses natural language commands into structured actions.
 * Uses regex patterns for common commands + fuzzy matching for entity names.
 *
 * Supported Commands:
 * ┌────────────────────────────────────┬─────────────────────────────┐
 * │ Input                              │ Parsed Action               │
 * ├────────────────────────────────────┼─────────────────────────────┤
 * │ "turn on the living room"          │ turn_on, target: living room│
 * │ "turn off kitchen lights"          │ turn_off, target: kitchen   │
 * │ "dim bedroom to 50%"               │ set_brightness, brightness:50│
 * │ "set movie scene"                  │ scene, scene: movie         │
 * │ "what's the status of the garage"  │ status, target: garage      │
 * └────────────────────────────────────┴─────────────────────────────┘
 */

import Fuse from "fuse.js";
import type { CommandAction, HAEntity, ParsedCommand } from "./types.js";

// ============================================================================
// Command Patterns
// ============================================================================

interface CommandPattern {
  regex: RegExp;
  action: CommandAction;
  extractTarget: (match: RegExpMatchArray) => string;
  extractBrightness?: (match: RegExpMatchArray) => number | undefined;
  extractScene?: (match: RegExpMatchArray) => string | undefined;
}

const COMMAND_PATTERNS: CommandPattern[] = [
  // Scene activation (MUST be before turn_on because "activate X mode" should be scene, not turn_on)
  {
    regex: /^(?:set|activate|start)\s+(?:the\s+)?(.+?)\s+(?:scene|mode)$/i,
    action: "scene",
    extractTarget: () => "",
    extractScene: (m) => m[1].trim(),
  },
  {
    regex: /^(?:scene|mode)\s+(.+)$/i,
    action: "scene",
    extractTarget: () => "",
    extractScene: (m) => m[1].trim(),
  },
  // Dim to specific level (MUST be before generic turn_on to capture "set X to Y%")
  {
    regex: /^(?:dim|set)\s+(?:the\s+)?(.+?)\s+(?:to\s+)?(\d+)\s*(?:%|percent)?$/i,
    action: "set_brightness",
    extractTarget: (m) => m[1].trim(),
    extractBrightness: (m) => parseInt(m[2], 10),
  },
  // Turn on patterns
  {
    regex: /^(?:turn on|switch on|enable|activate)\s+(?:the\s+)?(.+?)(?:\s+lights?)?$/i,
    action: "turn_on",
    extractTarget: (m) => m[1].trim(),
  },
  // Turn off patterns
  {
    regex: /^(?:turn off|switch off|disable|deactivate)\s+(?:the\s+)?(.+?)(?:\s+lights?)?$/i,
    action: "turn_off",
    extractTarget: (m) => m[1].trim(),
  },
  // Toggle patterns
  {
    regex: /^(?:toggle)\s+(?:the\s+)?(.+?)(?:\s+lights?)?$/i,
    action: "toggle",
    extractTarget: (m) => m[1].trim(),
  },
  // Brighten/dim relative (simplified to set)
  {
    regex: /^(?:brighten|increase)\s+(?:the\s+)?(.+?)(?:\s+lights?)?$/i,
    action: "brighten",
    extractTarget: (m) => m[1].trim(),
  },
  {
    regex: /^(?:dim|decrease|lower)\s+(?:the\s+)?(.+?)(?:\s+lights?)?$/i,
    action: "dim",
    extractTarget: (m) => m[1].trim(),
  },
  // Status check
  {
    regex: /^(?:what(?:'s| is)|check|status(?: of)?)\s+(?:the\s+)?(.+?)(?:\s+lights?)?(?:\?)?$/i,
    action: "status",
    extractTarget: (m) => m[1].trim(),
  },
  // Simple "lights on/off" in room
  {
    regex: /^(.+?)\s+(?:lights?\s+)?on$/i,
    action: "turn_on",
    extractTarget: (m) => m[1].trim(),
  },
  {
    regex: /^(.+?)\s+(?:lights?\s+)?off$/i,
    action: "turn_off",
    extractTarget: (m) => m[1].trim(),
  },
];

// ============================================================================
// Parser Class
// ============================================================================

export class CommandParser {
  private entityFuse: Fuse<HAEntity> | null = null;
  private entities: HAEntity[] = [];

  /**
   * Update the list of known entities for fuzzy matching
   */
  setEntities(entities: HAEntity[]): void {
    this.entities = entities;
    this.entityFuse = new Fuse(entities, {
      keys: [
        { name: "friendly_name", weight: 2 },
        { name: "entity_id", weight: 1 },
      ],
      threshold: 0.4, // Allow fuzzy matches
      includeScore: true,
    });
  }

  /**
   * Parse a natural language command into a structured command
   */
  parse(text: string): ParsedCommand {
    const normalizedText = text.trim().toLowerCase();

    // Try each pattern
    for (const pattern of COMMAND_PATTERNS) {
      const match = normalizedText.match(pattern.regex);
      if (match) {
        const target = pattern.extractTarget(match);
        const brightness = pattern.extractBrightness?.(match);
        const scene = pattern.extractScene?.(match);

        return {
          action: pattern.action,
          target,
          brightness,
          scene,
          confidence: 1.0, // Exact regex match
          rawText: text,
        };
      }
    }

    // No pattern matched - try to extract any entity name
    const possibleTarget = this.extractPossibleTarget(normalizedText);
    return {
      action: "unknown",
      target: possibleTarget,
      confidence: 0.3,
      rawText: text,
    };
  }

  /**
   * Find the best matching Home Assistant entity for a target name
   */
  findEntity(target: string, domain?: string): { entity: HAEntity; confidence: number } | null {
    if (!this.entityFuse || this.entities.length === 0) {
      return null;
    }

    // Filter by domain if specified
    const searchEntities = domain
      ? this.entities.filter((e) => e.domain === domain)
      : this.entities;

    if (searchEntities.length === 0) return null;

    // Create a new Fuse instance if we need to filter
    const fuse =
      domain !== undefined
        ? new Fuse(searchEntities, {
            keys: [
              { name: "friendly_name", weight: 2 },
              { name: "entity_id", weight: 1 },
            ],
            threshold: 0.4,
            includeScore: true,
          })
        : this.entityFuse;

    const results = fuse.search(target);
    if (results.length === 0) return null;

    const best = results[0];
    // Fuse score is 0 for perfect match, 1 for no match
    const confidence = 1 - (best.score ?? 0);

    return {
      entity: best.item,
      confidence,
    };
  }

  /**
   * Find all entities matching a target (for group operations)
   */
  findEntities(target: string, domain?: string): HAEntity[] {
    if (!this.entityFuse || this.entities.length === 0) {
      return [];
    }

    const searchEntities = domain
      ? this.entities.filter((e) => e.domain === domain)
      : this.entities;

    const fuse = new Fuse(searchEntities, {
      keys: [
        { name: "friendly_name", weight: 2 },
        { name: "entity_id", weight: 1 },
      ],
      threshold: 0.5,
      includeScore: true,
    });

    const results = fuse.search(target);
    // Return entities with confidence > 0.5
    return results.filter((r) => (r.score ?? 1) < 0.5).map((r) => r.item);
  }

  /**
   * Try to extract a possible entity/room name from unrecognized text
   */
  private extractPossibleTarget(text: string): string {
    // Remove common filler words
    const cleaned = text
      .replace(/\b(the|a|an|please|can you|could you|hey|hi|hello)\b/gi, "")
      .replace(/\s+/g, " ")
      .trim();

    return cleaned;
  }
}

/**
 * Create a human-readable description of a parsed command
 */
export function describeCommand(cmd: ParsedCommand): string {
  switch (cmd.action) {
    case "turn_on":
      return `Turn on ${cmd.target}`;
    case "turn_off":
      return `Turn off ${cmd.target}`;
    case "toggle":
      return `Toggle ${cmd.target}`;
    case "set_brightness":
      return `Set ${cmd.target} to ${cmd.brightness}%`;
    case "brighten":
      return `Brighten ${cmd.target}`;
    case "dim":
      return `Dim ${cmd.target}`;
    case "scene":
      return `Activate ${cmd.scene} scene`;
    case "status":
      return `Check status of ${cmd.target}`;
    default:
      return `Unknown command: ${cmd.rawText}`;
  }
}
