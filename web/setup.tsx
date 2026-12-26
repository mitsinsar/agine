import { useState, type ReactNode } from "react";
import type { Trouble } from "../src/setup.ts";
import type { State } from "./api.ts";
import { Icon, Room, roomStyle } from "./parts.tsx";
import { FIRST_ROOM } from "./rooms.ts";
import { COMPUTER, PUT_BLENDER, TERMINAL } from "./system.ts";

const DOWNLOAD = "https://www.blender.org/download/";

function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* it can still be selected */ } };
  return <div className="command"><code>{text}</code><button type="button" onClick={copy}>{copied ? "Copied" : "Copy"}</button></div>;
}

function Step({ name, done, later, children }: { name: string; done: boolean; later?: boolean; children: ReactNode }) {
  return (
    <li className={done ? "done" : later ? "later" : undefined}>
      <span className="mark">{done && <Icon name="check" />}</span>
      <div><h2>{name}<span className="hidden">{done ? ", done" : ", to do"}</span></h2>{!done && children}</div>
    </li>
  );
}

/** What has to be on this computer before anything can be made. It follows along while someone installs it. */
export function SetupPage({ state }: { state: State }) {
  const of = (what: Trouble["what"]) => state.problems.find((p) => p.what === what), blender = of("blender"), claude = of("claude");
  const installed = !claude || claude.state === "signed_out", ready = !blender && !claude;
  return (
    <section className="first setup" style={roomStyle(FIRST_ROOM)}>
      <Room color={FIRST_ROOM} />
      <div className="cast" aria-hidden>{["goblin", "squire", "wolf"].map((n) => <span key={n}><img src={`/pictures/${n}.webp`} alt="" /></span>)}</div>
      <div className="say">
        <h1>{ready ? "All set." : "Almost ready."}</h1>
        <p>{ready ? "Agine has everything it needs." : `Agine works with two programs on your ${COMPUTER}. This page notices by itself when they are there.`}</p>
        <ol className="steps" aria-live="polite">
          <Step name="Blender" done={!blender}>
            <p>{blender?.state === "missing" ? `Builds the models. It is free. Get version 5.2 or newer and ${PUT_BLENDER}.` : blender?.message}</p>
            {blender?.state === "missing" && blender.message.includes("AGINE_BLENDER") && <p>{blender.message}</p>}
            <a className="button" href={DOWNLOAD} target="_blank" rel="noreferrer">Download Blender</a>
          </Step>
          <Step name="Claude Code" done={installed}>
            <p>{claude?.state === "missing" ? `Designs the models. Paste this into ${TERMINAL}:` : claude?.message}</p>
            {claude?.state === "missing" && claude.command && <Command text={claude.command} />}
          </Step>
          <Step name="Signed in to Claude" done={!claude} later={!installed}>
            <p>{installed ? `You need a paid Claude plan or a Console account. Paste this into ${TERMINAL}:` : "Comes after Claude Code. You need a paid Claude plan or a Console account."}</p>
            {installed && claude?.command && <Command text={claude.command} />}
          </Step>
        </ol>
        {ready ? <a className="button main" href={state.models.length ? "#/new" : "#/"}>Make a model</a>
          : <p className="small">Installed somewhere unusual? Start Agine with AGINE_BLENDER or AGINE_CLAUDE set to the full path.</p>}
      </div>
    </section>
  );
}

/** For someone who already has models: everything else keeps working. */
export function SetupNotice({ problems }: { problems: Trouble[] }) {
  if (!problems.length) return null;
  const blender = problems.some((p) => p.what === "blender"), names = { missing: "is missing", old: "is too old", signed_out: "is not signed in", broken: "does not start" };
  return (
    <p className="banner problem" role="alert">
      {problems.map((p) => `${p.what === "blender" ? "Blender" : "Claude Code"} ${names[p.state]}.`).join(" ")}{" "}
      {blender ? "You can look at your models, but not make, change or export any." : "You can still change colors and gear, and export."}{" "}
      <a href="#/setup">Show how to fix it</a>
    </p>
  );
}
