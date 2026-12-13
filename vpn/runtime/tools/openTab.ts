import { getTabs } from "./getTabs";

const opening = new Set<string>();
export async function openTab(url: string, id = url) {
  if (opening.has(id)) throw new Error("Fork in progress");
  opening.add(id);
  try {
    return await getTabs().create({url});
  } finally {
    setTimeout(() => opening.delete(id), 800);
  }
}
