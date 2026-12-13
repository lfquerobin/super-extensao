import type { RotatingCache } from "../../../hooks/useCache";
import type { API } from "../../types";

export interface Data {
  by: "topics" | "search" | "collections" | "official";
  timeout: number;
  paused?: boolean;
  featured: boolean;
  topics: string;
  collections: string;
  search: string;
}
export const defaultData: Data = {
  by: "official", topics: "bo8jQKTaE0Y", search: "", collections: "",
  timeout: 15 * 60, paused: false, featured: false,
};
export interface Image {
  src: string;
  credit: { userName: string; userLink: string; imageLink: string; location?: string };
}
export type Props = API<Data, RotatingCache<Image>>;
