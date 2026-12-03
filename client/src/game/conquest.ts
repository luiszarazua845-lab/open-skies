// Rules of the conquest campaign and the Vorthak fleet that competes with the player.
// This file is a plain simulation with no rendering, so it keeps running while the player
// is on a planet's surface and can be tested without a browser.
import { DESTINATIONS, DESTINATION_BY_ID, WIN_WORLDS, type DestinationId } from "./gameData";

export type Owner = "none" | "player" | "rival";
export type ShipKind = "flagship" | "raider";

export type SimShip = {
  id: number;
  kind: ShipKind;
  x: number;
  z: number;
  heading: number;
  speed: number;
  health: number;
  maxHealth: number;
  targetId: DestinationId | null;
  state: "docked" | "travel" | "claim" | "hunt";
  fireCooldown: number;
  dockTimer: number;
  /** 0..1 engine output for the renderer. */
  thrust: number;
};

export type SimEvent =
  | { type: "claim-started"; world: DestinationId; shipId: number }
  | { type: "claimed"; world: DestinationId }
  | { type: "contested"; world: DestinationId }
  | { type: "liberated"; world: DestinationId }
  | { type: "conquered"; world: DestinationId }
  | { type: "raider-launched"; shipId: number }
  | { type: "flagship-launched"; shipId: number }
  | { type: "ship-destroyed"; kind: ShipKind; shipId: number; x: number; z: number }
  | { type: "fire"; shipId: number; fromX: number; fromZ: number; dirX: number; dirZ: number }
  | { type: "victory"; winner: "player" | "rival" };

export const TUNING = {
  /** Seconds one flagship needs to claim a free world. Raiders count 0.7. */
  claimSeconds: 230,
  flagshipDepartDelay: 70,
  raiderBuildSeconds: 120,
  maxRaiders: 2,
  flagshipRespawnSeconds: 45,
  /** Player this close to a world (beyond its radius) blocks claims and frees rival worlds. */
  contestRange: 11,
  liberateSeconds: 12,
  flagshipHealth: 30,
  raiderHealth: 8,
  flagshipSpeed: 14,
  raiderSpeed: 17,
  huntRange: 20,
  starAvoidRadius: 11,
};

const STRENGTH: Record<ShipKind, number> = { flagship: 1, raider: 0.7 };

