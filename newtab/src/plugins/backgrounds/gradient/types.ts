export interface Data {
  type: "linear-gradient" | "radial-gradient";
  from: string;
  to: string;
  angle: number;
}
const surface = "#121015";
export const defaultData: Data = { type: "linear-gradient", from: surface, to: surface, angle: 0 };
