import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { QueryClientProvider, QueryClient, useQueryClient } from "@tanstack/react-query";
import {
  AudioLines,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  CalendarClock,
  History,
  LayoutDashboard,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  PhoneCall,
  PhoneIncoming,
  Plug,
  Search,
  Sun,
  Users,
  GraduationCap,
  Download,
  Menu,
} from "lucide-react";
import { Toaster } from "sonner";
import { Link, useTransitioning } from "../router.jsx";
import {
  Context,
  Load,
  Modal,
  Avatar,
  api,
  useData,
  useSave,
  useDelay,
  useApp,
  date,
} from "./shared.jsx";
import { pretty } from "./core.js";
import Dashboard from "./dashboard.jsx";
import WebCalling from "./calling.jsx";
import IvrLine from "./ivr.jsx";
import { Calls, Detail } from "./calls.jsx";
import { CRM, Editor } from "./crm.jsx";
import { Admin, Exports } from "./admin.jsx";

const nav = [
  ["dashboard", "Overview", LayoutDashboard, ""],
  ["calls/recent", "Recent Calls", PhoneCall, ""],
  ["calls/history", "Call History", History, ""],
  ["follow-ups", "Follow-ups", CalendarClock, ""],
  ["analytics", "Analytics", ChartNoAxesCombined, "analytics.read"],
  ["team", "Team Members", Users, "users.manage"],
  ["integrations", "Integrations", Plug, "integrations.manage"],
];

const employeeNav = [
  ["calling", "Web Calling", Phone, ""],
  ["ivr", "IVR Menu", PhoneIncoming, ""],
  ["calls/history", "My Calls", History, ""],
  ["follow-ups", "My Follow-ups", CalendarClock, ""],
];

const isAdminRole = (role) =>
  ["SUPER_ADMIN", "INSTITUTION_ADMIN", "MANAGER"].includes(role);

function Brand() {
  return (
    <div className="brand">
      <i>
        <AudioLines />
      </i>
      <span>Start Smart</span>
    </div>
  );
}

function Login({ demo }) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { isSubmitting, isDirty },
  } = useForm({
    defaultValues: {
      email: demo ? "admin@demo.test" : "",
      password: demo ? "Campus-demo-2026" : "",
    },
  });
  useEffect(() => {
    if (demo && !isDirty) {
      reset({
        email: "admin@demo.test",
        password: "Campus-demo-2026",
      });
    }
  }, [demo, isDirty, reset]);
  const [err, set] = useState("");
  return (
    <main className="login">
      <div>
        <Brand />
        <h1>Sign in</h1>
        <p>Access your admissions workspace</p>
        <form
          className="form"
          onSubmit={handleSubmit(async (data) => {
            try {
              const res = await api("login", data);
              location.replace(res?.home || "/dashboard");
            } catch (e) {
              set(e.message);
            }
          })}
        >
          <label>
            Work email
            <input
              autoComplete="username"
              type="email"
              required
              {...register("email")}
            />
          </label>
          <label>
            Password
            <input
              autoComplete="current-password"
              type="password"
              required
              {...register("password")}
            />
          </label>
          {err && (
            <p className="red" role="alert">
              {err}
            </p>
          )}
          <button disabled={isSubmitting} className="primary">
            Sign in <ChevronRight />
          </button>
        </form>
        {demo && (
          <div className="login-roles">
            <button
              type="button"
              className="btn"
              onClick={() =>
                reset({
                  email: "admin@demo.test",
                  password: "Campus-demo-2026",
                })
              }
            >
              Admin login
            </button>
            <button
              type="button"
              className="btn"
              onClick={() =>
                reset({
                  email: "counsellor@demo.test",
                  password: "Campus-demo-2026",
                })
              }
            >
              Employee login
            </button>
          </div>
        )}
      </div>
    </main>
  );
}

