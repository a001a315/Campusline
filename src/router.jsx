import { createContext, useContext, useEffect, useState, useCallback, useRef } from "react";

const RouterContext = createContext({
  pathname: "/dashboard",
  transitioning: false,
  navigate: () => {},
});

export function RouterProvider({ children }) {
  const [pathname, setPathname] = useState(() =>
    typeof window !== "undefined" ? window.location.pathname : "/dashboard",
  );
  const [transitioning, setTransitioning] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    const onPop = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      setTransitioning(false);
      setPathname(window.location.pathname);
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const navigate = useCallback((to, { replace = false } = {}) => {
    const targetUrl = new URL(to, window.location.origin);
    const samePath =
      targetUrl.pathname === window.location.pathname &&
      targetUrl.search === window.location.search;
    if (samePath) return;

    if (timerRef.current) clearTimeout(timerRef.current);

    if (targetUrl.pathname === window.location.pathname) {
      if (replace) window.history.replaceState(null, "", to);
      else window.history.pushState(null, "", to);
      setPathname(targetUrl.pathname);
      return;
    }

    // Smooth fade-out before swapping the route content
    setTransitioning(true);
    timerRef.current = setTimeout(() => {
      if (replace) window.history.replaceState(null, "", to);
      else window.history.pushState(null, "", to);
      setPathname(targetUrl.pathname);
      window.scrollTo({ top: 0, behavior: "instant" });
      requestAnimationFrame(() => setTransitioning(false));
    }, 120);
  }, []);

  return (
    <RouterContext.Provider value={{ pathname, transitioning, navigate }}>
      {children}
    </RouterContext.Provider>
  );
}

export function usePathname() {
  return useContext(RouterContext).pathname;
}

export function useTransitioning() {
  return useContext(RouterContext).transitioning;
}

export function useNavigate() {
  return useContext(RouterContext).navigate;
}

export function Link({ href, onClick, children, ...rest }) {
  const { navigate } = useContext(RouterContext);
  return (
    <a
      href={href}
      onClick={(e) => {
        if (onClick) onClick(e);
        if (
          e.defaultPrevented ||
          e.button !== 0 ||
          e.metaKey ||
          e.ctrlKey ||
          e.shiftKey ||
          e.altKey ||
          rest.target === "_blank"
        ) {
          return;
        }
        if (typeof href === "string" && href.startsWith("/")) {
          e.preventDefault();
          navigate(href);
        }
      }}
      {...rest}
    >
      {children}
    </a>
  );
}
