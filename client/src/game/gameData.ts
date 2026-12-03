import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";

export type DestinationId = "aurelia" | "ax44" | "tght5" | "thalassa" | "nereid" | "kyros" | "verdance" | "pelagia";
export type MissionKind = "salvage" | "braces" | "swarm" | "tribute" | "beacons" | "assault" | "survey" | "pearls";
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
  /** Native plants and animals live here. */
  life?: boolean;
};

export const DESTINATIONS: Destination[] = [
  {
    id: "aurelia", name: "Aurelia", type: "MOON", position: new Vector3(-31, 0, 12), radius: 2.6,
    color: Color3.FromHexString("#7b879a"), accent: Color3.FromHexString("#f4a44a"),
    note: "Airless moon, derelict wreckage", water: false, atmosphere: false, civilization: "none",
    mission: "salvage", missionTag: "CONQUEST · AURELIA", missionTitle: "SALVAGE AND CLAIM",
    missionBrief: "Recover three drive cells from the wreck, then raise the Open Skies standard.", rivalClaimable: true,
  },
  {
    id: "ax44", name: "55AX44-B", type: "PLANET", position: new Vector3(28, 0, -33), radius: 4.0,
    color: Color3.FromHexString("#21464a"), accent: Color3.FromHexString("#38d8d2"),
    note: "Glowing undercaves", water: false, atmosphere: true, civilization: "none",
    mission: "braces", missionTag: "CONQUEST · 55AX44-B", missionTitle: "BELOW THE STORM",
    missionBrief: "Deploy three undercave braces, then hold the shield against the swarm.", rivalClaimable: true,
  },
  {
    id: "tght5", name: "55TGHT5-B", type: "PLANET", position: new Vector3(52, 0, 24), radius: 4.4,
    color: Color3.FromHexString("#3a2f4d"), accent: Color3.FromHexString("#b58cff"),
    note: "Hostile swarm signature", water: false, atmosphere: true, civilization: "none",
    mission: "swarm", missionTag: "CONQUEST · 55TGHT5-B", missionTitle: "SILENCE THE SWARM",
    missionBrief: "Neutralize six hostile creatures to secure the basin.", rivalClaimable: true,
  },
  {
    id: "thalassa", name: "Thalassa", type: "PLANET", position: new Vector3(-18, 0, -62), radius: 5.2,
    color: Color3.FromHexString("#1d67ad"), accent: Color3.FromHexString("#9de5ff"),
    note: "Ocean world, Lumen civilization", water: true, atmosphere: true, civilization: "lumen", life: true,
    mission: "tribute", missionTag: "CONQUEST · THALASSA", missionTitle: "THE LUMEN ACCORD",
    missionBrief: "Recover three resonance cores for the Lumen Envoy to win their allegiance.", rivalClaimable: false,
  },
  {
    id: "nereid", name: "Nereid", type: "MOON", position: new Vector3(72, 0, -42), radius: 2.6,
    color: Color3.FromHexString("#8aa6c4"), accent: Color3.FromHexString("#c5e6ff"),
    note: "Ice moon with a frozen sea", water: true, atmosphere: true, civilization: "none",
    mission: "beacons", missionTag: "CONQUEST · NEREID", missionTitle: "FROZEN SEA RELAY",
    missionBrief: "Plant three relay beacons on the ice, then hold them against a Vorthak raiding party.", rivalClaimable: true,
  },
  {
    id: "kyros", name: "Kyros", type: "PLANET", position: new Vector3(-76, 0, -20), radius: 3.6,
    color: Color3.FromHexString("#8e4a34"), accent: Color3.FromHexString("#ff7a3a"),
    note: "Vorthak homeworld and shipyard", water: false, atmosphere: true, civilization: "vorthak",
    mission: "assault", missionTag: "CONQUEST · KYROS", missionTitle: "BREAK THE FORGE",
    missionBrief: "Destroy the three reactors that power the Vorthak shipyard.", rivalClaimable: false,
  },
  {
    id: "verdance", name: "Verdance", type: "PLANET", position: new Vector3(12, 0, 80), radius: 5.6,
    color: Color3.FromHexString("#2f6a3a"), accent: Color3.FromHexString("#8fe39a"),
    note: "Living world: forests, grasslands, herds and whales", water: true, atmosphere: true, civilization: "none", life: true,
    mission: "survey", missionTag: "CONQUEST · VERDANCE", missionTitle: "LIVING WORLD SURVEY",
    missionBrief: "Scan three native species: the tall browsers, the striped runners and the sky gliders.", rivalClaimable: true,
  },
  {
    id: "pelagia", name: "Pelagia", type: "PLANET", position: new Vector3(-66, 0, 56), radius: 4.8,
    color: Color3.FromHexString("#1a8aa6"), accent: Color3.FromHexString("#7ff0ff"),
    note: "Tropical ocean world, atolls, reefs and sea turtles", water: true, atmosphere: true, civilization: "none", life: true,
    mission: "pearls", missionTag: "CONQUEST · PELAGIA", missionTitle: "PEARLS OF THE ATOLL",
    missionBrief: "Recover three luminous pearls from the tide pools of the atoll.", rivalClaimable: true,
  },
];

export const DESTINATION_BY_ID = Object.fromEntries(DESTINATIONS.map((d) => [d.id, d])) as Record<DestinationId, Destination>;

/** Worlds a side must hold to win. */
export const WIN_WORLDS = 5;

export const FACTIONS = {
  player: { name: "OPEN SKIES", short: "YOU", color: "#35e7ef" },
  rival: { name: "VORTHAK", short: "VORTHAK", color: "#ff5a4a" },
  none: { name: "UNCLAIMED", short: "FREE", color: "#6f8d94" },
} as const;
