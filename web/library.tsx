import { useMemo, useState } from "react";
import type { Model } from "../src/library.ts";
import { isItemKind, kindOf } from "../src/options.ts";
import type { State } from "./api.ts";
import { Cutout } from "./cutout.tsx";
import { count, Facet, Icon, jobLive, jobModel, JobStatus, jobPicture, Room, Select } from "./parts.tsx";
import { MAKING, roomColors } from "./rooms.ts";
import { Loose } from "./stage.tsx";
import { GROUPS, KIND_NAMES, KINDS, say, WEAPONS } from "./words.ts";

const PLURAL: Record<string, string> = { humanoid: "Characters", quadruped: "Animals", weapon: "Weapons", shield: "Shields", item: "Items", building: "Buildings", nature: "Nature", vehicle: "Vehicles", prop: "Props" };
const groupOf = (kind?: string) => KINDS.find((k) => (k.body ?? "humanoid") === (kind ?? "humanoid"))?.group ?? "gear";
/** What a model is listed as. */
const kind = (m: Model) => kindOf(m.body, m.versions.find((v) => v.n === m.current)?.held);
const plain = (s: string) => s.replaceAll("ı", "i").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
export function matches(m: Pick<Model, "name" | "description" | "tags">, search: string) {
  const text = plain([m.name, m.description, ...m.tags].join(" "));
  return plain(search).split(/\s+/).every((word) => text.includes(word));
}

// kept while the app is open, so coming back from a model shows the same list
// kind is a group of kinds, or one of them
const remembered = { search: "", preset: "", kind: "", weapon: "" };
const fits = (chosen: string, k?: string) => !chosen || k === chosen || groupOf(k) === chosen;

