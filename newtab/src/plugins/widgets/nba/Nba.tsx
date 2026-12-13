import React from "react";
import { useValue } from "../../../lib/db/react";
import { db } from "../../../db/state";
import { t } from "../../../locales/ui";
import { useRemoteCache } from "../useRemoteCache";
import { periodText, schedule, valid } from "./api";
import { Props } from "./types";
import "./Nba.sass";

export default function Nba({ data, cache, setCache, loader }: Props) {
  const zone = useValue(db, "timeZone");
  const games = Array.isArray(cache?.games) ? cache!.games.filter(valid) : [];
  const failed = useRemoteCache("nba", cache?.timestamp ?? 0, 60000, loader, schedule, setCache);
  return (
    <div className="nba-container">
      {!games.length
        ? t(failed ? "Data unavailable" : cache ? "No NBA games scheduled today" : "Loading...")
        : games.map((game) => (
            <section className="nba-game" key={game.gameId}>
              <div className="period">{periodText(game, zone)}</div>
              {[game.hTeam, game.vTeam].map((team) => (
                <div className="teams" key={team.triCode} title={team.fullName}>
                  {data?.displayLogo && team.logo?.startsWith("https://") && (
                    <img referrerPolicy="no-referrer" alt="" className="icon" src={team.logo} />
                  )}
                  <span>{team.triCode}</span>
                  {!!game.period.current && <strong className="score">{String(team.score)}</strong>}
                </div>
              ))}
            </section>
          ))}
    </div>
  );
}
