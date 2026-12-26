import { createContext, useContext, useEffect, useState, useCallback } from "react";

const RouterContext = createContext({
  pathname: "/dashboard",
  navigate: () => {},
});

export function RouterProvider({ children }) {
  const [pathname, setPathname] = useState(() =>
    typeof window !== "undefined" ? window.location.pathname : "/dashboard",
  );

  useEffect(() => {
    const onPop = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
    };
  }, []);

  const navigate = useCallback((to, { replace = false } = {}) => {
    const targetUrl = new URL(to, window.location.origin);
    const samePath =
      targetUrl.pathname === window.location.pathname &&
      targetUrl.search === window.location.search;
    if (samePath) return;


    if (targetUrl.pathname === window.location.pathname) {
      if (replace) window.history.replaceState(null, "", to);
      else window.history.pushState(null, "", to);
      setPathname(targetUrl.pathname);
      return;
    }

    if (replace) window.history.replaceState(null, "", to);
    else window.history.pushState(null, "", to);
    setPathname(targetUrl.pathname);
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  return (
    <RouterContext.Provider value={{ pathname, navigate }}>
      {children}
    </RouterContext.Provider>
  );
}

export function usePathname() {
  return useContext(RouterContext).pathname;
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
