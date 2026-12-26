import { matchColors } from "../../src/demos.ts";
import { makeRenderer, wipe } from "../../web/viewer.ts";
import { Actor } from "../actor.ts";

const W = 720, H = 800;
let renderer: ReturnType<typeof makeRenderer> | undefined;
/** One figure as it stands on the page, with nothing behind it. */
async function picture(url: string, edges: boolean) {
  renderer ??= makeRenderer();
  renderer.setPixelRatio(2); renderer.setSize(W, H, false);
  const a = await new Actor().load(url);
  if (edges) { const { palette } = await (await fetch("colors.json")).json() as { palette: Record<string, string> }; a.figure.recolor(matchColors(palette)); a.edges(true); } else a.pose("idle");
  const f = a.aim({ x: 0, y: 0, w: W, h: H - 44 }, { w: W, h: H }, { turn: edges ? a.figure.turn : .42 });
  wipe(renderer); renderer.render(f.scene, f.camera);
  const small = document.createElement("canvas"); small.width = W; small.height = H;
  small.getContext("2d")!.drawImage(renderer.domElement, 0, 0, W, H);
  a.close();
  return small.toDataURL("image/webp", .86);
}
Object.assign(window, { picture });
