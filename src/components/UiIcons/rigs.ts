import type { RigDefinition, SpringSpec } from "./springRig";

/**
 * Tuned object-physical spring choreographies inspired by jiggicons.com:
 * crisp anticipation, expressive impulse, lively damped overshoot, exact rest.
 */
const SNAPPY: SpringSpec = { stiffness: 520, damping: 22 };
const PLAYFUL: SpringSpec = { stiffness: 420, damping: 16 };
const CRISP: SpringSpec = { stiffness: 620, damping: 26 };
const SETTLE: SpringSpec = { stiffness: 320, damping: 19 };
const SPIN: SpringSpec = { stiffness: 210, damping: 19 };

export const UI_RIGS: Record<string, RigDefinition> = {
  close: {
    defaultSpring: PLAYFUL,
    beats: [
      { atMs: 0, layer: "a", target: { sx: 0.82, sy: 0.82, r: -10 }, spring: CRISP },
      { atMs: 85, layer: "a", target: { sx: 1.08, sy: 1.08, r: 14 }, spring: PLAYFUL },
      { atMs: 195, layer: "a", target: { sx: 1, sy: 1, r: 0 }, spring: SETTLE },
    ],
  },

  sliders: {
    defaultSpring: SNAPPY,
    beats: [
      { atMs: 0, layer: "k1", target: { x: -2.4, sx: 1.15, sy: 1.15 }, spring: CRISP },
      { atMs: 55, layer: "k2", target: { x: 2.4, sx: 1.15, sy: 1.15 }, spring: CRISP },
      { atMs: 105, layer: "k3", target: { x: -2.0, sx: 1.14, sy: 1.14 }, spring: CRISP },
      { atMs: 210, layer: "k1", target: { x: 0, sx: 1, sy: 1 }, spring: PLAYFUL },
      { atMs: 260, layer: "k2", target: { x: 0, sx: 1, sy: 1 }, spring: PLAYFUL },
      { atMs: 310, layer: "k3", target: { x: 0, sx: 1, sy: 1 }, spring: PLAYFUL },
    ],
  },

  apps: {
    defaultSpring: PLAYFUL,
    beats: [
      { atMs: 0, layer: "tr", target: { x: -0.2, y: 0.45, r: -5, sx: 0.93, sy: 0.93 }, spring: CRISP },
      { atMs: 75, layer: "tr", target: { x: 1.6, y: -1.8, r: 14, sx: 1.09, sy: 1.09 }, spring: PLAYFUL },
      { atMs: 85, layer: "base", target: { x: -0.45, y: 0.45, sx: 0.97, sy: 0.97 }, spring: SNAPPY },
      { atMs: 235, layer: "tr", target: { x: 0, y: 0, r: 0, sx: 1, sy: 1 }, spring: SETTLE },
      { atMs: 235, layer: "base", target: { x: 0, y: 0, sx: 1, sy: 1 }, spring: SETTLE },
    ],
  },

  theme: {
    defaultSpring: PLAYFUL,
    triggerSelector: "button, .settings-section",
    beats: [
      { atMs: 0, layer: "body", target: { r: -22, sx: 1.09, sy: 1.09 }, spring: SNAPPY },
      { atMs: 160, layer: "body", target: { r: 14, sx: 1.03, sy: 1.03 }, spring: PLAYFUL },
      { atMs: 310, layer: "body", target: { r: 0, sx: 1, sy: 1 }, spring: SETTLE },
    ],
  },

  position: {
    defaultSpring: PLAYFUL,
    triggerSelector: ".settings-section",
    beats: [
      { atMs: 0, layer: "pill", target: { x: -3.2 }, spring: SNAPPY },
      { atMs: 150, layer: "pill", target: { x: 3.2 }, spring: PLAYFUL },
      { atMs: 300, layer: "pill", target: { x: 0 }, spring: SETTLE },
    ],
  },

  behavior: {
    defaultSpring: PLAYFUL,
    triggerSelector: ".settings-section",
    beats: [
      { atMs: 0, layer: "dot", target: { x: -7.2, sx: 0.88, sy: 1.08 }, spring: CRISP },
      { atMs: 185, layer: "dot", target: { x: 0, sx: 1, sy: 1 }, spring: PLAYFUL },
    ],
  },

  power: {
    defaultSpring: SNAPPY,
    triggerSelector: "button, .settings-section",
    beats: [
      { atMs: 0, layer: "stem", target: { y: 2.8 }, spring: CRISP },
      { atMs: 25, layer: "ring", target: { sx: 1.1, sy: 0.88 }, spring: CRISP },
      { atMs: 170, layer: "stem", target: { y: 0 }, spring: PLAYFUL },
      { atMs: 175, layer: "ring", target: { sx: 1, sy: 1 }, spring: PLAYFUL },
    ],
  },

  search: {
    defaultSpring: SNAPPY,
    triggerSelector: ".search-wrap, button",
    beats: [
      { atMs: 0, layer: "glass", target: { x: -1.6, y: -1.1, r: -9 }, spring: SNAPPY },
      { atMs: 145, layer: "glass", target: { x: 1.9, y: 0.9, r: 8 }, spring: PLAYFUL },
      { atMs: 290, layer: "glass", target: { x: 0, y: 0, r: 0 }, spring: SETTLE },
    ],
  },

  plus: {
    defaultSpring: PLAYFUL,
    beats: [
      { atMs: 0, layer: "body", target: { sx: 0.78, sy: 0.78, r: -8 }, spring: CRISP },
      { atMs: 85, layer: "body", target: { sx: 1.2, sy: 1.2, r: 12 }, spring: PLAYFUL },
      { atMs: 210, layer: "body", target: { sx: 1, sy: 1, r: 0 }, spring: SETTLE },
    ],
  },

  back: {
    defaultSpring: SNAPPY,
    beats: [
      { atMs: 0, layer: "arrow", target: { x: -2.4 }, spring: CRISP },
      { atMs: 130, layer: "arrow", target: { x: 0.6 }, spring: PLAYFUL },
      { atMs: 230, layer: "arrow", target: { x: 0 }, spring: SETTLE },
    ],
  },

  trash: {
    defaultSpring: PLAYFUL,
    beats: [
      { atMs: 0, layer: "lid", target: { r: -32, y: -1.8 }, spring: SNAPPY },
      { atMs: 185, layer: "lid", target: { r: 0, y: 0 }, spring: CRISP },
      { atMs: 245, layer: "body", target: { sx: 1.1, sy: 0.84 }, spring: CRISP },
      { atMs: 325, layer: "body", target: { sx: 1, sy: 1 }, spring: PLAYFUL },
    ],
  },

  folder: {
    defaultSpring: PLAYFUL,
    beats: [
      { atMs: 0, layer: "back", target: { y: -2.4, sx: 0.95, sy: 1.06 }, spring: SNAPPY },
      { atMs: 0, layer: "flap", target: { y: -2.8, sx: 0.95, sy: 1.06 }, spring: SNAPPY },
      { atMs: 130, layer: "back", target: { y: 0.5, sx: 1.08, sy: 0.88 }, spring: CRISP },
      { atMs: 130, layer: "flap", target: { y: 0.2, sx: 1.08, sy: 0.88 }, spring: CRISP },
      { atMs: 220, layer: "back", target: { y: 0, sx: 1, sy: 1 }, spring: SETTLE },
      { atMs: 220, layer: "flap", target: { y: 0, sx: 1, sy: 1 }, spring: SETTLE },
    ],
  },

  open: {
    defaultSpring: PLAYFUL,
    beats: [
      { atMs: 0, layer: "arrow", target: { x: -1.8, y: 1.8 }, spring: CRISP },
      { atMs: 80, layer: "arrow", target: { x: 2.8, y: -2.8 }, spring: PLAYFUL },
      { atMs: 95, layer: "frame", target: { x: -1.0, y: 1.0 }, spring: SNAPPY },
      { atMs: 230, layer: "arrow", target: { x: 0, y: 0 }, spring: SETTLE },
      { atMs: 230, layer: "frame", target: { x: 0, y: 0 }, spring: SETTLE },
    ],
  },

  eye: {
    defaultSpring: SNAPPY,
    beats: [
      { atMs: 0, layer: "lid", target: { sy: 0.14 }, spring: CRISP },
      { atMs: 110, layer: "lid", target: { sy: 1.08 }, spring: PLAYFUL },
      { atMs: 160, layer: "iris", target: { x: 1.9 }, spring: SNAPPY },
      { atMs: 240, layer: "lid", target: { sy: 1 }, spring: SETTLE },
      { atMs: 295, layer: "iris", target: { x: -1.3 }, spring: PLAYFUL },
      { atMs: 420, layer: "iris", target: { x: 0 }, spring: SETTLE },
    ],
  },

  restore: {
    defaultSpring: SPIN,
    wrapRotation: true,
    beats: [
      { atMs: 0, layer: "spin", target: { r: 30 }, spring: CRISP },
      { atMs: 90, layer: "spin", target: { r: -360 }, spring: SPIN },
    ],
  },

  check: {
    defaultSpring: PLAYFUL,
    beats: [
      { atMs: 0, layer: "mark", target: { sx: 0.84, sy: 0.84, r: -10 }, spring: CRISP },
      { atMs: 85, layer: "mark", target: { sx: 1.18, sy: 1.18, r: 8 }, spring: PLAYFUL },
      { atMs: 220, layer: "mark", target: { sx: 1, sy: 1, r: 0 }, spring: SETTLE },
    ],
  },

  front: {
    defaultSpring: PLAYFUL,
    beats: [
      { atMs: 0, layer: "top", target: { x: 1.6, y: -1.6, sx: 1.11, sy: 1.11 }, spring: SNAPPY },
      { atMs: 20, layer: "back", target: { x: -1.3, y: 1.3, sx: 0.92, sy: 0.92 }, spring: SNAPPY },
      { atMs: 215, layer: "top", target: { x: 0, y: 0, sx: 1, sy: 1 }, spring: SETTLE },
      { atMs: 215, layer: "back", target: { x: 0, y: 0, sx: 1, sy: 1 }, spring: SETTLE },
    ],
  },
};
