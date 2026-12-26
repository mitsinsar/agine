import { useMemo, useState } from "react";
import type { Model } from "../src/library.ts";
import type { State } from "./api.ts";
import { JobStatus, jobPicture } from "./parts.tsx";
import { BODIES, say, WEAPONS } from "./words.ts";

const plain = (s: string) => s.replaceAll("ı", "i").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
export function matches(m: Pick<Model, "name" | "description" | "tags">, search: string) {
  const text = plain([m.name, m.description, ...m.tags].join(" "));
  return plain(search).split(/\s+/).every((word) => text.includes(word));
}

// kept while the app is open, so coming back from a model shows the same list
const remembered = { search: "", preset: "", body: "", weapon: "" };

export function LibraryPage({ state }: { state: State }) {
  const [filter, setFilter] = useState(remembered);
  const set = (to: Partial<typeof remembered>) => setFilter(Object.assign(remembered, { ...filter, ...to }) && { ...remembered });
  const { models, jobs, presets } = state;
  const shown = useMemo(() => models.filter((m) => matches(m, filter.search) && (!filter.preset || m.preset === filter.preset) && (!filter.body || m.body === filter.body) && (!filter.weapon || m.weapon === filter.weapon)), [models, filter]);
  const active = Object.values(filter).some(Boolean), all = jobs.filter((j) => j.kind === "create").reverse(), changing = new Map(jobs.map((j) => [j.modelId, j.status]));
  // a job has no name, tags or weapon yet, so only the search, the preset and a chosen body can match it
  const making = all.filter((j) => matches({ name: "", description: j.description, tags: [] }, filter.search) && (!filter.preset || j.preset === filter.preset) && (!filter.body || j.body === filter.body) && !filter.weapon);
  const pick = (name: "preset" | "body" | "weapon", label: string, options: [string, string][]) => (
    <label>{label} <select value={filter[name]} onChange={(e) => set({ [name]: e.target.value })}><option value="">All</option>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
  );
  const used = (key: "body" | "weapon", words: Record<string, string>) => [...new Set(models.map((m) => m[key]))].filter(Boolean).map((v): [string, string] => [v, say(words, v)]);

  if (!models.length && !all.length) return (
    <section className="empty">
      <h1>Your library is empty</h1>
      <p>Describe a character, add reference images, or both. It takes a few minutes, and arrives ready to walk, run and attack.</p>
      <a className="button main" href="#/new">Make the first model</a>
    </section>
  );
  return (
    <>
      <form className="filters" role="search" onSubmit={(e) => e.preventDefault()}>
        <input type="search" aria-label="Search by name, description or tag" placeholder="Search by name, description or tag" value={filter.search} onChange={(e) => set({ search: e.target.value })} />
        {pick("preset", "Preset", presets.map((p) => [p.slug, p.name]))}
        {pick("body", "Body", used("body", BODIES))}
        {pick("weapon", "Weapon", used("weapon", WEAPONS))}
      </form>
      <ul className="grid">
        {making.map((j) => (
          <li className="tile making" key={j.id}>
            <a href={`#/model/${j.id}`}><Picture src={jobPicture(j)} /><strong>{j.description || "From images"}</strong></a>
            <JobStatus job={j} held={state.held} />
          </li>
        ))}
        {shown.map((m) => {
          const v = m.versions.find((v) => v.n === m.current)!, newer = m.versions.some((x) => x.status === "draft" && x.n > m.current);
          return (
            <li className="tile" key={m.id}>
              <a href={`#/model/${m.id}`}>
                <Picture src={`/files/models/${m.id}/${m.current}/thumb.png`} />
                <strong>{m.name}</strong>
                <span className="hint">{presets.find((p) => p.slug === m.preset)?.name ?? m.preset}, {say(m.weapon ? WEAPONS : BODIES, m.weapon || m.body).toLowerCase()}</span>
                <span className="badges">
                  {changing.has(m.id) && <span className="badge">{changing.get(m.id) === "running" ? "Changing" : changing.get(m.id) === "queued" ? "Change waiting" : "Change stopped"}</span>}
                  {v.status === "draft" && <span className="badge">Draft</span>}
                  {newer && <span className="badge">New version to review</span>}
                  {v.problems.length > 0 && <span className="badge warn">{v.problems.length} {v.problems.length === 1 ? "problem" : "problems"}</span>}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
      {!shown.length && !making.length && active && <section className="empty"><p>Nothing matches.</p><button onClick={() => set({ search: "", preset: "", body: "", weapon: "" })}>Show everything</button></section>}
    </>
  );
}

function Picture({ src }: { src?: string }) { return <span className="picture">{src && <img src={src} alt="" loading="lazy" />}</span>; }
