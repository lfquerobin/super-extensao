import type { Data, Reading, Coordinates, Cache } from "./types";
export function placeKey({ latitude, longitude, units }: Data) {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude!) > 90 ||
    Math.abs(longitude!) > 180
  )
    return null;
  return [latitude, longitude, units === "us" ? "us" : "si"].join("/");
}
export function current(values: Reading[], now: number) {
  let result: Reading | undefined;
  for (const reading of values) {
    if (reading.timestamp <= now && (!result || result.timestamp < reading.timestamp)) result = reading;
  }
  return result;
}
export function symbol(code: number) {
  if (code < 2) return "sun";
  if (code < 45) return "cloud";
  if (code >= 95) return "cloud-lightning";
  if ((code >= 71 && code <= 77) || [85, 86].includes(code)) return "cloud-snow";
  return "cloud-rain";
}
async function lookup(endpoint: string, params: Record<string, string>, signal?: AbortSignal) {
  const response = await fetch(endpoint + "?" + new URLSearchParams(params), { signal, credentials: "omit" });
  if (!response.ok) throw Error("WeatherUnavailable");
  return response.json();
}
export async function forecast(data: Data, signal?: AbortSignal): Promise<Cache> {
  const place = placeKey(data);
  if (!place) throw Error("MissingLocation");
  const { hourly } = await lookup(
    "https://api.open-meteo.com/v1/forecast",
    {
      latitude: String(data.latitude),
      longitude: String(data.longitude),
      timeformat: "unixtime",
      hourly: "temperature_2m,apparent_temperature,relativehumidity_2m,weathercode",
      temperature_unit: data.units === "us" ? "fahrenheit" : "celsius",
    },
    signal
  );
  if (!Array.isArray(hourly?.time) || !hourly.time.length) throw Error("MissingForecast");
  const conditions = hourly.time.map((seconds: number, i: number) => {
    const row = {
      timestamp: seconds * 1000,
      humidity: hourly.relativehumidity_2m[i],
      weatherCode: hourly.weathercode[i],
      temperature: hourly.temperature_2m[i],
      apparentTemperature: hourly.apparent_temperature[i],
    };
    if (!Number.isFinite(seconds) || !Object.values(row).every(Number.isFinite)
      || row.humidity < 0 || row.humidity > 100)
      throw Error("InvalidForecast");
    return row;
  });
  return { place, conditions, timestamp: Date.now() };
}
function coordinates(value: Coordinates) {
  if (!value || !placeKey({ ...value, showDetails: false, units: "si" })) throw Error("InvalidPlace");
  return { latitude: Number(value.latitude!.toFixed(4)), longitude: Number(value.longitude!.toFixed(4)) };
}
export async function findPlace(name: string, signal: AbortSignal) {
  if (name) {
    const body = await lookup("https://geocoding-api.open-meteo.com/v1/search", { name, count: "1" }, signal);
    return coordinates(body.results?.[0]);
  }
  const position = await new Promise<GeolocationPosition>((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 15000 })
  );
  return coordinates({ latitude: position.coords.latitude, longitude: position.coords.longitude });
}
