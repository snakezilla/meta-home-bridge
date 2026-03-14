/**
 * Home Assistant WebSocket Client for meta-home-bridge
 *
 * Wraps the official home-assistant-js-websocket library with:
 * - Entity discovery and caching
 * - Service call helpers
 * - Reconnection handling
 *
 * Connection Flow:
 * ┌─────────┐    ┌─────────────┐    ┌─────────────┐
 * │ Connect │───▶│ Authenticate│───▶│ Fetch States│
 * └─────────┘    └─────────────┘    └─────────────┘
 *                                          │
 *                                          ▼
 *                               ┌─────────────────────┐
 *                               │ Subscribe to Events │
 *                               └─────────────────────┘
 */

import {
  createConnection,
  createLongLivedTokenAuth,
  subscribeEntities,
  callService,
  type Connection,
  type HassEntities,
  type HassEntity,
} from "home-assistant-js-websocket";
import type { HAEntity, HAServiceCall, HACallResult, ParsedCommand } from "./types.js";

// ============================================================================
// Home Assistant Client
// ============================================================================

export class HomeAssistantClient {
  private connection: Connection | null = null;
  private entities: Map<string, HAEntity> = new Map();
  private url: string;
  private token: string;
  private onEntitiesUpdate?: (entities: HAEntity[]) => void;

  constructor(url: string, token: string) {
    // Convert http(s) URL to ws(s) URL
    this.url = url.replace(/^http/, "ws") + "/api/websocket";
    this.token = token;
  }

  /**
   * Connect to Home Assistant
   */
  async connect(): Promise<void> {
    const auth = createLongLivedTokenAuth(this.url.replace("/api/websocket", ""), this.token);

    this.connection = await createConnection({ auth });

    // Subscribe to entity state changes
    subscribeEntities(this.connection, (entities) => {
      this.updateEntities(entities);
    });

    console.log("Connected to Home Assistant");
  }

  /**
   * Disconnect from Home Assistant
   */
  disconnect(): void {
    if (this.connection) {
      this.connection.close();
      this.connection = null;
    }
  }

  /**
   * Set callback for entity updates
   */
  onEntitiesChanged(callback: (entities: HAEntity[]) => void): void {
    this.onEntitiesUpdate = callback;
  }

  /**
   * Get all cached entities
   */
  getEntities(): HAEntity[] {
    return Array.from(this.entities.values());
  }

  /**
   * Get entities by domain (e.g., "light", "switch")
   */
  getEntitiesByDomain(domain: string): HAEntity[] {
    return this.getEntities().filter((e) => e.domain === domain);
  }

  /**
   * Get a specific entity by ID
   */
  getEntity(entityId: string): HAEntity | undefined {
    return this.entities.get(entityId);
  }

  /**
   * Execute a parsed command
   */
  async executeCommand(command: ParsedCommand, entityId: string): Promise<HACallResult> {
    if (!this.connection) {
      return { success: false, message: "Not connected to Home Assistant" };
    }

    const entity = this.getEntity(entityId);
    if (!entity) {
      return { success: false, message: `Entity not found: ${entityId}` };
    }

    try {
      const serviceCall = this.commandToServiceCall(command, entity);
      await this.callService(serviceCall);

      // Get updated entity state
      const updatedEntity = this.getEntity(entityId);
      const stateDescription = updatedEntity ? ` (now ${updatedEntity.state})` : "";

      return {
        success: true,
        message: `${this.describeAction(command.action)} ${entity.friendly_name}${stateDescription}`,
        affectedEntities: updatedEntity ? [updatedEntity] : undefined,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return { success: false, message: `Failed to execute: ${message}` };
    }
  }

  /**
   * Call a Home Assistant service directly
   */
  async callService(call: HAServiceCall): Promise<void> {
    if (!this.connection) {
      throw new Error("Not connected to Home Assistant");
    }

    await callService(
      this.connection,
      call.domain,
      call.service,
      {
        ...call.data,
        entity_id: call.entity_id,
      }
    );
  }

  /**
   * Get status of an entity as a human-readable string
   */
  getEntityStatus(entityId: string): string {
    const entity = this.getEntity(entityId);
    if (!entity) return "Entity not found";

    const attrs = entity.attributes as Record<string, unknown>;
    let status = `${entity.friendly_name} is ${entity.state}`;

    // Add brightness for lights
    if (entity.domain === "light" && entity.state === "on" && attrs.brightness) {
      const brightnessPercent = Math.round(((attrs.brightness as number) / 255) * 100);
      status += ` at ${brightnessPercent}%`;
    }

    return status;
  }

  // ============================================================================
  // Private Methods
  // ============================================================================

  private updateEntities(hassEntities: HassEntities): void {
    this.entities.clear();

    for (const [entityId, hassEntity] of Object.entries(hassEntities)) {
      const entity = this.convertEntity(entityId, hassEntity);
      this.entities.set(entityId, entity);
    }

    // Notify listener
    if (this.onEntitiesUpdate) {
      this.onEntitiesUpdate(this.getEntities());
    }
  }

  private convertEntity(entityId: string, hass: HassEntity): HAEntity {
    const [domain] = entityId.split(".");
    return {
      entity_id: entityId,
      friendly_name: (hass.attributes.friendly_name as string) || entityId,
      state: hass.state,
      domain,
      attributes: hass.attributes as Record<string, unknown>,
    };
  }

  private commandToServiceCall(command: ParsedCommand, entity: HAEntity): HAServiceCall {
    const domain = entity.domain;

    switch (command.action) {
      case "turn_on":
        return { domain, service: "turn_on", entity_id: entity.entity_id };

      case "turn_off":
        return { domain, service: "turn_off", entity_id: entity.entity_id };

      case "toggle":
        return { domain, service: "toggle", entity_id: entity.entity_id };

      case "set_brightness":
        // Convert percentage to 0-255 range
        const brightness = Math.round(((command.brightness ?? 100) / 100) * 255);
        return {
          domain,
          service: "turn_on",
          entity_id: entity.entity_id,
          data: { brightness },
        };

      case "brighten":
        return {
          domain,
          service: "turn_on",
          entity_id: entity.entity_id,
          data: { brightness_step_pct: 20 },
        };

      case "dim":
        return {
          domain,
          service: "turn_on",
          entity_id: entity.entity_id,
          data: { brightness_step_pct: -20 },
        };

      case "scene":
        return {
          domain: "scene",
          service: "turn_on",
          entity_id: `scene.${command.scene?.replace(/\s+/g, "_").toLowerCase()}`,
        };

      default:
        throw new Error(`Unsupported action: ${command.action}`);
    }
  }

  private describeAction(action: string): string {
    const descriptions: Record<string, string> = {
      turn_on: "Turned on",
      turn_off: "Turned off",
      toggle: "Toggled",
      set_brightness: "Set brightness of",
      brighten: "Brightened",
      dim: "Dimmed",
      scene: "Activated scene",
    };
    return descriptions[action] || action;
  }
}
