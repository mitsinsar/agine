import { tones } from "../web/rooms.ts";

/** Gives the room of a stage another color. The walls and the floor change one after the other. */
export function paintRoom(el: HTMLElement, hex: string) { tones(hex).forEach((c, i) => el.style.setProperty(`--${"abcd"[i]}`, c)); }
