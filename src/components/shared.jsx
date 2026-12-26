import {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ChevronLeft,
  ChevronRight,
  X,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
} from "lucide-react";
import { pretty, day } from "./core.js";

export const Context = createContext(null);
export const useApp = () => useContext(Context);

export async function api(path, body, method = "POST", signal) {
  const res = await fetch("/api/" + path, {
    signal,
    ...(body !== undefined && {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  if (res.status === 401 && path !== "login") location.replace("/login");
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || "Request failed");
  return json.data;
}

export function useData(path, interval) {
  return useQuery({
    queryKey: [path],
    queryFn: ({ signal }) => api(path, undefined, "GET", signal),
    enabled: !!path,
    refetchInterval: interval || false,
    retry: false,
  });
}

export function useSave() {
  const client = useQueryClient();
  return async (path, body = {}, method = "POST", message = "Saved") => {
    try {
      const r = await api(path, body, method);
      toast.success(r?.message || message);
      void client.invalidateQueries();
      return r || {};
    } catch (e) {
      toast.error(e.message);
      return null;
    }
  };
}

export const date = (s, short = false) =>
  new Date(s)
    .toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      ...(!short && { month: "short", day: "numeric" }),
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
    .replace("am", "AM")
    .replace("pm", "PM");

export const local = (s) =>
  new Date(+new Date(s) + 19800000).toISOString().slice(0, 16);

export function useDelay(s) {
  const [v, set] = useState(s);
  useEffect(() => {
    const t = setTimeout(() => set(s), 280);
    return () => clearTimeout(t);
  }, [s]);
  return v;
}

export function Load({ error, retry }) {
  return error ? (
    <div role="alert" className="empty">
      {error.message} {retry && <button onClick={retry}>Try again</button>}
    </div>
  ) : (
    <div aria-label="Loading" className="skeleton animate-pulse" />
  );
}

export function Modal({ title, children, close, wide = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? "drawer" : ""}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div>
        <div className="boxHead">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function PageTitle({ title, children }) {
  return (
    <div className="title">
      <h1>{title}</h1>
      <div className="actions">{children}</div>
    </div>
  );
}

export function Panel({ title, action, children, className = "" }) {
  return (
    <section className={"panel " + className}>
      <div className="boxHead">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Avatar({ name, circle = false }) {
  return (
    <span
      aria-hidden
      className={
        "avatar shade" + (name.charCodeAt(0) % 5) + (circle ? " circle" : "")
      }
    >
      {name
        .split(" ")
        .map((n) => n.charAt(0))
        .slice(0, 2)
        .join("")}
    </span>
  );
}

export function Direction({ s }) {
  return (
    <span role="img" title={s} className={"direction " + s} aria-label={s}>
      {s === "Incoming" ? <ArrowDownLeft /> : <ArrowUpRight />}
    </span>
  );
}

export function Badge({ s }) {
  return (
    <span className={"badge " + s.toLowerCase().replaceAll(" ", "-")}>
      {pretty(s)}
    </span>
  );
}

export function Select({ title, value, set, list }) {
  return (
    <select
      aria-label={title || "Select option"}
      value={value || ""}
      onChange={(e) => set(e.target.value)}
    >
      {title && <option value="">{title}</option>}
      {list.map((i) =>
        typeof i === "string" ? (
          <option key={i} value={i}>
            {i.includes("_") ? pretty(i) : i}
          </option>
        ) : (
          <option key={i.id} value={i.id}>
            {i.name}
          </option>
        ),
      )}
    </select>
  );
}

export function useFilters(init = {}) {
  const [q, set] = useState(() => ({
    ...init,
    ...(typeof window !== "undefined"
      ? Object.fromEntries(new URLSearchParams(location.search))
      : {}),
  }));
  function change(key, value) {
    set((v) => ({ ...v, [key]: value, ...(key !== "page" && { page: "1" }) }));
  }
  const delayed = useDelay(q.q || "");
  const str = new URLSearchParams({ ...q, q: delayed }).toString();
  useEffect(() => {
    window.history.replaceState(null, "", location.pathname + "?" + str);
  }, [str]);
  return { q, set, change, str };
}

export function Range({ f, all }) {
  const { q, change, set } = f;
  return (
    <>
      <label className="range">
        <CalendarDays />
        <Select
          title=""
          value={q.range || "All time"}
          set={(s) =>
            s === "Custom"
              ? set({ ...q, range: s, from: day(), to: day(), page: "1" })
              : change("range", s)
          }
          list={[
            ...(all ? ["All time"] : []),
            "Today",
            "Yesterday",
            "Last 7 days",
            "Last 30 days",
            "This month",
            "Custom",
          ]}
        />
      </label>
      {q.range === "Custom" &&
        ["from", "to"].map((k) => (
          <input
            key={k}
            type="date"
            aria-label={k}
            value={q[k]}
            onChange={(e) => change(k, e.target.value)}
          />
        ))}
    </>
  );
}

export function Pages({ total, f }) {
  const p = Number(f.q.page || 1);
  return (
    <div className="pages">
      <span>{total} records</span>
      <button
        disabled={p <= 1}
        aria-label="Previous page"
        onClick={() => f.change("page", String(p - 1))}
      >
        <ChevronLeft />
      </button>
      {p} / {Math.max(1, Math.ceil(total / 20))}
      <button
        disabled={p * 20 >= total}
        aria-label="Next page"
        onClick={() => f.change("page", String(p + 1))}
      >
        <ChevronRight />
      </button>
    </div>
  );
}

export function Field({
  label,
  k,
  value = "",
  type = "text",
  list,
  required = false,
  locked = false,
}) {
  return (
    <label>
      {label}
      {list ? (
        <select name={k} defaultValue={value ?? ""} required={required}>
          {list.map((i) =>
            typeof i === "string" ? (
              <option key={i} value={i}>
                {i ? pretty(i) : "Any"}
              </option>
            ) : (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ),
          )}
        </select>
      ) : type === "area" ? (
        <textarea required={required} name={k} defaultValue={value ?? ""} />
      ) : (
        <input
          type={type}
          readOnly={locked}
          name={k}
          required={required}
          defaultValue={value ?? ""}
          minLength={type === "password" ? 12 : undefined}
        />
      )}
    </label>
  );
}

export function Form({ submit, children, label = "Save changes" }) {
  const [busy, set] = useState(false);
  async function send(e) {
    e.preventDefault();
    set(true);
    try {
      await submit(Object.fromEntries(new FormData(e.currentTarget)));
    } finally {
      set(false);
    }
  }
  return (
    <form className="form" onSubmit={send}>
      {children}
      <button className="primary" disabled={busy}>
        {busy ? "Saving…" : label}
      </button>
    </form>
  );
}
