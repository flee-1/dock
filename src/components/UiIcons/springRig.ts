/**
 * Zero-dependency second-order damped spring animation runtime for the untitled
 * dock's own custom monochromatic SVG interface icons.
 *
 * - Keeps live position AND velocity across interruptions (rapid re-hovers blend
 *   momentum smoothly instead of snapping back to frame 0).
 * - Prevents hover+click double-triggers (ignores mouse-driven focusin and
 *   guards rapid re-triggers within a brief cooldown).
 * - Press feedback acts cohesively on the entire SVG icon rather than squishing
 *   a single sub-layer (like one slider knob or only the trash bin body).
 * - Stops requestAnimationFrame completely once all channels settle (0% idle CPU).
 * - Honors prefers-reduced-motion: reduce.
 */

export interface Pose {
  x?: number;
  y?: number;
  r?: number;
  sx?: number;
  sy?: number;
  o?: number;
}

export interface SpringSpec {
  stiffness: number;
  damping: number;
}

export interface RigBeat {
  atMs: number;
  layer: string;
  target: Pose;
  spring?: SpringSpec;
}

export interface RigDefinition {
  beats: RigBeat[];
  defaultSpring: SpringSpec;
  /** Optional modulo normalization on settle (e.g. 360 for full-turn spins) */
  wrapRotation?: boolean;
  /** Which ancestor selector triggers playback (defaults to nearest interactive control) */
  triggerSelector?: string;
}

interface ChannelState {
  value: number;
  velocity: number;
  target: number;
  stiffness: number;
  damping: number;
  rest: number;
}

interface LayerState {
  el: SVGGElement;
  x: ChannelState;
  y: ChannelState;
  r: ChannelState;
  sx: ChannelState;
  sy: ChannelState;
  o: ChannelState;
}

interface PendingBeat {
  fireAt: number;
  layer: string;
  target: Pose;
  spring: SpringSpec;
}

const PRESS_SPRING: SpringSpec = { stiffness: 640, damping: 28 };
const RETRIGGER_COOLDOWN_MS = 160;

function makeChannel(rest: number, spring: SpringSpec): ChannelState {
  return {
    value: rest,
    velocity: 0,
    target: rest,
    stiffness: spring.stiffness,
    damping: spring.damping,
    rest,
  };
}

function stepChannel(ch: ChannelState, dt: number): boolean {
  const disp = ch.value - ch.target;
  const force = -ch.stiffness * disp - ch.damping * ch.velocity;
  ch.velocity += force * dt;
  ch.value += ch.velocity * dt;

  if (Math.abs(ch.value - ch.target) < 0.008 && Math.abs(ch.velocity) < 0.015) {
    ch.value = ch.target;
    ch.velocity = 0;
    return true;
  }
  return false;
}

