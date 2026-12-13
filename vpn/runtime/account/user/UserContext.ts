import type { Coordinates } from "../../tools/Coordinates";

export type UserContext = {tier:number; country:string; location?:Partial<Coordinates>};
