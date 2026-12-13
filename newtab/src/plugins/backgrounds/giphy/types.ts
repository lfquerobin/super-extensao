import type { API } from "../../types";

export interface Gif { link: string; data: Blob }
export interface Data { tag: string; expand: boolean; nsfw: boolean }
export const defaultData: Data = { tag: "pattern", expand: false, nsfw: false };
export type Props = API<Data, Gif>;
