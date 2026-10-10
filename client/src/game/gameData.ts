import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";

export type DestinationId = "aurelia" | "ax44" | "tght5" | "thalassa" | "nereid" | "kyros";
export type MissionKind = "salvage" | "braces" | "swarm" | "tribute" | "beacons" | "assault";
export type Civilization = "none" | "lumen" | "vorthak";

export type Destination = {
  id: DestinationId;
  name: string;
  type: "PLANET" | "MOON";
  position: Vector3;
  radius: number;
  color: Color3;
  accent: Color3;
  note: string;
  /** Liquid water on the surface. */
  water: boolean;
  /** Thick enough air for fiery re-entry, clouds and a coloured sky. */
  atmosphere: boolean;
  civilization: Civilization;
  mission: MissionKind;
  missionTag: string;
  missionTitle: string;
  missionBrief: string;
  /** The Vorthak fleet can claim this world from orbit while nobody holds it. */
  rivalClaimable: boolean;
};

export const DESTINATIONS: Destination[] = [
  {
    id: "aurelia", name: "Aurelia", type: "MOON", position: new Vector3(-18, 0, 7), radius: 2.3,
    color: Color3.FromHexString("#7b879a"), accent: Color3.FromHexString("#f4a44a"),
    note: "Airless moon, derelict wreckage", water: false, atmosphere: false, civilization: "none",
    mission: "salvage", missionTag: "CONQUEST · AURELIA", missionTitle: "SALVAGE AND CLAIM",
    missionBrief: "Recover three drive cells from the wreck, then raise the Open Skies standard.", rivalClaimable: true,
  },
  {
    id: "ax44", name: "55AX44-B", type: "PLANET", position: new Vector3(13, 0, -17), radius: 3.8,
    color: Color3.FromHexString("#21464a"), accent: Color3.FromHexString("#38d8d2"),
    note: "Glowing undercaves", water: false, atmosphere: true, civilization: "none",
    mission: "braces", missionTag: "CONQUEST · 55AX44-B", missionTitle: "BELOW THE STORM",
    missionBrief: "Deploy three undercave braces, then hold the shield against the swarm.", rivalClaimable: true,
  },
  {
    id: "tght5", name: "55TGHT5-B", type: "PLANET", position: new Vector3(23, 0, 12), radius: 4.2,
    color: Color3.FromHexString("#3a2f4d"), accent: Color3.FromHexString("#b58cff"),
    note: "Hostile swarm signature", water: false, atmosphere: true, civilization: "none",
    mission: "swarm", missionTag: "CONQUEST · 55TGHT5-B", missionTitle: "SILENCE THE SWARM",
    missionBrief: "Neutralize six hostile creatures to secure the basin.", rivalClaimable: true,
  },
  {
    id: "thalassa", name: "Thalassa", type: "PLANET", position: new Vector3(-7, 0, -25), radius: 4.8,
    color: Color3.FromHexString("#1d67ad"), accent: Color3.FromHexString("#9de5ff"),
    note: "Ocean world, Lumen civilization", water: true, atmosphere: true, civilization: "lumen",
    mission: "tribute", missionTag: "CONQUEST · THALASSA", missionTitle: "THE LUMEN ACCORD",
    missionBrief: "Recover three resonance cores for the Lumen Envoy to win their allegiance.", rivalClaimable: false,
  },
  {
    id: "nereid", name: "Nereid", type: "MOON", position: new Vector3(27, 0, -15), radius: 2.0,
    color: Color3.FromHexString("#8aa6c4"), accent: Color3.FromHexString("#c5e6ff"),
    note: "Ice moon with a frozen sea", water: true, atmosphere: true, civilization: "none",
    mission: "beacons", missionTag: "CONQUEST · NEREID", missionTitle: "FROZEN SEA RELAY",
    missionBrief: "Plant three relay beacons on the ice, then hold them against a Vorthak raiding party.", rivalClaimable: true,
  },
  {
    id: "kyros", name: "Kyros", type: "PLANET", position: new Vector3(-27, 0, -12), radius: 3.2,
    color: Color3.FromHexString("#8e4a34"), accent: Color3.FromHexString("#ff7a3a"),
    note: "Vorthak homeworld and shipyard", water: false, atmosphere: true, civilization: "vorthak",
    mission: "assault", missionTag: "CONQUEST · KYROS", missionTitle: "BREAK THE FORGE",
    missionBrief: "Destroy the three reactors that power the Vorthak shipyard.", rivalClaimable: false,
  },
];

export const DESTINATION_BY_ID = Object.fromEntries(DESTINATIONS.map((d) => [d.id, d])) as Record<DestinationId, Destination>;

/** Worlds a side must hold to win. */
export const WIN_WORLDS = 4;

export const FACTIONS = {
  player: { name: "OPEN SKIES", short: "YOU", color: "#35e7ef" },
  rival: { name: "VORTHAK", short: "VORTHAK", color: "#ff5a4a" },
  none: { name: "UNCLAIMED", short: "FREE", color: "#6f8d94" },
} as const;
