import type { Game } from "./types";
import { t } from "../../../locales/ui";
export function periodText({ period, clock, startTimeUTC, isGameActivated }: Game, zone?: string | null) {
  if (!isGameActivated && !period.current) {
    const date = new Date(startTimeUTC);
    if (!Number.isFinite(date.getTime())) return "–";
    const options: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hour12: true };
    try {
      return date.toLocaleTimeString("en-US", { ...options, timeZone: zone || undefined });
    } catch {
      return date.toLocaleTimeString("en-US", options);
    }
  }
  if (period.isHalftime) return t("Halftime");
  if (period.current >= period.maxRegular && !clock) return t("Final");
  const label = period.current > 4 ? t("OT") : period.current + t("Q");
  return period.isEndOfPeriod ? t("End of") + " " + label : label + " " + (clock || "");
}
export function gameDay(now: Date) {
  const eastern = new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "America/New_York",
  });
  const [month, day, year] = eastern.format(now).split("/");
  return year + month + day;
}
export function valid(game: Game) {
  return (
    !!game?.period &&
    typeof game.hTeam?.triCode === "string" &&
    typeof game.vTeam?.triCode === "string" &&
    (game.hTeam.logo == null || typeof game.hTeam.logo === "string") &&
    (game.vTeam.logo == null || typeof game.vTeam.logo === "string") &&
    Number.isFinite(game.period.current)
  );
}
export async function schedule(signal?: AbortSignal) {
  const date = gameDay(new Date());
  const team = "{triCode fullName logo score}";
  const query =
    'query { schedule(date:"' +
    date +
    '") { gameId startTimeUTC isGameActivated clock period {current maxRegular isEndOfPeriod isHalftime} hTeam ' +
    team +
    " vTeam " +
    team +
    " } }";
  const response = await fetch("https://nba.rickyg.io/v1/graphql", {
    signal,
    method: "POST",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  if (!response.ok) throw Error("ScheduleUnavailable");
  const result = await response.json();
  const games: Game[] = result.data?.schedule;
  if (result.errors?.length || !Array.isArray(games) || !games.every(valid)) throw Error("InvalidSchedule");
  return { games, timestamp: Date.now() };
}
