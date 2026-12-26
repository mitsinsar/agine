import list from "../web/demos/list.json" with { type: "json" };

export type Level = { level: number; triangles: number };
const { roles: _, ...kinds } = list;
/** The ready-made demo figures of the app, from few to many triangles. */
export const counts = (kind: string): Level[] => (kinds as Record<string, Level[]>)[kind] ?? kinds.humanoid;
export const readable = (n: number) => n.toLocaleString("en-US");
