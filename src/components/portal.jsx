import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import {
  AudioLines,
  Bell,
  BookUser,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  CalendarClock,
  History,
  LayoutDashboard,
  LogOut,
  Moon,
  PhoneCall,
  Plug,
  Search,
  Sun,
  Users,
  GraduationCap,
  Download,
  Menu,
} from "lucide-react";
import { Toaster } from "sonner";
import { Link } from "../router.jsx";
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
import { Calls, Detail } from "./calls.jsx";
import { CRM, Editor } from "./crm.jsx";
import { Admin, Exports } from "./admin.jsx";

const nav = [
  ["dashboard", "Overview", LayoutDashboard, ""],
  ["calls/recent", "Recent Calls", PhoneCall, ""],
  ["calls/history", "Call History", History, ""],
  ["leads", "Enquiries & Leads", BookUser, ""],
  ["follow-ups", "Follow-ups", CalendarClock, ""],
  ["analytics", "Analytics", ChartNoAxesCombined, "analytics.read"],
  ["team", "Team Members", Users, "users.manage"],
  ["integrations", "Integrations", Plug, "integrations.manage"],
];

function Brand() {
  return (
    <div className="brand">
      <i>
        <AudioLines />
      </i>
      <span>Campusline</span>
    </div>
  );
}

function Login({ demo }) {
  const {
    register,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm({
    defaultValues: {
      email: demo ? "admin@demo.test" : "",
      password: demo ? "Campus-demo-2026" : "",
    },
  });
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
              await api("login", data);
              location.replace("/dashboard");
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
          <div className="hint">
            <strong>Demo Mode</strong>
            <p>
              Use the prefilled administrator account or sign in as
              counsellor@demo.test with the same password. All records are
              synthetic.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}

function Finder() {
  const { me, open } = useApp(),
    [s, set] = useState(""),
    term = useDelay(s),
    key = "recent-" + me.id;
  const { data, error } = useData(
    term.length >= 2 ? "search?q=" + encodeURIComponent(term) : "",
  );
  const recent = JSON.parse(sessionStorage.getItem(key) || "[]");
  return (
    <div
      className="pad stack"
      onKeyDown={(e) => {
        if (["ArrowDown", "ArrowUp", "Enter"].includes(e.key)) {
          const links = Array.from(
              e.currentTarget.querySelectorAll("input,a,button"),
            ),
            i = links.indexOf(document.activeElement);
          if (e.key === "Enter") {
            if (!i) links[1]?.click();
            return;
          }
          e.preventDefault();
          links[
            (i + (e.key === "ArrowDown" ? 1 : -1) + links.length) % links.length
          ].focus();
        }
      }}
    >
      <input
        autoFocus
        aria-label="Search workspace"
        placeholder="Search callers, leads, transcripts and team…"
        value={s}
        onChange={(e) => set(e.target.value)}
      />
      {term.length < 2 ? (
        <>
          <p>
            {recent.length
              ? "Recent searches"
              : "Enter at least two characters"}
          </p>
          {recent.map((v) => (
            <button key={v} onClick={() => set(v)}>
              {v}
            </button>
          ))}
        </>
      ) : !data ? (
        <Load error={error} />
      ) : Object.values(data).flat().length ? (
        Object.entries(data).map(([group, list]) =>
          list.length ? (
            <div key={group}>
              <p>{group}</p>
              {list.map((x) => {
                const i = x.name.toLowerCase().indexOf(term.toLowerCase());
                return (
                  <Link
                    key={x.href + x.name}
                    className="line"
                    href={x.href}
                    onClick={() => {
                      sessionStorage.setItem(
                        key,
                        JSON.stringify(
                          [term, ...recent.filter((v) => v !== term)].slice(
                            0,
                            4,
                          ),
                        ),
                      );
                      open(null);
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
          ) : null,
        )
      ) : (
        <p>No matching records</p>
      )}
    </div>
  );
}

function Workspace({ route }) {
  const { data: me, error, refetch } = useData("me");
  const notices = useData(me ? "notifications" : "", 30000).data;
  const [pop, open] = useState(null),
    [expanded, setExpanded] = useState(false),
    [dark, theme] = useState(false),
    [mobile, show] = useState(false),
    [menu, toggle] = useState(false);
  const save = useSave();

  useEffect(() => {
    setExpanded(localStorage.sidebar === "expanded");
    theme(localStorage.theme === "dark");
    function keys(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        open({ kind: "search" });
      }
      if (e.key === "Escape") {
        toggle(false);
        show(false);
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  if (!me) return <Load error={error} retry={refetch} />;
  const can = (p) => !p || me.permissions.includes(p);
  const [root, id] = route.split("/"),
    active =
      nav.find((x) => route === x[0] || route.startsWith(x[0] + "/")) ||
      nav.find((x) => x[0].startsWith(root));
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
          <button
            type="button"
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
          <div className="institution" title={me.institution}>
            <GraduationCap />
            <span>{me.institution}</span>
          </div>
          <nav>
            <small>Workspace</small>
            {group(0, 6)}
            {can("users.manage") && (
              <>
                <small>Administration</small>
                {group(6, nav.length)}
              </>
            )}
          </nav>
          <div className="bottom">
            {can("reports.export") && (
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
              {active?.[1] || pretty(root)}
            </span>
            <button
              className="search"
              aria-label="Global search"
              onClick={() => open({ kind: "search" })}
            >
              <span>Search workspace…</span>
              <Search />
            </button>
            <div className="header-spacer" />
            {me.demo && <span className="demo">Demo</span>}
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
            <button
              aria-label="Notifications"
              className="icon-circle bell"
              onClick={() => open({ kind: "notifications" })}
            >
              <Bell />
              {!!notices?.unread && <b>{notices.unread}</b>}
            </button>
            {can("leads.write") && (
              <button
                type="button"
                className="header-cta"
                onClick={() => open({ kind: "lead" })}
              >
                New enquiry
              </button>
            )}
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
          <main>
            {active && !can(active[3]) ? (
              <p>Access denied</p>
            ) : root === "dashboard" || root === "analytics" ? (
              <Dashboard report={root === "analytics"} />
            ) : root === "calls" ? (
              ["recent", "history"].includes(id) ? (
                <Calls recent={id === "recent"} />
              ) : (
                <Detail id={id} />
              )
            ) : root === "leads" || root === "follow-ups" ? (
              <CRM leads={root === "leads"} id={id} />
            ) : (
              <Admin page={root} />
            )}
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
              lead: pop.lead ? "Edit lead" : "New enquiry",
              search: "Search workspace",
              notifications: "Notifications",
              export: "Export records",
            }[pop.kind]
          }
          close={() => open(null)}
          wide={pop.kind === "call"}
        >
          {pop.kind === "call" ? (
            <Detail id={pop.id} drawer initial={pop.tab} />
          ) : pop.kind === "search" ? (
            <Finder />
          ) : pop.kind === "notifications" ? (
            <div className="pad stack">
              <button onClick={() => save("notifications")}>
                Mark all as read
              </button>
              {notices?.items.map((n) => (
                <Link
                  key={n.id}
                  href={n.href}
                  className={"line " + (!n.read ? "unread" : "")}
                  onClick={() => {
                    void save("notifications/" + n.id);
                    open(null);
                  }}
                >
                  {n.title}
                  <small>{date(n.createdAt)}</small>
                </Link>
              ))}
              {!notices?.items.length && <p>No notifications</p>}
              {can("reports.export") && <Exports />}
            </div>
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
        <Workspace key={route} route={route} />
      )}
    </QueryClientProvider>
  );
}
