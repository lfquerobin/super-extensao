import { getCountryAndCoordinates } from "../getLocation";

export async function getUserContext(tier:number) {
  const source = await getCountryAndCoordinates();
  return { tier, country:source.country, location:source.coordinates };
}
