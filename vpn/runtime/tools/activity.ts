import { Storage, storage } from "./storage";

const activity = storage.item<{time:number}>("last-activity", Storage.SESSION);

export async function getElapsedMillisecondsSinceLastActivity() {
  const saved = await activity.get();
  if (saved?.time) return Math.max(0,Date.now() - saved.time);
  await updateLastActivityTime();
  return 0;
}

export function updateLastActivityTime() {
  return activity.set({time:Date.now()});
}
