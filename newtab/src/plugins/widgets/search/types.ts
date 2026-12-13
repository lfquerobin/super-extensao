import type { API } from "../../types";
interface SearchPreferences {
  searchEngine: string;
  suggestionsQuantity: number;
  suggestionsEngine?: string;
}
export const defaultData: SearchPreferences = { suggestionsQuantity: 4, searchEngine: "google" };
export type Props = API<SearchPreferences>;
