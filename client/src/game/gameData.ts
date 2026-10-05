import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";

export type DestinationId = "aurelia" | "ax44" | "tght5" | "earth" | "nereid" | "kyros";

export type Destination = {
  id: DestinationId;
  name: string;
  type: "PLANET" | "MOON";
  position: Vector3;
  radius: number;
  color: Color3;
  accent: Color3;
  note: string;
};

export const DESTINATIONS: Destination[] = [
  { id: "aurelia", name: "Aurelia", type: "MOON", position: new Vector3(-18, 0, 7), radius: 2.3, color: Color3.FromHexString("#7b879a"), accent: Color3.FromHexString("#f4a44a"), note: "Distress debris detected" },
  { id: "ax44", name: "55AX44-B", type: "PLANET", position: new Vector3(13, 0, -17), radius: 3.8, color: Color3.FromHexString("#21464a"), accent: Color3.FromHexString("#38d8d2"), note: "Subsurface refuge viable" },
  { id: "tght5", name: "55TGHT5-B", type: "PLANET", position: new Vector3(23, 0, 12), radius: 4.2, color: Color3.FromHexString("#2a313f"), accent: Color3.FromHexString("#16d9df"), note: "Hostile swarm signature" },
  { id: "earth", name: "Earth", type: "PLANET", position: new Vector3(-7, 0, -25), radius: 4.8, color: Color3.FromHexString("#1d67ad"), accent: Color3.FromHexString("#9de5ff"), note: "Fresno Spaceport beacon" },
  { id: "nereid", name: "Nereid", type: "MOON", position: new Vector3(27, 0, -15), radius: 2.0, color: Color3.FromHexString("#6b578a"), accent: Color3.FromHexString("#c5a4ff"), note: "Uncharted ice canyons" },
  { id: "kyros", name: "Kyros", type: "PLANET", position: new Vector3(-27, 0, -15), radius: 3.2, color: Color3.FromHexString("#8e4a34"), accent: Color3.FromHexString("#ffae68"), note: "Volcanic survey world" },
];

export const MISSION_TARGETS: DestinationId[] = ["aurelia", "ax44", "tght5", "earth"];

export const MISSION_COPY = [
  { tag: "MISSION 01", title: "FALLEN ORBIT", objective: "Reach Aurelia and salvage three drive cells after the forced landing." },
  { tag: "MISSION 02", title: "BELOW THE STORM", objective: "Land on 55AX44-B and build three undercave shield braces." },
  { tag: "MISSION 03", title: "SILENCE THE SWARM", objective: "Defend the colony route by neutralizing six hostile creatures on 55TGHT5-B." },
  { tag: "FINAL MISSION", title: "HOME VECTOR", objective: "Return to Earth and land at Fresno Spaceport, California." },
] as const;
