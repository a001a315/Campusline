import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist";
import "./styles.css";
import { RouterProvider, usePathname } from "./router.jsx";
import Portal from "./components/portal.jsx";

function App() {
  const pathname = usePathname();
  const [demo, setDemo] = useState(false);

  useEffect(() => {
    fetch("/api/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.data && typeof json.data.demo === "boolean") {
          setDemo(json.data.demo);
        }
      })
      .catch(() => {});
  }, []);

  const route = pathname.replace(/^\/+/, "") || "dashboard";
  return <Portal route={route} demo={demo} />;
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <RouterProvider>
      <App />
    </RouterProvider>
  </StrictMode>,
);
