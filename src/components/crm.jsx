import {
  addMonths,
  format,
  eachDayOfInterval,
  startOfWeek,
  endOfWeek,
  endOfMonth,
} from "date-fns";
import { useState } from "react";
import { Plus, CalendarPlus, Download, Check, Pencil } from "lucide-react";
import { Link, useNavigate } from "../router.jsx";
import { day, stages, intents, pretty, roles } from "./core.js";
import {
  useApp,
  useData,
  useDelay,
  useSave,
  Form,
  Field,
  Select,
  PageTitle,
  Pages,
  Avatar,
  useFilters,
  Load,
  Badge,
  Panel,
  date,
  local,
} from "./shared.jsx";

export function Editor({ pop: p }) {
  const { me, open, can } = useApp(),
    save = useSave(),
    { lead: l, task: t, call: c, user: u } = p;
  const [phone, set] = useState(""),
    q = useDelay(phone);
  const hits = useData(q.length > 5 ? "leads?q=" + encodeURIComponent(q) : "").data;
  const owner = (id) => (
    <Field
      label="Assigned to"
      k="employeeId"
      list={me.users}
      value={id || me.id}
    />
  );
  if (p.kind === "export")
    return (
      <Form
        label="Queue export"
        submit={async (v) => {
          if (
            await save(
              "exports",
              { ...v, source: p.source, filters: p.filters, ids: p.ids },
              "POST",
              "Queued in Exports",
            )
          )
            open(null);
        }}
      >
        <p>
          {p.ids?.length
            ? p.ids.length + " selected records"
            : "All matching records"}{" "}
          · Results expire after 24 hours.
        </p>
        <Field label="Format" k="format" list={["csv", "xlsx"]} />
      </Form>
    );
  if (p.kind === "user")
    return (
      <Form
        label={u ? "Update account" : "Create account"}
        submit={async (v) => {
          if (
            await save("team" + (u ? "/" + u.id : ""), {
              ...v,
              active: v.active === "yes",
            })
          )
            open(null);
        }}
      >
        <Field k="name" label="Full name" required value={u?.name} />
        <Field
          k="email"
          label="Work email"
          type="email"
          required
          value={u?.email}
        />
        <Field
          k="departmentId"
          label="Department"
          list={me.departments}
          value={u?.departmentId}
        />
        <Field k="extension" label="Extension" value={u?.extension} />
        <Field
          k="role"
          label="Role"
          list={roles.filter(
            (r) => r !== "SUPER_ADMIN" || me.role === "SUPER_ADMIN",
          )}
          value={u?.userRole?.role.name || "STAFF"}
        />
        <Field
          k="active"
          label="Active"
          list={["yes", "no"]}
          value={u && !u.active ? "no" : "yes"}
        />
        <Field
          label={
            u ? "New password (optional)" : "Initial password · 12+ characters"
          }
          k="password"
          type="password"
          required={!u}
        />
        <small>Account changes sign this user out of existing sessions.</small>
      </Form>
    );
  if (p.kind === "task")
    return (
      <Form
        label={t ? "Save follow-up" : "Schedule follow-up"}
        submit={async (v) => {
          if (
            await save(
              "follow-ups" + (t ? "/" + t.id : ""),
              { ...v, callId: c?.id, leadId: l?.id, due: v.due + ":00+05:30" },
              t ? "PATCH" : "POST",
            )
          )
            open(null);
        }}
      >
        {t || c || l ? (
          <strong>{(t || c || l)?.contact.name}</strong>
        ) : (
          <div className="two">
            <Field label="Contact name" k="name" required />
            <Field k="phone" label="Phone" required />
          </div>
        )}
        <Field
          k="title"
          label="Title"
          required
          value={t?.title || "Admissions callback"}
        />
        <Field
          k="due"
          label="Due date and time · IST"
          required
          type="datetime-local"
          value={local(t?.due || new Date(Date.now() + 3600000).toISOString())}
        />
        <div className="two">
          {owner(t?.employeeId || c?.employeeId || l?.employeeId)}
          <Field
            label="Priority"
            k="priority"
            list={["Normal", "High", "Low"]}
            value={t?.priority}
          />
        </div>
        {t && (
          <Field
            label="Status"
            k="status"
            list={["Pending", "Completed", "Cancelled"]}
            value={t.status}
          />
        )}
        <Field
          label="Description"
          k="description"
          type="area"
          value={t?.description}
        />
        <Field label="Notes" k="notes" type="area" value={t?.notes} />
      </Form>
    );
  const locked = !!l && !can("leads.assign");
  return (
    <Form
      label="Save call details"
      submit={async (v) => {
        if (
          await save(
            "leads" + (l ? "/" + l.id : ""),
            { ...v, callId: c?.id },
            l ? "PATCH" : "POST",
          )
        )
          open(null);
      }}
    >
      <div className="two">
        <Field
          k="name"
          label="Contact name"
          required
          value={(c || l)?.contact.name}
          locked={locked || !!c}
        />
        <label>
          Phone
          <input
            name="phone"
            required
            type="tel"
            readOnly={!!(c || l)}
            defaultValue={(c || l)?.contact.phone}
            onChange={(e) => set(e.target.value)}
          />
        </label>
      </div>
      {hits?.items.map((x) => (
        <Link key={x.id} className="link" href={"/leads/" + x.id}>
          Possible match · {x.contact.name}
        </Link>
      ))}
      {!c && (
        <div className="two">
          <Field
            k="email"
            label="Email"
            type="email"
            value={l?.contact.email}
            locked={locked}
          />
          <Field
            k="guardian"
            label="Parent or guardian"
            value={l?.contact.guardian}
            locked={locked}
          />
        </div>
      )}
      <label>
        Interested course
        <input name="course" required list="courses" defaultValue={l?.course} />
        <datalist id="courses">
          {me.settings.courses.split(",").map((x) => (
            <option key={x} value={x.trim()} />
          ))}
        </datalist>
      </label>
      <div className="two">
        <Field
          k="source"
          label="Call channel"
          required
          list={["Phone call", "Web call"]}
          value={l?.source === "Web call" ? "Web call" : "Phone call"}
        />
        {owner(l?.employeeId || c?.employeeId)}
      </div>
      <div className="two">
        <Field k="status" label="Call status" list={stages} value={l?.status} />
        <Field
          k="intent"
          label="Caller intent"
          list={intents}
          value={l?.intent}
        />
      </div>
    </Form>
  );
}

