/* Super Extensão: implementation adapters; metadata and registration live in newtab/engine/catalog.ts. */
import { SolidFill, SolidPanel, BlendFill, BlendPanel, LocalPhoto, PhotoPanel } from "./local/backgrounds";
import { Clock, ClockPanel, ShiftProgress, ShiftPanel, Welcome, NamePanel } from "./local/clocks";
import { Caption, CaptionPanel, CustomStyle, StylePanel, Scratchpad } from "./local/text";
import { Activity, AccountPanel, Lookup, LookupPanel } from "./local/web";
import { BookTime, BookPanel, Quotation, QuotationPanel } from "./local/reading";
import { Config } from "./types";
import backgrounds_giphy_dashboardComponent from "./backgrounds/giphy/Giphy";
import backgrounds_giphy_settingsComponent from "./backgrounds/giphy/GiphySettings";
import backgrounds_unsplash_dashboardComponent from "./backgrounds/unsplash/Unsplash";
import backgrounds_unsplash_settingsComponent from "./backgrounds/unsplash/UnsplashSettings";
import BookmarkMap from "./widgets/bookmarkMap/BookmarkMap";
import widgets_ipInfo_dashboardComponent from "./widgets/ipInfo/IpInfo";
import widgets_ipInfo_settingsComponent from "./widgets/ipInfo/IpInfoSettings";
import widgets_links_dashboardComponent from "./widgets/links/Links";
import widgets_links_settingsComponent from "./widgets/links/LinksSettings";
import widgets_nba_dashboardComponent from "./widgets/nba/Nba";
import widgets_nba_settingsComponent from "./widgets/nba/NbaSettings";
import widgets_todo_dashboardComponent from "./widgets/todo/Todo";
import widgets_todo_settingsComponent from "./widgets/todo/TodoSettings";
import widgets_weather_dashboardComponent from "./widgets/weather/Weather";
import widgets_weather_settingsComponent from "./widgets/weather/WeatherSettings";
export const bindings = new Map<
  string,
  Pick<Config, "dashboardComponent" | "settingsComponent">
>([
  [
    "background/colour",
    {
      dashboardComponent: SolidFill,
      settingsComponent: SolidPanel,
    },
  ],
  [
    "background/giphy",
    {
      dashboardComponent: backgrounds_giphy_dashboardComponent,
      settingsComponent: backgrounds_giphy_settingsComponent,
    },
  ],
  [
    "background/gradient",
    {
      dashboardComponent: BlendFill,
      settingsComponent: BlendPanel,
    },
  ],
  [
    "background/image",
    {
      dashboardComponent: LocalPhoto,
      settingsComponent: PhotoPanel,
    },
  ],
  [
    "background/unsplash",
    {
      dashboardComponent: backgrounds_unsplash_dashboardComponent,
      settingsComponent: backgrounds_unsplash_settingsComponent,
    },
  ],
  [
    "widget/bookmark-map",
    { dashboardComponent: BookmarkMap },
  ],
  [
    "widget/css",
    {
      dashboardComponent: CustomStyle,
      settingsComponent: StylePanel,
    },
  ],
  [
    "widget/github",
    {
      dashboardComponent: Activity,
      settingsComponent: AccountPanel,
    },
  ],
  [
    "widget/greeting",
    {
      dashboardComponent: Welcome,
      settingsComponent: NamePanel,
    },
  ],
  [
    "widget/ipInfo",
    {
      dashboardComponent: widgets_ipInfo_dashboardComponent,
      settingsComponent: widgets_ipInfo_settingsComponent,
    },
  ],
  [
    "widget/links",
    {
      dashboardComponent: widgets_links_dashboardComponent,
      settingsComponent: widgets_links_settingsComponent,
    },
  ],
  [
    "widget/literature-clock",
    {
      dashboardComponent: BookTime,
      settingsComponent: BookPanel,
    },
  ],
  [
    "widget/message",
    {
      dashboardComponent: Caption,
      settingsComponent: CaptionPanel,
    },
  ],
  [
    "widget/nba",
    {
      dashboardComponent: widgets_nba_dashboardComponent,
      settingsComponent: widgets_nba_settingsComponent,
    },
  ],
  ["widget/notes", { dashboardComponent: Scratchpad }],
  [
    "widget/quote",
    {
      dashboardComponent: Quotation,
      settingsComponent: QuotationPanel,
    },
  ],
  [
    "widget/search",
    {
      dashboardComponent: Lookup,
      settingsComponent: LookupPanel,
    },
  ],
  [
    "widget/time",
    {
      dashboardComponent: Clock,
      settingsComponent: ClockPanel,
    },
  ],
  [
    "widget/todo",
    {
      dashboardComponent: widgets_todo_dashboardComponent,
      settingsComponent: widgets_todo_settingsComponent,
    },
  ],
  [
    "widget/weather",
    {
      dashboardComponent: widgets_weather_dashboardComponent,
      settingsComponent: widgets_weather_settingsComponent,
    },
  ],
  [
    "widget/workHours",
    {
      dashboardComponent: ShiftProgress,
      settingsComponent: ShiftPanel,
    },
  ],
]);
