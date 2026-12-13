/* SPDX-License-Identifier: GPL-3.0-only
 * Compatible with layouts from Tabliss 2.6.0, Joël Shepherd and contributors.
 * Super Extensão owns dashboard composition and provider instance lifetimes. */
import React from "react";
import { ErrorBoundary, FallbackProps } from "react-error-boundary";
import * as DB from "../engine/database";
import { State, BackgroundState, WidgetState } from "../engine/model";
import { dashboardStore } from "../engine/dashboard";
import { pluginSession } from "../engine/plugin-session";
import "./Dashboard.sass";
import "./Widgets.sass";
import "./Slot.sass";

export interface PluginApi {
  data?: any;
  cache?: any;
  setData(value: any): void;
  setCache(value: any): void;
  loader: { push(): void; pop(): void };
}
export interface PluginPorts {
  db: DB.Database<State>;
  cache: DB.Database<Record<string, unknown>>;
  resolve(key: string): React.ComponentType<PluginApi> | undefined;
  pushLoader(): void;
  popLoader(): void;
  Failure: React.ComponentType<FallbackProps>;
}
export interface DashboardPorts extends PluginPorts {
  Overlay: React.ComponentType;
}
export function useValue<T, K extends DB.Key<T>>(
  db: DB.Database<T>,
  key: K
): T[K] {
  const subscribe = React.useCallback(
    (notify: () => void) =>
      DB.listen(db, ([changed]) => {
        if (changed === key) notify();
      }),
    [db, key]
  );
  return React.useSyncExternalStore(subscribe, () => DB.get(db, key));
}
function Instance({
  item,
  background,
  ports,
}: {
  item: BackgroundState | WidgetState;
  background: boolean;
  ports: PluginPorts;
}) {
  const { db, cache, pushLoader, popLoader } = ports;
  const { id, key } = item;
  const data = useValue(db, `data/${id}`);
  const cached = useValue(cache, id);
  const [session, setSession] =
    React.useState<ReturnType<typeof pluginSession>>();
  React.useLayoutEffect(() => {
    const instance = pluginSession({
      current: () => {
        const current = background
          ? DB.get(db, "background")
          : DB.get(db, `widget/${id}`);
        return current?.id === id && current.key === key;
      },
      setData: (value) => DB.put(db, `data/${id}`, value),
      setCache: (value) => DB.put(cache, id, value),
      pushLoader,
      popLoader,
    });
    setSession(instance);
    return () => instance.dispose();
  }, [db, cache, id, key, background, pushLoader, popLoader]);
  if (!session) return null;
  const Component = ports.resolve(key);
  if (!Component) return null;
  return (
    <Component
      data={data}
      cache={cached}
      setData={session.setData}
      setCache={session.setCache}
      loader={session.loader}
    />
  );
}
export function PluginProvider({
  item,
  background = false,
  ports,
}: {
  item: BackgroundState | WidgetState;
  background?: boolean;
  ports: PluginPorts;
}) {
  return (
    <ErrorBoundary
      key={`${item.id}:${item.key}`}
      FallbackComponent={ports.Failure}
    >
      <Instance item={item} background={background} ports={ports} />
    </ErrorBoundary>
  );
}
function Tile({ item, ports }: { item: WidgetState; ports: DashboardPorts }) {
  const { colour, fontFamily, fontWeight, fontSize } = item.display;
  const style: React.CSSProperties = { fontFamily, fontWeight, fontSize: fontSize ?? 24, color: colour };
  return <div className={fontWeight ? "Widget weight-override" : "Widget"} style={style}>
    <PluginProvider ports={ports} item={item} />
  </div>;
}

export default function Dashboard(ports: DashboardPorts) {
  const source = React.useMemo(() => dashboardStore(ports.db), [ports.db]);
  const snapshot = React.useSyncExternalStore(source.subscribe, source.read);
  React.useEffect(() => {
    try { localStorage.setItem("theme", snapshot.theme); }
    catch { /* Optional hint for first paint. */ }
  }, [snapshot.theme]);
  const groups = snapshot.focus ? null : Array.from(snapshot.slots, ([position, items]) =>
    <div className={"Slot " + position} key={position}>
      {items.map(item => <Tile key={item.id} ports={ports} item={item} />)}
    </div>);
  return <div className={"Dashboard fullscreen " + snapshot.theme}>
    <div className="Background fullscreen">
      <PluginProvider ports={ports} background item={snapshot.background} />
    </div>
    <div className="Widgets fullscreen"><div className="container">{groups}</div></div>
    <ports.Overlay />
  </div>;
}