function wrapAngle(a: number) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class Conquest {
  owner: Record<DestinationId, Owner>;
  /** Vorthak claim progress on unclaimed worlds, 0..1. */
  claim: Record<DestinationId, number>;
  /** Player progress freeing a Vorthak-held world, 0..1. */
  liberation: Record<DestinationId, number>;
  ships: SimShip[] = [];
  shipyardActive = true;
  /** 0..1 progress of the raider under construction. */
  buildProgress = 0;
  /** Seconds until the flagship is rebuilt; negative means never. */
  flagshipRespawn = 0;
  elapsed = 0;
  winner: "player" | "rival" | null = null;
  private nextId = 1;
  private events: SimEvent[] = [];
  private contestedPing = 0;

  constructor() {
    this.owner = Object.fromEntries(DESTINATIONS.map((d) => [d.id, "none"])) as Record<DestinationId, Owner>;
    this.claim = Object.fromEntries(DESTINATIONS.map((d) => [d.id, 0])) as Record<DestinationId, number>;
    this.liberation = Object.fromEntries(DESTINATIONS.map((d) => [d.id, 0])) as Record<DestinationId, number>;
    this.owner.kyros = "rival";
    this.spawn("flagship", true);
  }

  count(owner: Owner) {
    return DESTINATIONS.filter((d) => this.owner[d.id] === owner).length;
  }

  drainEvents() {
    return this.events.splice(0);
  }

  get flagship() {
    return this.ships.find((ship) => ship.kind === "flagship") ?? null;
  }

  get raiders() {
    return this.ships.filter((ship) => ship.kind === "raider");
  }

  /** The strongest claim in progress, for HUD warnings. */
  get activeClaim() {
    let best: { world: DestinationId; progress: number } | null = null;
    for (const d of DESTINATIONS) {
      const p = this.claim[d.id];
      if (this.owner[d.id] === "none" && p > 0.01 && (!best || p > best.progress)) best = { world: d.id, progress: p };
    }
    return best;
  }

  conquerByPlayer(world: DestinationId) {
    this.owner[world] = "player";
    this.claim[world] = 0;
    this.liberation[world] = 0;
    if (world === "kyros") {
      this.shipyardActive = false;
      this.buildProgress = 0;
      this.flagshipRespawn = -1;
    }
    this.events.push({ type: "conquered", world });
    this.checkVictory();
  }

  /** Returns true when the ship was destroyed. */
  damageShip(shipId: number, amount: number) {
    const ship = this.ships.find((s) => s.id === shipId);
    if (!ship) return false;
    ship.health -= amount;
    if (ship.health > 0) return false;
    this.ships = this.ships.filter((s) => s !== ship);
    this.events.push({ type: "ship-destroyed", kind: ship.kind, shipId: ship.id, x: ship.x, z: ship.z });
    if (ship.kind === "flagship") this.flagshipRespawn = this.shipyardActive ? TUNING.flagshipRespawnSeconds : -1;
    return true;
  }

  private dockPoint() {
    const kyros = DESTINATION_BY_ID.kyros.position;
    return { x: kyros.x + 6.5, z: kyros.z + 4.5 };
  }

  private spawn(kind: ShipKind, docked: boolean) {
    const dock = this.dockPoint();
    const ship: SimShip = {
      id: this.nextId++,
      kind,
      x: dock.x + (kind === "raider" ? 2.5 : 0),
      z: dock.z + (kind === "raider" ? -2 : 0),
      heading: Math.PI * 0.75,
      speed: 0,
      health: kind === "flagship" ? TUNING.flagshipHealth : TUNING.raiderHealth,
      maxHealth: kind === "flagship" ? TUNING.flagshipHealth : TUNING.raiderHealth,
      targetId: null,
      state: docked ? "docked" : "travel",
      fireCooldown: 1.5,
      dockTimer: docked ? TUNING.flagshipDepartDelay : 0,
      thrust: 0,
    };
    this.ships.push(ship);
    return ship;
  }

  private checkVictory() {
    if (this.winner) return;
    if (this.count("player") >= WIN_WORLDS) this.winner = "player";
    else if (this.count("rival") >= WIN_WORLDS) this.winner = "rival";
    if (this.winner) this.events.push({ type: "victory", winner: this.winner });
  }

  private pickTarget(ship: SimShip) {
    const taken = new Set(this.ships.filter((s) => s !== ship && s.targetId).map((s) => s.targetId));
    const open = DESTINATIONS.filter((d) => d.rivalClaimable && this.owner[d.id] === "none");
    const free = open.filter((d) => !taken.has(d.id));
    const pool = free.length > 0 ? free : open;
    let best: DestinationId | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const d of pool) {
      // Prefer worlds that are already part-claimed, then the nearest.
      const score = Math.hypot(d.position.x - ship.x, d.position.z - ship.z) - this.claim[d.id] * 40;
      if (score < bestScore) {
        bestScore = score;
        best = d.id;
      }
    }
    return best;
  }

  private steer(ship: SimShip, tx: number, tz: number, maxSpeed: number, dt: number, arriveRadius = 4) {
    let dx = tx - ship.x;
    let dz = tz - ship.z;
    const dist = Math.hypot(dx, dz);
    // Keep clear of the star in the middle of the system.
    const starDist = Math.hypot(ship.x, ship.z);
    if (starDist < TUNING.starAvoidRadius + 4 && starDist > 0.01) {
      const push = (TUNING.starAvoidRadius + 4 - starDist) / 4;
      dx += (ship.x / starDist) * push * 14;
      dz += (ship.z / starDist) * push * 14;
    }
    const want = Math.atan2(dx, dz);
    ship.heading = wrapAngle(ship.heading + wrapAngle(want - ship.heading) * Math.min(1, dt * 3.2));
    const desiredSpeed = dist < arriveRadius ? maxSpeed * Math.max(0.12, dist / arriveRadius) : maxSpeed;
    ship.speed += (desiredSpeed - ship.speed) * Math.min(1, dt * 1.8);
    ship.x += Math.sin(ship.heading) * ship.speed * dt;
    ship.z += Math.cos(ship.heading) * ship.speed * dt;
    ship.thrust = Math.min(1, ship.speed / maxSpeed + 0.1);
    return dist;
  }

  update(dt: number, player: { x: number; z: number } | null) {
    if (this.winner) return;
    this.elapsed += dt;
    this.contestedPing = Math.max(0, this.contestedPing - dt);

    // Shipyard: builds raiders for as long as the Vorthak hold Kyros.
    if (this.shipyardActive) {
      if (this.raiders.length < TUNING.maxRaiders) {
        this.buildProgress += dt / TUNING.raiderBuildSeconds;
        if (this.buildProgress >= 1) {
          this.buildProgress = 0;
          const raider = this.spawn("raider", false);
          this.events.push({ type: "raider-launched", shipId: raider.id });
        }
      }
    }
    if (this.flagshipRespawn > 0 && !this.flagship) {
      this.flagshipRespawn -= dt;
      if (this.flagshipRespawn <= 0) {
        const ship = this.spawn("flagship", false);
        this.events.push({ type: "flagship-launched", shipId: ship.id });
      }
    }

    const claiming = new Map<DestinationId, number>();
    for (const ship of this.ships) {
      ship.fireCooldown = Math.max(0, ship.fireCooldown - dt);
      const maxSpeed = ship.kind === "flagship" ? TUNING.flagshipSpeed : TUNING.raiderSpeed;

      if (ship.state === "docked") {
        ship.dockTimer -= dt;
        ship.thrust = 0;
        if (ship.dockTimer <= 0) {
          ship.state = "travel";
          this.events.push({ type: "flagship-launched", shipId: ship.id });
        }
        continue;
      }

      // Engage the player when close.
      const toPlayer = player ? Math.hypot(player.x - ship.x, player.z - ship.z) : Number.POSITIVE_INFINITY;
      if (player && toPlayer < TUNING.huntRange) ship.state = "hunt";
      else if (ship.state === "hunt" && (!player || toPlayer > TUNING.huntRange * 1.5)) ship.state = "travel";

      if (ship.state === "hunt" && player) {
        // Hold a firing distance and circle slightly.
        const standoff = 7;
        const ang = Math.atan2(ship.x - player.x, ship.z - player.z) + 0.5;
        this.steer(ship, player.x + Math.sin(ang) * standoff, player.z + Math.cos(ang) * standoff, maxSpeed, dt, 2);
        const fireDelay = ship.kind === "flagship" ? 1.4 : 1.9;
        if (ship.fireCooldown <= 0 && toPlayer < 13) {
          ship.fireCooldown = fireDelay;
          const dx = player.x - ship.x;
          const dz = player.z - ship.z;
          const len = Math.hypot(dx, dz) || 1;
          this.events.push({ type: "fire", shipId: ship.id, fromX: ship.x, fromZ: ship.z, dirX: dx / len, dirZ: dz / len });
        }
        continue;
      }

      if (!ship.targetId || this.owner[ship.targetId] !== "none") ship.targetId = this.pickTarget(ship);
      if (!ship.targetId) {
        // Nothing left to claim: loiter above the shipyard.
        const dock = this.dockPoint();
        this.steer(ship, dock.x, dock.z, maxSpeed * 0.6, dt, 3);
        continue;
      }

      const dest = DESTINATION_BY_ID[ship.targetId];
      // Park on the side of the world facing the ship.
      const away = Math.atan2(ship.x - dest.position.x, ship.z - dest.position.z);
      const ox = dest.position.x + Math.sin(away) * (dest.radius + 2.9);
      const oz = dest.position.z + Math.cos(away) * (dest.radius + 2.9);
      const dist = this.steer(ship, ox, oz, maxSpeed, dt, 5);
      if (dist < 1.4) {
        if (ship.state !== "claim") this.events.push({ type: "claim-started", world: ship.targetId, shipId: ship.id });
        ship.state = "claim";
        ship.thrust = 0.08;
        claiming.set(ship.targetId, (claiming.get(ship.targetId) ?? 0) + STRENGTH[ship.kind]);
      } else {
        ship.state = "travel";
      }
    }

    for (const dest of DESTINATIONS) {
      const id = dest.id;
      const playerNear = player ? Math.hypot(player.x - dest.position.x, player.z - dest.position.z) < dest.radius + TUNING.contestRange : false;
      const strength = claiming.get(id) ?? 0;

      if (this.owner[id] === "none") {
        if (strength > 0 && !playerNear) {
          this.claim[id] = Math.min(1, this.claim[id] + (strength * dt) / TUNING.claimSeconds);
          if (this.claim[id] >= 1) {
            this.owner[id] = "rival";
            this.claim[id] = 0;
            this.events.push({ type: "claimed", world: id });
            this.checkVictory();
          }
        } else if (strength > 0 && playerNear && this.contestedPing <= 0) {
          this.contestedPing = 6;
          this.events.push({ type: "contested", world: id });
        } else if (strength === 0) {
          this.claim[id] = Math.max(0, this.claim[id] - dt / (TUNING.claimSeconds * 2));
        }
      } else if (this.owner[id] === "rival" && id !== "kyros") {
        const rivalNear = this.ships.some((s) => Math.hypot(s.x - dest.position.x, s.z - dest.position.z) < dest.radius + TUNING.contestRange);
        if (playerNear && !rivalNear) {
          this.liberation[id] = Math.min(1, this.liberation[id] + dt / TUNING.liberateSeconds);
          if (this.liberation[id] >= 1) {
            this.owner[id] = "none";
            this.liberation[id] = 0;
            this.claim[id] = 0;
            this.events.push({ type: "liberated", world: id });
          }
        } else {
          this.liberation[id] = Math.max(0, this.liberation[id] - dt / 20);
        }
      }
    }
  }
}
