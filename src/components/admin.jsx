import {
  Plus,
  Phone,
  AudioLines,
  Sparkles,
  Download,
  RefreshCw,
} from "lucide-react";
import { pretty } from "./core.js";
import {
  useApp,
  useSave,
  useData,
  Panel,
  PageTitle,
  Load,
  Avatar,
  Badge,
  date,
} from "./shared.jsx";

export function Exports() {
  const { data, error } = useData("notifications", 5000),
    save = useSave();
  if (!data) return <Load error={error} />;
  return (
    <Panel title="Recent exports">
      <div className="pad">
        {data.exports.map((x) => (
          <div key={x.id} className="line">
            <div>
              {pretty(x.resource)} · {x.exportJob?.format.toUpperCase()}
              <small>
                {date(x.createdAt)} · {x.error || x.progress + "%"}
              </small>
            </div>
            <Badge s={x.status} />
            {x.status === "COMPLETED" ? (
              <a className="link" href={"/api/exports/" + x.id + "/download"}>
                <Download />
                Download
              </a>
            ) : (
              ["QUEUED", "RETRYING"].includes(x.status) && (
                <button onClick={() => save("jobs/" + x.id + "/cancel")}>
                  Cancel
                </button>
              )
            )}
          </div>
        ))}
        {!data.exports.length && (
          <p>
            Exports from calls, leads and analytics appear here for 24 hours.
          </p>
        )}
      </div>
    </Panel>
  );
}

