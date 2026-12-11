import { useEffect, useState } from "react";
import { Editor } from "./components/Editor";
import { Home } from "./components/Home";

/** 주소: #/ 목록, #/p/{id} 편집. 뒤로 가기 버튼이 그대로 동작한다. */
function parseHash(): { screen: "home" } | { screen: "editor"; id: string } {
  const m = /^#\/p\/([0-9a-f-]{36})$/.exec(window.location.hash);
  return m ? { screen: "editor", id: m[1] } : { screen: "home" };
}

export function App() {
  const [route, setRoute] = useState(parseHash);

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  if (route.screen === "editor") {
    return <Editor key={route.id} id={route.id} onExit={() => (window.location.hash = "#/")} />;
  }
  return <Home onOpen={(id) => (window.location.hash = `#/p/${id}`)} />;
}
