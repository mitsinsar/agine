import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useAppState } from "./api.ts";
import { LibraryPage } from "./library.tsx";
import { FirstPage } from "./first.tsx";
import { Icon, Logo } from "./parts.tsx";
import { ModelPage } from "./model.tsx";
import { NewPage } from "./new.tsx";
import { NewPresetPage, PresetPage, PresetsPage } from "./presets.tsx";
import { SetupNotice, SetupPage } from "./setup.tsx";
import "./style.css";

function useRoute() {
  const read = () => location.hash.replace(/^#\/?/, "").replace(/\?.*/, "").split("/").map(decodeURIComponent);
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => { setRoute(read()); scrollTo(0, 0); };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return route;
}

function App() {
  const { state, lost } = useAppState(), [page, id = ""] = useRoute(), menu = useRef<HTMLDetailsElement>(null);
  const first = !page && state && !state.models.length && !state.jobs.some((j) => j.kind === "create");
  const setup = !!state && (page === "setup" || (!!first && state.problems.length > 0));
  useEffect(() => { if (menu.current) menu.current.open = false; }, [page, id]);
  const links = <><a href="#/" aria-current={!page ? "page" : page === "model" ? "true" : undefined}>Library</a><a href="#/presets" aria-current={page === "presets" ? "page" : /preset/.test(page ?? "") ? "true" : undefined}>Presets</a></>, make = page !== "new" && page !== "new-preset" && !first;
  return (
    <div className={first || setup ? "app over" : "app"}>
      <header>
        <a className="brand" href="#/"><Logo />Agine</a>
        <nav>{links}</nav>
        {make && <a className="button main" href="#/new">New model</a>}
        <details className="menu" ref={menu}><summary aria-label="Menu"><Icon name="menu" /></summary><nav>{links}<a href="#/new">New model</a></nav></details>
      </header>
      {lost && <p className="banner problem" role="alert">The connection to Agine is lost. If you closed it, start it again with npm start.</p>}
      {state && !setup && <SetupNotice problems={state.problems} />}
      <main>
        {!state ? <p className="hint page">Loading</p>
          : setup ? <SetupPage state={state} />
          : first ? <FirstPage state={state} />
          : page === "new" ? <NewPage state={state} />
          : page === "model" ? <ModelPage state={state} id={id} key={id} />
          : page === "presets" ? <PresetsPage state={state} />
          : page === "new-preset" ? <NewPresetPage />
          : page === "preset" ? <PresetPage state={state} slug={id} key={id} />
          : <LibraryPage state={state} />}
      </main>
    </div>
  );
}
createRoot(document.getElementById("app")!).render(<StrictMode><App /></StrictMode>);