function isAtRest(ch: ChannelState): boolean {
  return Math.abs(ch.value - ch.rest) < 0.008 && Math.abs(ch.velocity) < 0.015;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export class SpringRigController {
  private readonly svg: SVGSVGElement;
  private readonly def: RigDefinition;
  private readonly layers = new Map<string, LayerState>();
  private readonly pressScale: ChannelState;
  private pending: PendingBeat[] = [];
  private rafId: number | null = null;
  private lastTime = 0;
  private lastPlayAt = 0;
  private triggerEl: Element | null = null;
  private destroyed = false;

  constructor(svg: SVGSVGElement, def: RigDefinition) {
    this.svg = svg;
    this.def = def;
    this.pressScale = makeChannel(1, PRESS_SPRING);

    const nodes = svg.querySelectorAll<SVGGElement>("g[data-rig]");
    nodes.forEach((el) => {
      const name = el.getAttribute("data-rig");
      if (!name) return;
      this.layers.set(name, {
        el,
        x: makeChannel(0, def.defaultSpring),
        y: makeChannel(0, def.defaultSpring),
        r: makeChannel(0, def.defaultSpring),
        sx: makeChannel(1, def.defaultSpring),
        sy: makeChannel(1, def.defaultSpring),
        o: makeChannel(1, def.defaultSpring),
      });
    });

    this.attachListeners();
  }

  private onPointerEnter = () => {
    this.play();
  };

  private onFocusIn = () => {
    // Only trigger on keyboard focus — clicking a hovered button fires focusin
    // too, which would otherwise restart the hover animation mid-flight.
    if (this.triggerEl && this.triggerEl.matches(":focus-visible")) {
      this.play();
    }
  };

  private onPointerDown = () => {
    if (this.destroyed || prefersReducedMotion()) return;
    // Cohesive subtle press on the whole SVG without interfering with sub-layer beats
    this.pressScale.target = 0.89;
    this.pressScale.stiffness = 780;
    this.pressScale.damping = 34;
    this.ensureLoop();
  };

  private onPointerRelease = () => {
    if (this.destroyed) return;
    if (this.pressScale.target !== 1) {
      this.pressScale.target = 1;
      this.pressScale.stiffness = PRESS_SPRING.stiffness;
      this.pressScale.damping = PRESS_SPRING.damping;
      this.ensureLoop();
    }
  };

  private attachListeners() {
    const selector =
      this.def.triggerSelector ??
      "button, a, label, [role='tab'], [role='menuitem']";
    this.triggerEl = this.svg.closest(selector) ?? this.svg;
    this.triggerEl.addEventListener("pointerenter", this.onPointerEnter);
    this.triggerEl.addEventListener("focusin", this.onFocusIn);
    this.triggerEl.addEventListener("pointerdown", this.onPointerDown);
    this.triggerEl.addEventListener("pointerup", this.onPointerRelease);
    this.triggerEl.addEventListener("pointerleave", this.onPointerRelease);
    this.triggerEl.addEventListener("pointercancel", this.onPointerRelease);
  }

  public play() {
    if (this.destroyed || prefersReducedMotion()) return;
    const now = performance.now();
    if (now - this.lastPlayAt < RETRIGGER_COOLDOWN_MS) {
      return;
    }
    this.lastPlayAt = now;

    this.pending = this.def.beats.map((b) => ({
      fireAt: now + b.atMs,
      layer: b.layer,
      target: b.target,
      spring: b.spring ?? this.def.defaultSpring,
    }));

    this.flushDueBeats(now);
    this.ensureLoop();
  }

  private flushDueBeats(now: number) {
    if (this.pending.length === 0) return;
    const remaining: PendingBeat[] = [];
    for (const beat of this.pending) {
      if (beat.fireAt <= now) {
        const layer = this.layers.get(beat.layer);
        if (!layer) continue;
        const t = beat.target;
        const sp = beat.spring;
        if (t.x !== undefined) {
          layer.x.target = t.x;
          layer.x.stiffness = sp.stiffness;
          layer.x.damping = sp.damping;
        }
        if (t.y !== undefined) {
          layer.y.target = t.y;
          layer.y.stiffness = sp.stiffness;
          layer.y.damping = sp.damping;
        }
        if (t.r !== undefined) {
          if (this.def.wrapRotation) {
            // Keep spin continuous instead of snapping backward mid-rotation
            const nearestTurn = Math.round(layer.r.value / 360) * 360;
            layer.r.target =
              Math.abs(t.r) >= 359
                ? nearestTurn + Math.sign(t.r) * 360
                : nearestTurn + t.r;
          } else {
            layer.r.target = t.r;
          }
          layer.r.stiffness = sp.stiffness;
          layer.r.damping = sp.damping;
        }
        if (t.sx !== undefined) {
          layer.sx.target = t.sx;
          layer.sx.stiffness = sp.stiffness;
          layer.sx.damping = sp.damping;
        }
        if (t.sy !== undefined) {
          layer.sy.target = t.sy;
          layer.sy.stiffness = sp.stiffness;
          layer.sy.damping = sp.damping;
        }
        if (t.o !== undefined) {
          layer.o.target = t.o;
          layer.o.stiffness = sp.stiffness;
          layer.o.damping = sp.damping;
        }
      } else {
        remaining.push(beat);
      }
    }
    this.pending = remaining;
  }

  private ensureLoop() {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    if (this.destroyed) {
      this.rafId = null;
      return;
    }

    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.032);
    const subDt = dt / 2;

    this.flushDueBeats(now);

    let allDone = this.pending.length === 0;

    // Step cohesive press scale on the outer <svg> element
    for (let i = 0; i < 2; i++) {
      stepChannel(this.pressScale, subDt);
    }
    if (
      Math.abs(this.pressScale.value - 1) < 0.004 &&
      Math.abs(this.pressScale.velocity) < 0.01 &&
      this.pressScale.target === 1
    ) {
      this.pressScale.value = 1;
      this.pressScale.velocity = 0;
      this.svg.style.transform = "";
    } else {
      this.svg.style.transform = `scale(${this.pressScale.value.toFixed(3)})`;
      allDone = false;
    }

    this.layers.forEach((layer) => {
      for (let i = 0; i < 2; i++) {
        stepChannel(layer.x, subDt);
        stepChannel(layer.y, subDt);
        stepChannel(layer.r, subDt);
        stepChannel(layer.sx, subDt);
        stepChannel(layer.sy, subDt);
        stepChannel(layer.o, subDt);
      }

      const tx = layer.x.value;
      const ty = layer.y.value;
      const rot = layer.r.value;
      const sx = layer.sx.value;
      const sy = layer.sy.value;
      const op = Math.max(0, Math.min(1, layer.o.value));

      const wrappedSettle =
        this.def.wrapRotation &&
        this.pending.length === 0 &&
        Math.abs(layer.r.value - layer.r.target) < 0.08 &&
        Math.abs(layer.r.velocity) < 0.08;

      if (wrappedSettle && Math.abs(layer.r.target) >= 359) {
        layer.r.value = 0;
        layer.r.target = 0;
        layer.r.velocity = 0;
      }

      const settled =
        isAtRest(layer.x) &&
        isAtRest(layer.y) &&
        isAtRest(layer.r) &&
        isAtRest(layer.sx) &&
        isAtRest(layer.sy) &&
        isAtRest(layer.o);

      if (settled && this.pending.length === 0) {
        layer.el.style.transform = "";
        layer.el.style.opacity = "";
      } else {
        layer.el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(
          2
        )}px, 0) rotate(${rot.toFixed(2)}deg) scale(${sx.toFixed(3)}, ${sy.toFixed(
          3
        )})`;
        if (Math.abs(op - 1) > 0.005) {
          layer.el.style.opacity = op.toFixed(3);
        } else if (layer.el.style.opacity) {
          layer.el.style.opacity = "";
        }
        allDone = false;
      }
    });

    if (allDone) {
      this.rafId = null;
    } else {
      this.rafId = window.requestAnimationFrame(this.tick);
    }
  };

  public destroy() {
    this.destroyed = true;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.triggerEl) {
      this.triggerEl.removeEventListener("pointerenter", this.onPointerEnter);
      this.triggerEl.removeEventListener("focusin", this.onFocusIn);
      this.triggerEl.removeEventListener("pointerdown", this.onPointerDown);
      this.triggerEl.removeEventListener("pointerup", this.onPointerRelease);
      this.triggerEl.removeEventListener("pointerleave", this.onPointerRelease);
      this.triggerEl.removeEventListener("pointercancel", this.onPointerRelease);
      this.triggerEl = null;
    }
    this.svg.style.transform = "";
  }
}
