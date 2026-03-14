/**
 * Command Parser Tests
 */

import { describe, it, expect, beforeEach } from "vitest";
import { CommandParser, describeCommand } from "./parser.js";
import type { HAEntity } from "./types.js";

describe("CommandParser", () => {
  let parser: CommandParser;

  beforeEach(() => {
    parser = new CommandParser();
  });

  describe("parse() - Turn On Commands", () => {
    it("should parse 'turn on the living room'", () => {
      const result = parser.parse("turn on the living room");
      expect(result.action).toBe("turn_on");
      expect(result.target).toBe("living room");
      expect(result.confidence).toBe(1.0);
    });

    it("should parse 'switch on kitchen lights'", () => {
      const result = parser.parse("switch on kitchen lights");
      expect(result.action).toBe("turn_on");
      expect(result.target).toBe("kitchen");
    });

    it("should parse 'enable bedroom'", () => {
      const result = parser.parse("enable bedroom");
      expect(result.action).toBe("turn_on");
      expect(result.target).toBe("bedroom");
    });

    it("should parse 'living room on'", () => {
      const result = parser.parse("living room on");
      expect(result.action).toBe("turn_on");
      expect(result.target).toBe("living room");
    });
  });

  describe("parse() - Turn Off Commands", () => {
    it("should parse 'turn off the kitchen'", () => {
      const result = parser.parse("turn off the kitchen");
      expect(result.action).toBe("turn_off");
      expect(result.target).toBe("kitchen");
    });

    it("should parse 'bedroom off'", () => {
      const result = parser.parse("bedroom off");
      expect(result.action).toBe("turn_off");
      expect(result.target).toBe("bedroom");
    });
  });

  describe("parse() - Brightness Commands", () => {
    it("should parse 'dim living room to 50%'", () => {
      const result = parser.parse("dim living room to 50%");
      expect(result.action).toBe("set_brightness");
      expect(result.target).toBe("living room");
      expect(result.brightness).toBe(50);
    });

    it("should parse 'set bedroom to 75 percent'", () => {
      const result = parser.parse("set bedroom to 75 percent");
      expect(result.action).toBe("set_brightness");
      expect(result.target).toBe("bedroom");
      expect(result.brightness).toBe(75);
    });

    it("should parse 'dim kitchen to 30'", () => {
      const result = parser.parse("dim kitchen to 30");
      expect(result.action).toBe("set_brightness");
      expect(result.brightness).toBe(30);
    });
  });

  describe("parse() - Scene Commands", () => {
    it("should parse 'set movie scene'", () => {
      const result = parser.parse("set movie scene");
      expect(result.action).toBe("scene");
      expect(result.scene).toBe("movie");
    });

    it("should parse 'activate dinner mode'", () => {
      const result = parser.parse("activate dinner mode");
      expect(result.action).toBe("scene");
      expect(result.scene).toBe("dinner");
    });

    it("should parse 'scene relax'", () => {
      const result = parser.parse("scene relax");
      expect(result.action).toBe("scene");
      expect(result.scene).toBe("relax");
    });
  });

  describe("parse() - Status Commands", () => {
    it("should parse 'what is the garage'", () => {
      const result = parser.parse("what is the garage");
      expect(result.action).toBe("status");
      expect(result.target).toBe("garage");
    });

    it("should parse 'check living room'", () => {
      const result = parser.parse("check living room");
      expect(result.action).toBe("status");
      expect(result.target).toBe("living room");
    });
  });

  describe("parse() - Unknown Commands", () => {
    it("should return unknown for gibberish", () => {
      const result = parser.parse("asdfghjkl");
      expect(result.action).toBe("unknown");
      expect(result.confidence).toBeLessThan(0.5);
    });
  });

  describe("findEntity() - Fuzzy Matching", () => {
    const mockEntities: HAEntity[] = [
      {
        entity_id: "light.living_room_main",
        friendly_name: "Living Room Main Light",
        state: "on",
        domain: "light",
        attributes: {},
      },
      {
        entity_id: "light.kitchen_ceiling",
        friendly_name: "Kitchen Ceiling",
        state: "off",
        domain: "light",
        attributes: {},
      },
      {
        entity_id: "switch.bedroom_fan",
        friendly_name: "Bedroom Fan",
        state: "off",
        domain: "switch",
        attributes: {},
      },
    ];

    beforeEach(() => {
      parser.setEntities(mockEntities);
    });

    it("should find exact match", () => {
      const result = parser.findEntity("Living Room Main Light");
      expect(result).not.toBeNull();
      expect(result!.entity.entity_id).toBe("light.living_room_main");
      expect(result!.confidence).toBeGreaterThan(0.9);
    });

    it("should find fuzzy match for 'living room'", () => {
      const result = parser.findEntity("living room");
      expect(result).not.toBeNull();
      expect(result!.entity.entity_id).toBe("light.living_room_main");
    });

    it("should find fuzzy match for 'kitchen'", () => {
      const result = parser.findEntity("kitchen");
      expect(result).not.toBeNull();
      expect(result!.entity.entity_id).toBe("light.kitchen_ceiling");
    });

    it("should filter by domain", () => {
      const result = parser.findEntity("bedroom", "switch");
      expect(result).not.toBeNull();
      expect(result!.entity.entity_id).toBe("switch.bedroom_fan");
    });
  });

  describe("describeCommand()", () => {
    it("should describe turn_on command", () => {
      const desc = describeCommand({
        action: "turn_on",
        target: "living room",
        confidence: 1,
        rawText: "turn on living room",
      });
      expect(desc).toBe("Turn on living room");
    });

    it("should describe set_brightness command", () => {
      const desc = describeCommand({
        action: "set_brightness",
        target: "bedroom",
        brightness: 50,
        confidence: 1,
        rawText: "dim bedroom to 50%",
      });
      expect(desc).toBe("Set bedroom to 50%");
    });
  });
});