export function LibraryPage({ state }: { state: State }) {
  const [filter, setFilter] = useState(remembered);
  const set = (to: Partial<typeof remembered>) => setFilter(Object.assign(remembered, { ...filter, ...to }) && { ...remembered });
  const { models, jobs, presets } = state;
  const shown = useMemo(() => models.filter((m) => matches(m, filter.search) && (!filter.preset || m.preset === filter.preset) && fits(filter.kind, kind(m)) && (!filter.weapon || m.weapon === filter.weapon)), [models, filter]);
  const active = Object.values(filter).some(Boolean), all = jobs.filter((j) => j.kind === "create").reverse(), changing = new Map(jobs.map((j) => [j.modelId, j.status]));
  // a job has no name, tags or weapon yet, so only the search, the preset and a chosen body can match it
  const making = all.filter((j) => matches({ name: "", description: j.description, tags: [] }, filter.search) && (!filter.preset || j.preset === filter.preset) && fits(filter.kind, j.body) && !filter.weapon);
  const pick = (name: "preset" | "weapon", label: string, options: [string, string][]) => (
    <Select label={label} value={filter[name]} onChange={(v) => set({ [name]: v })}><option value="">All</option>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
  );
  const attacks = [...new Set(models.map((m) => m.weapon))].filter(Boolean).map((v): [string, string] => [v, say(WEAPONS, v)]);
  const open = !filter.kind || GROUPS.some((g) => g.id === filter.kind) ? filter.kind : groupOf(filter.kind), many = (k: string) => models.filter((m) => fits(k, kind(m))).length;
  // one group needs no choice of groups; its kinds are enough
  const groups = GROUPS.filter((g) => many(g.id) || g.id === open), alone = groups.length < 2, kinds = Object.keys(KIND_NAMES).filter((k) => (alone || groupOf(k) === open) && (many(k) || k === filter.kind));
  const colors = useMemo(() => roomColors(models), [models]), tile = (m: Model) => <Tile key={m.id} state={state} model={m} color={colors.get(m.id)!} job={changing.get(m.id)} />;
  // things need less height, so they stand in rows of their own
  const gear = shown.filter((m) => isItemKind(m.body)), living = shown.filter((m) => !isItemKind(m.body));

  return (
    <div className="page">
      <form role="search" onSubmit={(e) => e.preventDefault()}>
        <div className="top"><h1>Library</h1>
          <label className="search"><Icon name="search" /><input type="search" aria-label="Search by name, description or tag" placeholder="Search by name, description or tag" value={filter.search} onChange={(e) => set({ search: e.target.value })} /></label></div>
        <div className="filters">
          <div className="sorts">
            {!alone && <fieldset className="chips"><legend className="hidden">Group</legend>
              {[{ id: "", name: "All" }, ...groups].map((g) => <label key={g.id}><input type="radio" name="group" checked={open === g.id} onChange={() => set({ kind: g.id })} /><span>{g.name} <small>{many(g.id)}</small></span></label>)}
            </fieldset>}
            {kinds.length > 1 && <fieldset className={alone ? "chips" : "chips small"}><legend className="hidden">Kind</legend>
              {[alone ? "" : open, ...kinds].map((k) => <label key={k}><input type="radio" name="kind" checked={filter.kind === k} onChange={() => set({ kind: k })} /><span>{PLURAL[k] ?? "All"} <small>{many(k)}</small></span></label>)}
            </fieldset>}
          </div>
          <div className="picks">{presets.length > 1 && pick("preset", "Preset", presets.map((p) => [p.slug, p.name]))}{attacks.length > 1 && pick("weapon", "Attack", attacks)}</div>
        </div>
      </form>
      {(making.length > 0 || living.length > 0) && <ul className="grid">
        {making.map((j) => (
          <li className="tile making" key={j.id}>
            <a href={`#/model/${j.id}`}><span className="picture"><Room color={MAKING} />{jobModel(j) ?? jobLive(j) ? <Cutout src={(jobModel(j) ?? jobLive(j))!} edges w={328} h={380} instead={jobPicture(j)} /> : jobPicture(j) ? <img className="plain" src={jobPicture(j)} alt="" /> : j.status === "running" && <Loose kind={j.body} phase={j.step} running />}</span>
              <strong>{j.description || "From images"}</strong></a>
            <JobStatus job={j} held={state.held} />
          </li>
        ))}
        {living.map(tile)}
      </ul>}
      {gear.length > 0 && <ul className="grid gear">{gear.map(tile)}</ul>}
      {!shown.length && !making.length && active && <section className="empty"><p>Nothing matches.</p><button onClick={() => set({ search: "", preset: "", kind: "", weapon: "" })}>Show everything</button></section>}
    </div>
  );
}

function Tile({ state, model: m, color, job }: { state: State; model: Model; color: string; job?: string }) {
  const v = m.versions.find((v) => v.n === m.current)!, newer = m.versions.some((x) => x.status === "draft" && x.n > m.current), files = `/files/models/${m.id}/${m.current}`;
  const news = [job && (job === "running" ? "Changing" : job === "queued" ? "Change waiting" : "Change stopped"), v.status === "draft" && "Draft", newer && "New version to review"].filter(Boolean);
  const preset = state.presets.length > 1 && (state.presets.find((p) => p.slug === m.preset)?.name ?? m.preset);
  const about = [say(KIND_NAMES, kind(m)), v.weapon && say(WEAPONS, v.weapon).toLowerCase(), m.body === "item" && v.held && "held in the hand", !!v.moving?.length && "moves", preset].filter(Boolean).join(", ");
  return (
    <li className="tile">
      <a href={`#/model/${m.id}`}>
        <span className="picture"><Room color={color} /><Cutout src={`${files}/character.glb`} w={328} h={isItemKind(m.body) ? 260 : 380} instead={`${files}/thumb.png`} /></span>
        <span className="line"><strong>{m.name}</strong><span className="count-line"><Facet />{count(v.triangles)}</span></span>
        <span className="line"><span className={news.length ? "news" : "hint"}>{news.join(", ") || about}</span>{v.problems.length > 0 && <span className="problem">{v.problems.length} {v.problems.length === 1 ? "problem" : "problems"}</span>}</span>
      </a>
    </li>
  );
}
