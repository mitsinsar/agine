import { counts, readable } from "./counts.ts";
import { MODELS } from "./models.ts";
import { paintRoom } from "./room.ts";

/** What works on every browser. The 3D is loaded after this, once the first words are on the screen. */
const $ = <T extends Element>(css: string, of: ParentNode = document) => of.querySelector<T>(css)!, all = <T extends Element>(css: string, of: ParentNode = document) => [...of.querySelectorAll<T>(css)];
const root = document.documentElement;

const copy = $<HTMLButtonElement>(".copy");
if (navigator.clipboard) {
  copy.hidden = false;
  copy.addEventListener("click", () => { void navigator.clipboard.writeText($(".commands code").textContent!).then(() => { copy.textContent = "Copied"; setTimeout(() => { copy.textContent = "Copy"; }, 1600); }); });
}

/** Pictures instead of 3D. */
function flat() {
  root.classList.add("flat");
  const demo = $(".demo"), stage = $<HTMLElement>(".stage", demo), buttons = all<HTMLButtonElement>("[data-model]", demo);
  for (const b of buttons) b.addEventListener("click", () => {
    const m = MODELS.find((x) => x.id === b.dataset.model)!;
    for (const o of buttons) o.setAttribute("aria-pressed", String(o === b));
    paintRoom(stage, m.room);
    $(".name", stage).textContent = m.name; $(".made", stage).textContent = m.sentence; $(".count span", stage).textContent = readable(m.triangles);
    Object.assign($<HTMLImageElement>(".spot img", stage), { src: `pictures/${m.id}.webp`, alt: `${m.name}, a low-poly figure` });
  });
  // nothing takes turns here, so every step is open
  for (const li of all<HTMLElement>(".steps li")) { li.classList.add("on"); $<HTMLButtonElement>("button", li).disabled = true; }
  const amount = $<HTMLInputElement>("#amount"), levels = counts("humanoid");
  const set = () => { const l = levels[Number(amount.value)]!; $(".number span").textContent = readable(l.triangles); amount.setAttribute("aria-valuetext", `${readable(l.triangles)} triangles`); amount.parentElement!.style.setProperty("--at", String(Number(amount.value) / 7)); $<HTMLImageElement>(".counter .spot img").src = `pictures/count-${l.level}.webp`; };
  amount.addEventListener("input", set);
}

function can3d() {
  if (new URLSearchParams(location.search).has("flat")) return false;
  try { const gl = document.createElement("canvas").getContext("webgl2"); gl?.getExtension("WEBGL_lose_context")?.loseContext(); return !!gl; } catch { return false; }
}

if (can3d()) {
  // a slow connection shows the picture until the figure is there
  const late = setTimeout(() => root.classList.add("late"), 1500);
  import("./show.ts").then((s) => s.show()).catch(() => { root.classList.add("late"); flat(); }).finally(() => clearTimeout(late));
} else flat();
