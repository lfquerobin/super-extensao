import type { API } from "../../types";
interface Club {
  score: number | string;
  logo?: string;
  triCode: string;
  fullName?: string;
}
export interface Game {
  gameId: string;
  startTimeUTC: string;
  isGameActivated: boolean;
  clock: string;
  period: { current: number; maxRegular: number; isEndOfPeriod: boolean; isHalftime: boolean };
  vTeam: Club;
  hTeam: Club;
}
export type Props = API<{ teams: string[]; displayLogo: boolean }, { games: Game[]; timestamp: number }>;