function LeadView({ id }) {
  const { open, can } = useApp(),
    save = useSave(),
    navigate = useNavigate(),
    [query, set] = useState(""),
    s = useDelay(query);
  const { data: l, error } = useData("leads/" + id);
  const hits = useData(s.length >= 3 ? "leads?q=" + encodeURIComponent(s) : "").data;
  const [note, reset] = useState(0);
  if (!l) return <Load error={error} />;
  return (
    <>
      <PageTitle title={l.contact.name}>
        {can("leads.write") && (
          <button
            className="btn"
            onClick={() => open({ kind: "lead", lead: l })}
          >
            <Pencil />
            Edit lead
          </button>
        )}
        <button
          className="primary"
          onClick={() => open({ kind: "task", lead: l })}
        >
          <CalendarPlus />
          Schedule follow-up
        </button>
      </PageTitle>
      <div className="detailGrid">
        <div className="stack">
          <Panel title="Enquiry details" action={<Badge s={l.status} />}>
            <div className="pad">
              {Object.entries({
                Phone: l.contact.phone,
                Email: l.contact.email,
                Guardian: l.contact.guardian,
                Course: l.course,
                Source: l.source,
                Counsellor: l.employee.name,
                Intent: pretty(l.intent),
                Created: date(l.createdAt),
              }).map(([k, v]) => (
                <div key={k} className="line">
                  {k}
                  <strong>{v || "–"}</strong>
                </div>
              ))}
            </div>
          </Panel>
          <Panel title="Call history">
            <div className="pad">
              {l.calls.map((c) => (
                <button
                  className="line"
                  key={c.id}
                  onClick={() => open({ kind: "call", id: c.id })}
                >
                  <div>
                    {date(c.startedAt)} · {c.direction}
                    <small>
                      {c.employee.name} · Recording {c.recordingStatus} ·
                      Transcript {pretty(c.transcriptionStatus)}
                    </small>
                  </div>
                  <Badge s={c.status} />
                </button>
              ))}
              {!l.calls.length && <p>No calls recorded</p>}
            </div>
          </Panel>
          {can("leads.assign") && (
            <Panel title="Merge duplicate">
              <div className="pad stack">
                <p>
                  The other lead will keep its profile and receive this lead’s
                  notes, linked calls and follow-ups.
                </p>
                <input
                  aria-label="Find target lead"
                  placeholder="Search by name or phone"
                  value={query}
                  onChange={(e) => set(e.target.value)}
                />
                {hits?.items
                  .filter((x) => x.id !== id)
                  .map((x) => (
                    <button
                      key={x.id}
                      className="btn"
                      onClick={async () => {
                        if (
                          confirm(
                            "Merge into " +
                              x.contact.name +
                              "? This cannot be undone.",
                          ) &&
                          (await save("leads/" + id + "/merge", {
                            target: x.id,
                            confirm: true,
                          }))
                        )
                          navigate("/leads/" + x.id);
                      }}
                    >
                      Merge into {x.contact.name} · {x.contact.phone}
                    </button>
                  ))}
              </div>
            </Panel>
          )}
        </div>
        <div className="stack">
          <Panel title="Follow-ups">
            <div className="pad">
              {l.followUps.map((x) => (
                <Link href={"/follow-ups/" + x.id} key={x.id} className="line">
                  <div>
                    {x.title}
                    <small>{date(x.due)}</small>
                  </div>
                  <Badge s={x.status} />
                </Link>
              ))}
              {!l.followUps.length && <p>No follow-ups yet</p>}
            </div>
          </Panel>
          <Panel title="Notes">
            {can("leads.write") && (
              <Form
                key={note}
                submit={async (v) => {
                  if (await save("leads/" + id + "/notes", v)) reset(note + 1);
                }}
                label="Add note"
              >
                <Field k="text" label="Staff note" required type="area" />
              </Form>
            )}
            <div className="pad">
              {l.leadNotes.map((n) => (
                <article key={n.id}>
                  {n.text}
                  <small>
                    {n.user.name} · {date(n.createdAt)}
                  </small>
                </article>
              ))}
            </div>
          </Panel>
          <Panel title="Activity timeline">
            <div className="pad">
              {l.events.map((n) => (
                <div key={n.id} className="line">
                  {n.action}
                  <small>{date(n.createdAt)}</small>
                </div>
              ))}
              <div className="line">
                Enquiry created<small>{date(l.createdAt)}</small>
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}

function TaskView({ id }) {
  const { data: t, error } = useData("follow-ups/" + id),
    save = useSave(),
    { open } = useApp();
  if (!t) return <Load error={error} />;
  return (
    <>
      <PageTitle title={t.title}>
        <Select
          title=""
          value={t.status}
          list={["Pending", "Completed", "Cancelled"]}
          set={(status) =>
            save(
              "follow-ups/" + id + "/status",
              { status },
              "PATCH",
              "Status updated to " + status,
            )
          }
        />
        <button
          className="btn"
          onClick={() => open({ kind: "task", task: t })}
        >
          Edit
        </button>
        {t.status === "Pending" && (
          <button
            className="primary"
            onClick={() => save("follow-ups/" + id + "/complete")}
          >
            <Check />
            Mark completed
          </button>
        )}
      </PageTitle>
      <Panel title={t.contact.name} action={<Badge s={t.status} />}>
        <div className="pad stack">
          <p>
            {t.contact.phone} · {t.employee.name} · {t.priority} priority
          </p>
          <b>Due {date(t.due)} IST</b>
          <article>{t.description}</article>
          <p>{t.notes}</p>
          {t.completedAt && <p>Completed {date(t.completedAt)}</p>}
          {t.callId && (
            <Link className="link" href={"/calls/" + t.callId}>
              Linked call
            </Link>
          )}
          {t.leadId && (
            <Link className="link" href={"/leads/" + t.leadId}>
              Linked lead
            </Link>
          )}
          {t.status === "Pending" && (
            <button
              className="btn red"
              onClick={() =>
                confirm("Cancel this follow-up?") &&
                save("follow-ups/" + id, {}, "DELETE")
              }
            >
              Cancel follow-up
            </button>
          )}
        </div>
      </Panel>
    </>
  );
}

export function CRM({ leads, id }) {
  return id ? (
    leads ? (
      <LeadView id={id} />
    ) : (
      <TaskView id={id} />
    )
  ) : (
    <Directory leads={leads} />
  );
}

function Month({ tasks, month, change, locked }) {
  const first = new Date(month + "-01T12:00:00");
  const days = eachDayOfInterval({
    start: startOfWeek(first, { weekStartsOn: 1 }),
    end: endOfWeek(endOfMonth(first), { weekStartsOn: 1 }),
  });
  return (
    <div className="pad">
      <div className="boxHead">
        <button
          disabled={locked}
          className="btn"
          onClick={() => change(format(addMonths(first, -1), "yyyy-MM"))}
        >
          Previous
        </button>
        <strong>{format(first, "MMMM yyyy")}</strong>
        <button
          disabled={locked}
          className="btn"
          onClick={() => change(format(addMonths(first, 1), "yyyy-MM"))}
        >
          Next
        </button>
      </div>
      <div className="scroll">
        <div className="month">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <b key={d}>{d}</b>
          ))}
          {days.map((d) => {
            const key = format(d, "yyyy-MM-dd");
            return (
              <div
                key={key}
                className={
                  key === day()
                    ? "todayCell"
                    : !key.startsWith(month)
                      ? "tinted"
                      : ""
                }
              >
                <small>{format(d, "d")}</small>
                {tasks
                  .filter((t) => day(new Date(t.due)) === key)
                  .map((t) => (
                    <Link
                      key={t.id}
                      title={t.title}
                      href={"/follow-ups/" + t.id}
                    >
                      {date(t.due, true)}
                      <br />
                      {t.contact.name}
                    </Link>
                  ))}
              </div>
            );
          })}
        </div>
      </div>
      <small>
        India Standard Time · Showing the current page of matching callbacks
      </small>
    </div>
  );
}

