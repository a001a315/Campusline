import { useState } from "react";
import {
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Calendar,
  MoreVertical,
  Printer,
  Download,
  CalendarPlus,
  ChevronRight,
} from "lucide-react";
import { Link } from "../router.jsx";
import { pretty, rate, delta, duration, day } from "./core.js";
import {
  Panel,
  PageTitle,
  Range,
  Select,
  useApp,
  useData,
  useFilters,
  Load,
  Avatar,
  Badge,
  date,
} from "./shared.jsx";
import { Trend, RadialTrends, Ring } from "./charts.jsx";

function More({ href }) {
  return (
    <Link href={href} className="link">
      View all <ArrowRight />
    </Link>
  );
}

export default function Dashboard({ report }) {
  const { me, can, open } = useApp(),
    f = useFilters({ range: "Last 7 days" }),
    [mode, set] = useState("Direction"),
    [dirFilter, setDirFilter] = useState("All");

  const {
    data: d,
    error,
    refetch,
  } = useData((report ? "analytics/calls" : "dashboard/summary") + "?" + f.str);

  const head = (
    <PageTitle title={report ? "Analytics" : ""}>
      {report && (
        <Select
          title="All employees"
          value={f.q.employee}
          set={(s) => f.change("employee", s)}
          list={me.users}
        />
      )}
      <Range f={f} />
      {report && (
        <>
          <button className="btn" onClick={() => window.print()}>
            <Printer /> Print
          </button>
          <button
            className="primary"
            onClick={() =>
              open({ kind: "export", source: "analytics", filters: f.q })
            }
          >
            <Download />
            Export
          </button>
        </>
      )}
    </PageTitle>
  );

  if (!d)
    return (
      <>
        {head}
        <Load error={error} retry={refetch} />
      </>
    );

  const s = d.stats;
  const answerRate = s.total ? (rate(s.answered, s.total) ?? 0) : 0;
  const employee = (id) =>
    me.users.find((u) => u.id === id)?.name || "Inactive member";
  const history = "/calls/history?" + f.str;

  const inlineMetrics = [
    {
      key: "answered",
      label: "Answered calls",
      value: s.answered.toLocaleString(),
      change: delta(s.answered, d.prior.answered),
      goodWhenUp: true,
      href: history + "&status=Answered",
    },
    {
      key: "missed",
      label: "Missed calls",
      value: s.missed.toLocaleString(),
      change: delta(s.missed, d.prior.missed),
      goodWhenUp: false,
      href: history + "&status=Missed",
    },
    {
      key: "average",
      label: "Avg. call duration",
      value: duration(s.average),
      change: delta(s.average, d.prior.average),
      goodWhenUp: true,
      href: history + "&sort=duration",
    },
  ];

  const visibleCalls = d.recentCalls.filter((c) =>
    dirFilter === "All" ? true : c.direction === dirFilter,
  );

  const maxDuration = Math.max(
    60,
    ...d.recentCalls.map((c) => c.duration || 0),
  );

  return (
    <>
      {report && head}

      <section className="hero-band">
        <div className="hero-kpi">
          <strong>{s.total.toLocaleString()}</strong>
          <span>calls in selected period</span>
        </div>
        <div className="hero-progress-wrap">
          <div className="hero-progress-head">
            <span className="goal-text">
              <b>{answerRate}%</b> calls answered
            </span>
            {!report && <Range f={f} />}
          </div>
          <div className="hero-progress-track">
            <div
              className="hero-progress-fill"
              style={{ width: `${Math.max(12, Math.min(92, answerRate))}%` }}
            >
              <span>{s.answered.toLocaleString()}</span>
            </div>
            <div className="hero-progress-marker" />
            <span className="hero-progress-end">
              {s.total.toLocaleString()} total
            </span>
          </div>
        </div>
      </section>

      <section className="inline-metrics">
        {inlineMetrics.map((m) => {
          const hasDelta = m.change !== null && d.prior.total > 0;
          const up = Number(m.change) >= 0;
          const good = m.goodWhenUp ? up : !up;
          return (
            <Link key={m.key} href={m.href} className="inline-metric">
              <span className="inline-metric-label">{m.label}</span>
              <div className="inline-metric-row">
                <span className={`trend-pill ${good ? "up" : "down"}`}>
                  {up ? <ArrowUp /> : <ArrowDown />}
                </span>
                <span className="inline-metric-value">{m.value}</span>
                <span
                  className={`inline-metric-delta ${
                    hasDelta ? (good ? "up" : "down") : "neutral"
                  }`}
                >
                  {hasDelta
                    ? `${Math.abs(Number(m.change))}% vs previous`
                    : "Selected period"}
                </span>
              </div>
            </Link>
          );
        })}
      </section>

      {!report && (
        <section className="ref-split">
          <div>
            <div className="ref-section-head">
              <div className="ref-section-title">
                <h2>Recent calls</h2>
                <span>{s.total.toLocaleString()} total, review activity</span>
              </div>
              <div
                className="pill-toggle"
                role="tablist"
                aria-label="Filter direction"
              >
                {["All", "Incoming", "Outgoing"].map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={dirFilter === tab}
                    className={dirFilter === tab ? "active" : ""}
                    onClick={() => setDirFilter(tab)}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            <div className="clean-list">
              {visibleCalls.map((c) => {
                const durPct = c.duration
                  ? Math.round((c.duration / maxDuration) * 100)
                  : 0;
                return (
                  <div
                    key={c.id}
                    className="clean-row"
                    onClick={() => open({ kind: "call", id: c.id })}
                  >
                    <div className="clean-person">
                      <Avatar name={c.contact.name} />
                      <div style={{ minWidth: 0 }}>
                        <strong>{c.contact.name}</strong>
                        <small>{c.contact.phone}</small>
                      </div>
                    </div>
                    <div>
                      <Badge s={c.status} />
                    </div>
                    <div className="clean-date">
                      <Calendar />
                      {date(c.startedAt, day(new Date(c.startedAt)) === day())}
                    </div>
                    <div className="ring-cell">
                      <Ring pct={durPct} />
                      <span>{c.duration ? duration(c.duration) : "–"}</span>
                    </div>
                    <button
                      type="button"
                      className="row-kebab"
                      aria-label="Open call details"
                      onClick={(e) => {
                        e.stopPropagation();
                        open({ kind: "call", id: c.id });
                      }}
                    >
                      <MoreVertical />
                    </button>
                  </div>
                );
              })}
              {!visibleCalls.length && (
                <p className="empty">No calls match this view.</p>
              )}
            </div>
          </div>

          <RadialTrends
            s={s}
            completion={d.completion}
            onFilter={() => set(mode === "Direction" ? "Outcome" : "Direction")}
          />
        </section>
      )}

      <div className="dashGrid">
        <Panel
          title="Call activity"
          action={
            <Select
              title=""
              list={["Direction", "Outcome"]}
              value={mode}
              set={set}
            />
          }
        >
          <Trend mode={mode} rows={d.series} />
        </Panel>
        {!report ? (
          <Panel
            title="Upcoming callbacks"
            action={<More href="/follow-ups?view=Upcoming" />}
          >
            <div className="pad callbacks">
              {d.callbacks.map((t) => (
                <Link
                  className="line"
                  key={t.id}
                  href={"/follow-ups/" + t.id}
                >
                  <Avatar name={t.contact.name} />
                  <div className="grow">
                    {t.contact.name}
                    <small>{t.title}</small>
                  </div>
                  <span>
                    {date(t.due, true)}
                    <small>
                      {day(new Date(t.due)) === day()
                        ? "Today"
                        : day(new Date(t.due))}
                    </small>
                  </span>
                </Link>
              ))}
              {!d.callbacks.length && <p>No upcoming callbacks</p>}
            </div>
          </Panel>
        ) : (
          <RadialTrends s={s} completion={d.completion} />
        )}

        <Panel title="Employee activity">
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Calls</th>
                  <th>Answered</th>
                  <th>Missed</th>
                  <th>Answer rate</th>
                </tr>
              </thead>
              <tbody>
                {d.employees.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <Link
                        className="row"
                        href={history + "&employee=" + u.id}
                      >
                        <Avatar name={employee(u.id)} />
                        {employee(u.id)}
                      </Link>
                    </td>
                    <td>{u.total}</td>
                    <td>{u.answered}</td>
                    <td>{u.missed}</td>
                    <td>{rate(u.answered, u.total)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title="Admission pipeline" action={<More href="/leads" />}>
          <div className="pad">
            {d.stages.map((t) => (
              <Link
                key={t.status}
                className="line"
                href={"/leads?status=" + t.status}
              >
                {pretty(t.status)}
                <b>{t._count}</b>
              </Link>
            ))}
            {!d.enquiries && <p>No new enquiries in this period.</p>}
          </div>
        </Panel>

        {can("transcripts.read") && (
          <Panel title="Recent summaries">
            <div className="pad">
              {d.summaries.map((x) => (
                <Link key={x.id} className="line" href={"/calls/" + x.callId}>
                  <div>
                    {x.call.contact.name}
                    <small>{x.summary}</small>
                  </div>
                  <ChevronRight />
                </Link>
              ))}
              {!d.summaries.length && <p>No summaries yet</p>}
            </div>
          </Panel>
        )}

        <Panel title="Missed calls to follow up">
          <div className="pad">
            {d.missed.map((c) => (
              <button
                className="line"
                key={c.id}
                onClick={() => open({ kind: "task", call: c })}
              >
                {c.contact.name}
                <CalendarPlus />
              </button>
            ))}
            {!d.missed.length && <p>No missed calls awaiting action</p>}
          </div>
        </Panel>

        {report && (
          <>
            <Panel title="Recording and transcript usage">
              <div className="pad">
                {Object.entries({
                  "Recordings available": s.recordings,
                  "Unavailable or pending": s.total - s.recordings,
                  "Individual downloads": d.downloads,
                  "Transcript requests": d.status.reduce(
                    (n, x) => n + x._count,
                    0,
                  ),
                  "Mean processing time (s)": Math.round(
                    d.processing.average || 0,
                  ),
                  "Processed minutes": Math.round(
                    (d.processing.seconds || 0) / 60,
                  ),
                  ...Object.fromEntries(
                    d.status.map((t) => [pretty(t.status), t._count]),
                  ),
                }).map(([k, v]) => (
                  <div className="line" key={k}>
                    {k}
                    <b>{v}</b>
                  </div>
                ))}
              </div>
            </Panel>
            {[
              [
                "Calls by department",
                d.departments.map((x) => [
                  me.departments.find((y) => x.departmentId === y.id)?.name,
                  x._count,
                ]),
              ],
              [
                "Enquiries by course",
                d.courses.map((x) => [x.course, x._count]),
              ],
              [
                "Enquiries by counsellor",
                d.counsellors.map((x) => [employee(x.employeeId), x._count]),
              ],
              [
                "Calls by hour (IST)",
                d.hours.map((x) => [x.hour + ":00", x.total]),
              ],
            ].map(([title, items]) => (
              <Panel key={String(title)} title={String(title)}>
                <div className="pad">
                  {items.map(([k, v]) => (
                    <div className="line" key={k}>
                      {k}
                      <b>{v}</b>
                    </div>
                  ))}
                </div>
              </Panel>
            ))}
          </>
        )}
      </div>
    </>
  );
}