function Team() {
  const { data, error } = useData("team"),
    { me, open } = useApp();
  return (
    <>
      <PageTitle title="Team members">
        <button className="primary" onClick={() => open({ kind: "user" })}>
          <Plus />
          Add member
        </button>
      </PageTitle>
      {!data ? (
        <Load error={error} />
      ) : (
        <div className="panel scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Member",
                  "Role",
                  "Department",
                  "Extension",
                  "Calls / leads / tasks",
                  "Status",
                  "",
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((x) => (
                <tr key={x.id}>
                  <td>
                    <div className="row">
                      <Avatar name={x.name} />
                      <div>
                        {x.name}
                        <small>{x.email}</small>
                      </div>
                    </div>
                  </td>
                  <td>{pretty(x.userRole?.role.name || "")}</td>
                  <td>
                    {me.departments.find((y) => y.id === x.departmentId)?.name}
                  </td>
                  <td>{x.extension || "–"}</td>
                  <td>
                    {x._count.calls} / {x._count.leads} / {x._count.followUps}
                  </td>
                  <td>
                    <Badge s={x.active ? "Active" : "Inactive"} />
                  </td>
                  <td>
                    {x.id !== me.id &&
                      (me.role === "SUPER_ADMIN" ||
                        x.userRole?.role.name !== "SUPER_ADMIN") && (
                        <button
                          className="link"
                          onClick={() => open({ kind: "user", user: x })}
                        >
                          Edit
                        </button>
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Integrations() {
  const { me } = useApp(),
    save = useSave(),
    { data: d, error } = useData("integrations", 15000);
  if (!d) return <Load error={error} />;
  const test = (id) => (
    <button
      className="btn"
      onClick={() => save("integrations/" + id + "/test")}
    >
      {id === "insights" ? "Test sample" : "Validate setup"}
    </button>
  );
  return (
    <>
      <PageTitle title="Integrations" />
      <div className="three">
        <Panel
          title={
            <>
              <Phone />
              MyOperator
            </>
          }
          action={<Badge s={me.demo ? "Demo" : "Blocked"} />}
        >
          <div className="pad stack">
            <p>
              {me.demo
                ? "Hourly mock reconciliation"
                : "SUV account mapping required"}{" "}
              · Webhooks disabled
            </p>
            <div>
              Last success ·{" "}
              {d.config?.lastSuccess ? date(d.config.lastSuccess) : "None"}
            </div>
            <div>
              Last failure ·{" "}
              {d.config?.lastFailure ? date(d.config.lastFailure) : "None"}
            </div>
            <details>
              <summary>Setup checklist</summary>
              <p>
                Confirm SUV account, authentication, call status samples,
                pagination, recording access and expiry, employee mapping, rate
                limits, webhook verification and sandbox access.
              </p>
            </details>
            <div className="actions">
              {test("myoperator")}
              {me.demo && (
                <button
                  className="primary"
                  onClick={() => save("calls/sync", {}, "POST", "Sync queued")}
                >
                  <RefreshCw />
                  Sync now
                </button>
              )}
            </div>
          </div>
        </Panel>
        <Panel
          title={
            <>
              <AudioLines />
              Sarvam AI
            </>
          }
          action={
            <Badge
              s={me.demo ? "Demo" : d.sarvam ? "Key set" : "Missing key"}
            />
          }
        >
          <div className="pad stack">
            <p>
              {me.demo ? "Fixture v1" : "saaras:v4"} · {me.settings.language} ·{" "}
              {me.settings.auto ? "Automatic" : "Manual"}
            </p>
            <div>
              Daily cap {me.settings.daily} · Monthly cap {me.settings.monthly}
            </div>
            {d.transcripts.map((x) => (
              <div key={x.status}>
                {pretty(x.status)} · {x._count}
              </div>
            ))}
            {test("sarvam")}
          </div>
        </Panel>
        <Panel
          title={
            <>
              <Sparkles />
              AI insights
            </>
          }
          action={<Badge s={me.demo ? "Demo" : "Disabled"} />}
        >
          <div className="pad stack">
            <p>
              {me.demo ? "Fixture v1 · Prompt 1" : "No provider configured"}
            </p>
            <div>
              {me.settings.autoInsight
                ? "Automatic after transcription"
                : "Manual only"}
            </div>
            {me.demo && test("insights")}
          </div>
        </Panel>
      </div>
      <Panel title="Processing log">
        <div className="pad actions">
          {d.jobsByStatus.map((x) => (
            <span key={x.kind + x.status}>
              {x.kind} · {pretty(x.status)} {x._count}
            </span>
          ))}
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Timestamp",
                  "Job",
                  "Operation",
                  "Status",
                  "Attempts",
                  "Duration",
                  "Details",
                  "",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.jobs.map((j) => (
                <tr key={j.id}>
                  <td>{date(j.createdAt)}</td>
                  <td title={j.id}>{j.id.slice(0, 8)}</td>
                  <td>{j.kind}</td>
                  <td>
                    <Badge s={j.status} />
                  </td>
                  <td>{j.attempts}</td>
                  <td>
                    {j.finishedAt && j.lockedAt
                      ? Math.round(
                          (Date.parse(j.finishedAt) - Date.parse(j.lockedAt)) /
                            1000,
                        ) + "s"
                      : "–"}
                  </td>
                  <td>{j.error || ""}</td>
                  <td>
                    {j.status === "FAILED" &&
                      !["Export", "Retention"].includes(j.kind) && (
                        <button
                          className="link"
                          onClick={() =>
                            save(
                              "integrations/jobs/" + j.id + "/retry",
                              {},
                              "POST",
                              "Retry queued",
                            )
                          }
                        >
                          Retry
                        </button>
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}

export function Admin({ page }) {
  const { me, can } = useApp(),
    save = useSave();
  if (page === "team") return <Team />;
  if (page === "integrations") return <Integrations />;
  if (page === "exports")
    return can("reports.export") ? (
      <>
        <PageTitle title="Exports" />
        <Exports />
      </>
    ) : (
      <p>Access denied</p>
    );
  if (page === "profile")
    return (
      <>
        <PageTitle title="User profile" />
        <Panel title={me.name}>
          <div className="pad stack">
            <p>
              {me.email} · {pretty(me.role)}
            </p>
            <label className="check">
              <input
                type="checkbox"
                checked={me.notify}
                onChange={(e) =>
                  save("profile", { notify: e.target.checked }, "PATCH")
                }
              />
              In-app callback reminders
            </label>
            <h2>Permissions</h2>
            <p>{me.permissions.join(" · ")}</p>
          </div>
        </Panel>
      </>
    );
  return (
    <>
      <PageTitle title="Help & support" />
      <Panel title="Using Campusline">
        <div className="pad stack">
          <h3>Find a conversation</h3>
          <p>
            Press Ctrl or ⌘ + K. Use Call History to narrow by department,
            recording or direction. Select a caller to review notes, audio and
            available transcripts.
          </p>
          <h3>Follow up</h3>
          <p>
            Open a call and link a matching lead before creating a new enquiry.
            Schedule callbacks in IST. Review reminders from the bell menu.
          </p>
          <h3>Privacy</h3>
          <p>
            {me.settings.notice} Keep downloaded files in approved private
            storage. Contact your institution administrator for access changes,
            data requests or failed synchronization.
          </p>
          {me.demo && (
            <p>
              Demo Mode uses synthetic records and one shared test clip. No
              provider requests are sent.
            </p>
          )}
        </div>
      </Panel>
    </>
  );
}