function Directory({ leads }) {
  const f = useFilters(),
    { q, change, str } = f,
    { me, can, open } = useApp(),
    save = useSave();
  const l = useData(leads ? "leads?" + str : ""),
    t = useData(!leads ? "follow-ups?" + str : "");
  const res = leads ? l : t;
  const filters = (k, title, list) => (
    <Select title={title} list={list} value={q[k]} set={(s) => change(k, s)} />
  );
  return (
    <>
      <PageTitle title={leads ? "Enquiries & leads" : "Follow-ups"}>
        {leads && can("reports.export") && (
          <button
            className="btn"
            onClick={() =>
              open({ kind: "export", source: "leads", filters: q })
            }
          >
            <Download />
            Export
          </button>
        )}
        {(!leads || can("leads.write")) && (
          <button
            className="primary"
            onClick={() => open({ kind: leads ? "lead" : "task" })}
          >
            <Plus />
            {leads ? "New enquiry" : "Schedule follow-up"}
          </button>
        )}
      </PageTitle>
      {!leads && (
        <div className="tabs">
          {[
            "All",
            "Today",
            "Upcoming",
            "Overdue",
            "Completed",
            "Cancelled",
          ].map((v) => (
            <button
              key={v}
              className={(q.view || "All") === v ? "selected" : ""}
              onClick={() => change("view", v)}
            >
              {v}
            </button>
          ))}
        </div>
      )}
      <section className="panel">
        <div className="filters">
          <input
            type="search"
            placeholder="Name or phone"
            aria-label="Search contacts"
            value={q.q || ""}
            onChange={(e) => change("q", e.target.value)}
          />
          <Select
            title="All employees"
            list={me.users}
            value={q.employee}
            set={(s) => change("employee", s)}
          />
          {leads ? (
            <>
              {filters("status", "All statuses", stages)}
              <input
                placeholder="Course"
                aria-label="Course"
                list="course-filter"
                value={q.course || ""}
                onChange={(e) => change("course", e.target.value)}
              />
              <datalist id="course-filter">
                {me.settings.courses.split(",").map((x) => (
                  <option key={x}>{x.trim()}</option>
                ))}
              </datalist>
              <input
                placeholder="Source"
                aria-label="Source"
                value={q.source || ""}
                onChange={(e) => change("source", e.target.value)}
              />
            </>
          ) : (
            <>
              {filters("priority", "All priorities", ["High", "Normal", "Low"])}
              {filters("display", "List", ["Calendar"])}
            </>
          )}
          <button className="link" onClick={() => f.set({})}>
            Reset
          </button>
        </div>
        {!res.data ? (
          <Load error={res.error} retry={res.refetch} />
        ) : (
          <>
            {!leads && q.display === "Calendar" ? (
              <Month
                tasks={t.data?.items || []}
                month={
                  q.view === "Today"
                    ? day().slice(0, 7)
                    : q.month || day().slice(0, 7)
                }
                change={(m) => change("month", m)}
                locked={q.view === "Today"}
              />
            ) : (
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      {(leads
                        ? [
                            "Contact",
                            "Course / source",
                            "Status",
                            "Counsellor",
                            "Last contact",
                            "Next follow-up",
                            "Created",
                          ]
                        : [
                            "Contact",
                            "Task",
                            "Assigned to",
                            "Priority",
                            "Due · IST",
                            "Status",
                            "Actions",
                          ]
                      ).map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {l.data?.items.map((x) => (
                      <tr key={x.id}>
                        <td>
                          <Link className="row" href={"/leads/" + x.id}>
                            <Avatar name={x.contact.name} />
                            <span>
                              {x.contact.name}
                              <small>
                                {x.contact.phone} {x.contact.email}
                              </small>
                            </span>
                          </Link>
                        </td>
                        <td>
                          {x.course}
                          <small>{x.source}</small>
                        </td>
                        <td>
                          <Badge s={x.status} />
                          <small>{pretty(x.intent)}</small>
                        </td>
                        <td>{x.employee.name}</td>
                        <td>{x.calls[0] ? date(x.calls[0].startedAt) : "–"}</td>
                        <td>
                          {x.followUps[0] ? date(x.followUps[0].due) : "–"}
                        </td>
                        <td>{date(x.createdAt)}</td>
                      </tr>
                    ))}
                    {t.data?.items.map((x) => (
                      <tr key={x.id}>
                        <td>
                          <Link href={"/follow-ups/" + x.id}>
                            {x.contact.name}
                            <small>{x.contact.phone}</small>
                          </Link>
                        </td>
                        <td>{x.title}</td>
                        <td>{x.employee.name}</td>
                        <td>
                          <Badge s={x.priority} />
                        </td>
                        <td>{date(x.due)}</td>
                        <td>
                          <Badge
                            s={
                              x.status === "Pending" &&
                              +new Date(x.due) < Date.now()
                                ? "Overdue"
                                : x.status
                            }
                          />
                        </td>
                        <td>
                          <div className="actions">
                            <Select
                              title=""
                              value={x.status}
                              list={["Pending", "Completed", "Cancelled"]}
                              set={(status) =>
                                save(
                                  "follow-ups/" + x.id + "/status",
                                  { status },
                                  "PATCH",
                                  "Status updated to " + status,
                                )
                              }
                            />
                            <button
                              title="Edit"
                              onClick={() => open({ kind: "task", task: x })}
                            >
                              <Pencil />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!res.data.total && (
              <p className="empty">No records match your filters</p>
            )}
            <Pages total={res.data.total} f={f} />
          </>
        )}
      </section>
    </>
  );
}