function InlineSearch({ inputRef }) {
  const { me } = useApp();
  const [s, set] = useState("");
  const [focused, setFocused] = useState(false);
  const wrapRef = useRef(null);
  const trimmed = s.trim();
  const term = useDelay(trimmed);
  const key = "recent-" + me.id;
  const { data, error, isFetching } = useData(
    term.length >= 1 ? "search?q=" + encodeURIComponent(term) : "",
  );
  const recent = (() => {
    try {
      return JSON.parse(sessionStorage.getItem(key) || "[]");
    } catch {
      return [];
    }
  })();

  useEffect(() => {
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setFocused(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const groups = data
    ? Object.entries(data).filter(
        ([group, list]) => group !== "Leads" && Array.isArray(list) && list.length > 0,
      )
    : [];

  const saveRecent = (val) => {
    if (!val) return;
    sessionStorage.setItem(
      key,
      JSON.stringify([val, ...recent.filter((v) => v !== val)].slice(0, 4)),
    );
  };

  const showDrop = focused && (trimmed.length >= 1 || recent.length > 0);

  return (
    <div ref={wrapRef} className="inline-search">
      <div className="inline-search-field">
        <Search />
        <input
          ref={inputRef}
          type="search"
          aria-label="Search workspace"
          placeholder="Search callers, transcripts and team…"
          value={s}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            set(e.target.value);
            setFocused(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setFocused(false);
              e.currentTarget.blur();
            }
          }}
        />
      </div>

      {showDrop && (
        <div className="inline-search-drop" role="listbox" aria-label="Search results">
          {trimmed.length < 1 ? (
            <div className="inline-search-group">
              <small className="inline-search-label">Recent searches</small>
              {recent.map((v) => (
                <button
                  key={v}
                  type="button"
                  className="inline-search-item"
                  onClick={() => {
                    set(v);
                    inputRef.current?.focus();
                  }}
                >
                  {v}
                </button>
              ))}
            </div>
          ) : error ? (
            <p className="inline-search-empty">{error.message}</p>
          ) : !data || (isFetching && term !== trimmed) ? (
            <p className="inline-search-empty">Searching…</p>
          ) : groups.length ? (
            groups.map(([group, list]) => (
              <div key={group} className="inline-search-group">
                <small className="inline-search-label">{group}</small>
                {list.map((x) => {
                  const i = x.name.toLowerCase().indexOf(term.toLowerCase());
                  return (
                    <Link
                      key={x.href + x.name}
                      className="inline-search-item"
                      href={x.href}
                      onClick={() => {
                        saveRecent(term);
                        setFocused(false);
                      }}
                    >
                      {i < 0 ? (
                        x.name
                      ) : (
                        <span>
                          {x.name.slice(0, i)}
                          <mark>{x.name.slice(i, i + term.length)}</mark>
                          {x.name.slice(i + term.length)}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            ))
          ) : (
            <p className="inline-search-empty">No matching records</p>
          )}
        </div>
      )}
    </div>
  );
}

function Workspace({ route }) {
  const transitioning = useTransitioning();
  const queryClient = useQueryClient();
  const { data: me, error, refetch } = useData("me");
  const [pop, open] = useState(null),
    [expanded, setExpanded] = useState(false),
    [dark, theme] = useState(false),
    [mobile, show] = useState(false),
    [menu, toggle] = useState(false);
  const save = useSave();
  const searchRef = useRef(null);
  const seenCallRef = useRef(null);
  const latestCalls = useData(me ? "calls?range=Today&page=1" : "", 10000).data;

  // Auto-open post-call wrap-up modal when a new unlogged call arrives
  useEffect(() => {
    const newest = latestCalls?.items?.[0];
    if (!newest) return;
    if (seenCallRef.current === null) {
      seenCallRef.current = newest.id;
      return;
    }
    if (newest.id !== seenCallRef.current) {
      seenCallRef.current = newest.id;
      if (
        !route.startsWith("calling") &&
        newest.provider !== "Demo Web" &&
        !newest.leadId &&
        me?.permissions?.includes("leads.write")
      ) {
        open({ kind: "lead", call: newest });
      }
    }
  }, [latestCalls, me, route]);

  useEffect(() => {
    setExpanded(localStorage.sidebar === "expanded");
    theme(localStorage.theme === "dark");
    function keys(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === "Escape") {
        toggle(false);
        show(false);
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);

  // Automatically close popovers / mobile drawer on route change
  useEffect(() => {
    show(false);
    toggle(false);
  }, [route]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  // Real-time presence stream (updates login/logout & Free/Busy instantly)
  useEffect(() => {
    if (!me?.id || typeof EventSource === "undefined") return;
    const es = new EventSource("/api/presence/stream");
    const onPresence = () => {
      if (me.permissions?.includes("users.manage")) {
        void queryClient.invalidateQueries({ queryKey: ["team"] });
      }
      void queryClient.invalidateQueries({ queryKey: ["calling/workspace"] });
      void queryClient.invalidateQueries({ queryKey: ["calling/ivr"] });
    };
    es.addEventListener("presence", onPresence);
    return () => {
      es.removeEventListener("presence", onPresence);
      es.close();
    };
  }, [me?.id, me?.permissions, queryClient]);

  if (!me) return <Load error={error} retry={refetch} />;
  const can = (p) => !p || me.permissions.includes(p);
  const employeeMode = !isAdminRole(me.role);
  const activeNav = employeeMode ? employeeNav : nav;
  const [root, id] = route.split("/"),
    active =
      activeNav.find((x) => route === x[0] || route.startsWith(x[0] + "/")) ||
      (root === "calls"
        ? activeNav.find((x) => x[0] === "calls/history")
        : activeNav.find((x) => x[0].startsWith(root)));
  const signout = async () => {
    await api("logout", {});
    sessionStorage.clear();
    location.replace("/login");
  };
  const group = (start, end) =>
    nav.slice(start, end).map(([link, title, Icon, p]) =>
      can(p) ? (
        <Link
          key={link}
          aria-current={active?.[0] === link ? "page" : undefined}
          className={active?.[0] === link ? "current" : ""}
          href={"/" + link}
          title={title}
        >
          <Icon />
          <span>{title}</span>
          {link === "follow-ups" && me.pending > 0 && <b>{me.pending}</b>}
        </Link>
      ) : null,
    );
  const employeeGroup = () =>
    employeeNav.map(([link, title, Icon]) => (
      <Link
        key={link}
        aria-current={active?.[0] === link ? "page" : undefined}
        className={active?.[0] === link ? "current" : ""}
        href={"/" + link}
        title={title}
      >
        <Icon />
        <span>{title}</span>
        {link === "follow-ups" && me.pending > 0 && <b>{me.pending}</b>}
      </Link>
    ));

  return (
    <Context.Provider value={{ me, can, open }}>
      <div
        className={
          "shell " + (expanded ? "expanded " : "") + (mobile ? "mobile" : "")
        }
      >
        {mobile && (
          <button
            aria-label="Dismiss navigation"
            className="scrim"
            onClick={() => show(false)}
          />
        )}
        <aside>
          <div className="rail-head">
            <button
              type="button"
              className="rail-brand-btn"
              aria-label="Toggle sidebar"
              title={expanded ? "Collapse navigation" : "Expand navigation"}
              onClick={() => {
                const next = !expanded;
                localStorage.sidebar = next ? "expanded" : "rail";
                setExpanded(next);
              }}
            >
              <Brand />
            </button>
            <button
              type="button"
              className="rail-collapse-btn"
              aria-label={expanded ? "Collapse sidebar" : "Expand sidebar"}
              title={expanded ? "Collapse sidebar" : "Expand sidebar"}
              onClick={() => {
                const next = !expanded;
                localStorage.sidebar = next ? "expanded" : "rail";
                setExpanded(next);
              }}
            >
              {expanded ? <PanelLeftClose /> : <PanelLeftOpen />}
            </button>
          </div>
          <div className="institution" title={me.institution}>
            <GraduationCap />
            <span>{me.institution}</span>
          </div>
          <nav>
            {employeeMode ? (
              <>
                <small>Employee Desk</small>
                {employeeGroup()}
              </>
            ) : (
              <>
                <small>Workspace</small>
                {group(0, 5)}
                {can("users.manage") && (
                  <>
                    <small>Administration</small>
                    {group(5, nav.length)}
                  </>
                )}
              </>
            )}
          </nav>
          <div className="bottom">
            {!employeeMode && can("reports.export") && (
              <Link href="/exports" title="Exports">
                <Download />
                <span>Exports</span>
              </Link>
            )}
            <Link href="/help" title="Help & Support">
              <CircleHelp />
              <span>Help & Support</span>
            </Link>
            <button
              type="button"
              className="rail-logout"
              aria-label="Sign out"
              title="Sign out"
              onClick={signout}
            >
              <LogOut />
              <span>Sign out</span>
            </button>
          </div>
        </aside>
        <div className="workspace">
          <header>
            <button
              aria-label="Open navigation"
              className="mobileOnly icon-circle"
              onClick={() => show(true)}
            >
              <Menu />
            </button>
            <span className="header-title">
              {active?.[1] || (employeeMode ? "Web Calling" : pretty(root))}
            </span>
            <InlineSearch inputRef={searchRef} />
            <div className="header-spacer" />
            <button
              aria-label="Toggle theme"
              className="icon-circle"
              onClick={() => {
                localStorage.theme = dark ? "light" : "dark";
                theme(!dark);
              }}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
            <div className="header-user-wrap">
              <button
                type="button"
                className="header-user"
                aria-label="Profile menu"
                onClick={() => toggle(!menu)}
              >
                <Avatar name={me.name} circle />
                <ChevronDown />
              </button>
              {menu && (
                <div className="profileMenu">
                  <div className="profileMenu-head">
                    <strong>{me.name}</strong>
                    <small>{pretty(me.role)}</small>
                  </div>
                  <Link href="/profile" onClick={() => toggle(false)}>
                    User profile
                  </Link>
                  <button onClick={signout}>
                    <LogOut />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </header>
          <main className={transitioning ? "page-stage is-leaving" : "page-stage"}>
            <div key={route} className="page-enter">
              {employeeMode ? (
                root === "calls" ? (
                  id && !["recent", "history"].includes(id) ? (
                    <Detail id={id} />
                  ) : (
                    <Calls recent={id === "recent"} />
                  )
                ) : root === "follow-ups" ? (
                  <CRM leads={false} id={id} />
                ) : root === "ivr" ? (
                  <IvrLine />
                ) : root === "profile" || root === "help" ? (
                  <Admin page={root} />
                ) : (
                  <WebCalling />
                )
              ) : active && !can(active[3]) ? (
                <p>Access denied</p>
              ) : root === "dashboard" || root === "analytics" ? (
                <Dashboard report={root === "analytics"} />
              ) : root === "calls" || root === "leads" ? (
                ["recent", "history"].includes(id) || root === "leads" ? (
                  <Calls recent={id === "recent"} />
                ) : (
                  <Detail id={id} />
                )
              ) : root === "follow-ups" ? (
                <CRM leads={false} id={id} />
              ) : (
                <Admin page={root} />
              )}
            </div>
          </main>
        </div>
      </div>
      {pop && (
        <Modal
          title={
            {
              call: "Call details",
              task: pop.task ? "Edit follow-up" : "Schedule follow-up",
              user: pop.user ? "Edit member" : "Add member",
              lead: "Log call details",
              export: "Export records",
            }[pop.kind]
          }
          close={() => open(null)}
          wide={pop.kind === "call"}
        >
          {pop.kind === "call" ? (
            <Detail id={pop.id} drawer initial={pop.tab} />
          ) : (
            <Editor pop={pop} />
          )}
        </Modal>
      )}
    </Context.Provider>
  );
}

export default function Portal({ route, demo }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { refetchOnWindowFocus: false } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <Toaster position="top-center" richColors />
      {route === "login" ? (
        <Login demo={demo} />
      ) : (
        <Workspace route={route} />
      )}
    </QueryClientProvider>
  );
}
