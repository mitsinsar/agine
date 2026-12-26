import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { useAppState } from "./api.ts";
import { LibraryPage } from "./library.tsx";
import { ModelPage } from "./model.tsx";
import { NewPage } from "./new.tsx";
import "./style.css";

function useRoute() {
  const read = () => location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => { setRoute(read()); scrollTo(0, 0); };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return route;
}

function App() {
  const { state, lost } = useAppState(), [page, id = ""] = useRoute();
  return (
    <>
      <header>
        <a className="brand" href="#/">Agine</a>
        <nav><a href="#/" aria-current={!page ? "page" : undefined}>Library</a></nav>
        <a className="button main" href="#/new">New model</a>
      </header>
      {lost && <p className="banner problem" role="alert">The connection to Agine is lost. If you closed it, start it again with npm start.</p>}
      {state?.problems.map((p) => <p className="banner problem" role="alert" key={p}>{p}</p>)}
      <main>
        {!state ? <p className="hint">Loading</p>
          : page === "new" ? <NewPage state={state} />
          : page === "model" ? <ModelPage state={state} id={id} key={id} />
          : <LibraryPage state={state} />}
      </main>
    </>
  );
}
createRoot(document.getElementById("app")!).render(<StrictMode><App /></StrictMode>);
