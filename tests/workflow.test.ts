import { beforeEach, describe, expect, it } from "vitest";
import { listDocs, queueFor, versionsOf, myRevs } from "@/server/queries";
import { approve, createDraft, deleteDiscarded, discard, proposeUpdate, reject, reportProblem, requestChanges, runTimers, saveDraft, setAuthor, submit, withdraw } from "@/server/workflow";
import { removePerson, setAccess } from "@/server/people";
import { makeOrg } from "@/lib/org";
import { loadDirectory } from "@/server/queries";
import { BODY, MONDAY, later, library, type Lib } from "./helpers";

let L: Lib;
beforeEach(async () => { L = await library(); });
const live = async () => (await listDocs(L.db)).map((d) => `${d.slug}@${d.version}`);

describe("who approves", () => {
  it("sends an employee's SOP to their own line manager, whichever department it's filed under", async () => {
    const id = await L.as("ann", (w) => createDraft(w, { source: "blank", title: "Code review", html: BODY, deptId: "des" }));
    expect(await L.as("ann", (w) => submit(w, id))).toMatchObject({ state: "pending-lm", approverId: "lead", deptId: "des", homeDeptId: "dev" });
  });
  it("sends a line manager's, an Admin's and a leaderless department's SOPs to the CEO", async () => {
    expect(await L.send("lead", "Hotfix process")).toMatchObject({ state: "pending-final", approverId: "siam", reason: "author-is-lead" });
    expect(await L.send("zoe", "Design handoff")).toMatchObject({ state: "pending-final", approverId: "siam", reason: "no-lead" });
    await L.as("siam", (w) => setAccess(w, "bob", "dev", "admin"));
    expect(await L.send("bob", "Petty cash rules")).toMatchObject({ state: "pending-final", reason: "author-is-admin" });
  });
  it("publishes the CEO's SOP directly", async () => {
    expect(await L.send("siam", "Quarterly review")).toMatchObject({ state: "published", version: "1.0", slug: "quarterly-review" });
  });
  it("never lets anyone approve their own SOP, or one that isn't with them", async () => {
    const r = await L.send("ann", "Code review");
    for (const who of ["ann", "bob", "zoe", "siam"]) await expect(L.as(who, (w) => approve(w, r.id))).rejects.toThrow("You can't decide");
  });
});

describe("a new SOP", () => {
  it("goes live as 1.0 when approved, and tells the author", async () => {
    const r = await L.send("ann", "Code review");
    expect(await L.notes("lead")).toEqual(["New SOP waiting for your approval"]);
    expect(await live()).toEqual([]);
    expect(await L.as("lead", (w) => approve(w, r.id, "Nice"))).toMatchObject({ state: "published", version: "1.0" });
    expect(await live()).toEqual(["code-review@1.0"]);
    expect((await L.notes("ann"))[0]).toBe("Your SOP is published");
    await expect(L.as("lead", (w) => approve(w, r.id))).rejects.toThrow("already been decided");
  });
  it("comes back for changes, and can only be sent again once something changed", async () => {
    const r = await L.send("ann", "Code review");
    await expect(L.as("lead", (w) => requestChanges(w, r.id, "short"))).rejects.toThrow("at least 10 characters");
    await L.as("lead", (w) => requestChanges(w, r.id, "Please add who reviews."));
    expect(await L.rev(r.id)).toMatchObject({ state: "changes", decision: { by: "lead", comment: "Please add who reviews." } });
    await expect(L.as("ann", (w) => submit(w, r.id, "Done"))).rejects.toThrow("haven't changed anything since Dev Lead");
    await L.save("ann", r.id, { html: BODY + "<p>The line manager reviews it.</p>" });
    await expect(L.as("ann", (w) => submit(w, r.id))).rejects.toThrow("Say what you changed");
    expect(await L.as("ann", (w) => submit(w, r.id, "Added the reviewer"))).toMatchObject({ state: "pending-lm", approverId: "lead", decision: null });
    expect(await L.notes("lead")).toContain("Sent again after changes");
  });
  it("can be rejected, withdrawn and discarded by the right people only", async () => {
    const a = await L.send("ann", "First SOP"), b = await L.send("ann", "Second SOP");
    await L.as("lead", (w) => reject(w, a.id, "We already have this one."));
    expect((await L.rev(a.id)).state).toBe("rejected");
    await expect(L.as("bob", (w) => withdraw(w, b.id))).rejects.toThrow("Only the author");
    await L.as("ann", (w) => withdraw(w, b.id));
    expect((await L.rev(b.id)).state).toBe("draft");
    await L.as("ann", (w) => discard(w, b.id));
    expect((await L.rev(b.id)).state).toBe("discarded");
  });
  it("is checked on the server before it's sent", async () => {
    const empty = await L.as("ann", (w) => createDraft(w, { source: "blank", title: "Empty one" }));
    await expect(L.as("ann", (w) => submit(w, empty))).rejects.toThrow("The SOP is empty.");
    const secret = await L.as("ann", (w) => createDraft(w, { source: "blank", title: "Server access", html: "<h2>Purpose</h2><p>Password: hunter2hunter2</p>" }));
    await expect(L.as("ann", (w) => submit(w, secret))).rejects.toThrow("password or key");
    await L.send("ann", "Code Review");
    const dup = await L.as("bob", (w) => createDraft(w, { source: "blank", title: "code  review", html: BODY }));
    await expect(L.as("bob", (w) => submit(w, dup))).rejects.toThrow("already in review");
  });
  it("gives two SOPs with similar titles their own address", async () => {
    await L.send("siam", "Leave & Handover");
    await L.send("siam", "Leave and Handover (Remote)");
    await L.send("siam", "Leave/Handover?");
    expect(await live()).toEqual(expect.arrayContaining(["leave-and-handover@1.0", "leave-handover@1.0"]));
  });
});

it("keeps the address of a file from the old library", async () => {
  const add = async (fileName: string, title: string) => { const id = await L.as("siam", (w) => createDraft(w, { source: "upload", title, html: BODY, fileName })); return (await L.as("siam", (w) => submit(w, id))).slug; };
  expect(await add("payroll-processing.md", "Payroll Processing SOP")).toBe("payroll-processing");
  expect(await add("My Notes.md", "Meeting Notes Guide")).toBe("meeting-notes-guide");
  expect(await add("payroll-processing.md", "Payroll Processing for Interns")).toBe("payroll-processing-2");
});

describe("an update", () => {
  beforeEach(async () => { await L.send("siam", "Office hours"); await L.db.execute("update revisions set department_id = 'dev'"); });
  it("is for the owning department and the CEO, one at a time, and adds 0.1", async () => {
    await expect(L.as("zoe", (w) => proposeUpdate(w, "office-hours"))).rejects.toThrow("Only people in the department");
    const { id } = await L.as("ann", (w) => proposeUpdate(w, "office-hours"));
    await L.save("ann", id, { html: BODY + "<p>Lunch is at one.</p>", summary: "Adds the lunch break." });
    expect(await L.as("bob", (w) => proposeUpdate(w, "office-hours"))).toMatchObject({ blocked: { authorId: "ann" } });
    expect(await live()).toEqual(["office-hours@1.0"]);
    await L.as("ann", (w) => submit(w, id));
    await L.as("lead", (w) => approve(w, id));
    expect(await live()).toEqual(["office-hours@1.1"]);
    expect((await versionsOf(L.db, "office-hours")).map((v) => [v.version, v.state, v.authorId, v.ownerId])).toEqual([["1.1", "published", "ann", "siam"], ["1.0", "superseded", "siam", "siam"]]);
  });
  it("needs a change and a note", async () => {
    const { id } = await L.as("ann", (w) => proposeUpdate(w, "office-hours"));
    await L.save("ann", id, { summary: "Changes nothing at all." });
    await expect(L.as("ann", (w) => submit(w, id))).rejects.toThrow("Nothing has changed yet.");
    await L.save("ann", id, { html: BODY + "<p>More.</p>", summary: "" });
    await expect(L.as("ann", (w) => submit(w, id))).rejects.toThrow("Say what changed");
  });
  it("doesn't hold the SOP while it's unchanged", async () => {
    const a = await L.as("ann", (w) => proposeUpdate(w, "office-hours"));
    expect(await myRevs(L.db, "ann")).toEqual([]);
    expect((await listDocs(L.db, "ann"))[0].open).toBeNull();
    const b = await L.as("bob", (w) => proposeUpdate(w, "office-hours"));
    expect(b.blocked).toBeUndefined();
    expect(b.id).not.toBe(a.id);
    await expect(L.save("bob", b.id, { summary: "Mine now, thanks." })).resolves.toEqual({ rv: 2 });
    expect((await listDocs(L.db, "bob"))[0].open).toMatchObject({ id: b.id });
    expect((await listDocs(L.db, "ann"))[0].open).toBeNull();
    await expect(saveDraft(L.db, "ann", a.id, { title: "Too late" }, 1)).rejects.toThrow("isn't there any more");
  });
  it("can be deleted by its author once it's discarded, and only then", async () => {
    const live = await L.send("siam", "Holiday list"), sent = await L.send("ann", "Ann's SOP");
    await runTimers(L.db, later(4));
    expect(await L.notes("siam")).toContain("Waiting more than 3 working days");
    for (const [who, id] of [["siam", live.id], ["ann", sent.id]]) await expect(L.as(who, (w) => deleteDiscarded(w, id))).rejects.toThrow("Only a discarded SOP");
    await L.as("ann", (w) => withdraw(w, sent.id));
    await expect(L.as("ann", (w) => deleteDiscarded(w, sent.id))).rejects.toThrow("Only a discarded SOP");
    await L.as("ann", (w) => discard(w, sent.id));
    for (const who of ["bob", "lead", "siam"]) await expect(L.as(who, (w) => deleteDiscarded(w, sent.id))).rejects.toThrow("Only the author");
    await L.as("ann", (w) => deleteDiscarded(w, sent.id));
    expect(await L.rev(sent.id)).toBeNull();
    // Only the notice that doesn't open the SOP is left.
    expect([await L.notes("lead"), await L.notes("siam")]).toEqual([["Withdrawn"], []]);
    expect((await L.rev(live.id)).state).toBe("published");
    await expect(L.as("ann", (w) => deleteDiscarded(w, sent.id))).rejects.toThrow();
    // A discarded update leaves the published SOP alone.
    await L.db.execute("update revisions set department_id = 'dev'");
    const { id } = await L.as("ann", (w) => proposeUpdate(w, "holiday-list"));
    await L.save("ann", id, { html: BODY + "<p>x</p>" });
    await L.as("ann", (w) => discard(w, id));
    await L.as("ann", (w) => deleteDiscarded(w, id));
    expect((await L.rev(live.id)).state).toBe("published");
  });
  it("can be opened again after discarding it unchanged", async () => {
    const a = await L.as("ann", (w) => proposeUpdate(w, "office-hours"));
    await L.as("ann", (w) => discard(w, a.id));
    const b = await L.as("ann", (w) => proposeUpdate(w, "office-hours"));
    expect((await L.rev(b.id)).state).toBe("draft");
  });
  it("is for people in the department on the day it's sent, too", async () => {
    const { id } = await L.as("ann", (w) => proposeUpdate(w, "office-hours"));
    await L.save("ann", id, { html: BODY + "<p>New.</p>", summary: "Adds a new line." });
    await L.as("siam", (w) => setAccess(w, "ann", "des", "employee"));
    await expect(L.as("ann", (w) => submit(w, id))).rejects.toThrow("not in the department");
    expect((await L.as("bob", (w) => proposeUpdate(w, "office-hours"))).blocked).toBeUndefined();
  });
  it("counts past 1.9", async () => {
    for (let i = 1; i <= 10; i++) {
      const { id } = await L.as("siam", (w) => proposeUpdate(w, "office-hours"));
      await L.save("siam", id, { html: `${BODY}<p>Round ${i}.</p>`, summary: `This is round ${i}.` });
      await L.as("siam", (w) => submit(w, id));
    }
    expect(await live()).toEqual(["office-hours@1.10"]);
    expect((await versionsOf(L.db, "office-hours")).slice(0, 3).map((v) => v.version)).toEqual(["1.10", "1.9", "1.8"]);
  });
});

describe("deciding", () => {
  it("only counts for the version on the approver's screen", async () => {
    const seen = (await L.send("ann", "Code review")).submittedAt!, id = (await myRevs(L.db, "ann"))[0].id;
    await L.as("ann", (w) => withdraw(w, id));
    await L.save("ann", id, { html: BODY + "<p>Everyone gets a 50% raise.</p>" });
    await L.as("ann", (w) => submit(w, id), later(1));
    for (const decide of [approve, requestChanges, reject]) await expect(L.as("lead", (w) => decide(w, id, "A good enough reason.", seen), later(1))).rejects.toThrow("changed this since you opened it");
    const again = (await L.rev(id)).submittedAt!;
    await L.as("lead", (w) => approve(w, id, "", again), later(1));
  });
  it("doesn't send an SOP back to someone who has left", async () => {
    const r = await L.send("ann", "Code review");
    await L.as("siam", (w) => removePerson(w, "ann"));
    await expect(L.as("lead", (w) => requestChanges(w, r.id, "Please add who reviews."))).rejects.toThrow("Ann Dev has left");
    await L.as("lead", (w) => approve(w, r.id));
  });
  it("goes to the CEO when the line manager wrote it, even under another name", async () => {
    const r = await L.send("lead", "Hotfix process");
    await L.as("siam", (w) => setAuthor(w, [r.id], "ann"));
    expect(await L.rev(r.id)).toMatchObject({ authorId: "ann", addedBy: "lead", approverId: "siam" });
    await expect(L.as("lead", (w) => approve(w, r.id))).rejects.toThrow("can't decide");
  });
});

describe("autosave", () => {
  it("takes the same save twice, and asks again when a department is gone", async () => {
    const id = await L.as("ann", (w) => createDraft(w, { source: "blank", title: "Draft" }));
    await saveDraft(L.db, "ann", id, { title: "One", html: "<p>Hi &amp; bye</p>" }, 1);
    expect(await saveDraft(L.db, "ann", id, { title: "One", html: "<p>Hi &amp; bye</p>" }, 1)).toEqual({ rv: 2 });
    await saveDraft(L.db, "ann", id, { deptId: "gone" }, 2);
    expect((await L.rev(id)).deptId).toBeNull();
  });
  it("catches a change made in another tab, and other people", async () => {
    const id = await L.as("ann", (w) => createDraft(w, { source: "blank", title: "Draft" }));
    expect(await saveDraft(L.db, "ann", id, { title: "One" }, 1)).toEqual({ rv: 2 });
    expect(await saveDraft(L.db, "ann", id, { title: "Two" }, 1)).toHaveProperty("conflict");
    expect((await L.rev(id)).title).toBe("One");
    await expect(saveDraft(L.db, "bob", id, { title: "Mine" }, 2)).rejects.toThrow("no longer the author");
  });
  it("can't change an SOP that's been sent", async () => {
    const r = await L.send("ann", "Code review");
    await expect(saveDraft(L.db, "ann", r.id, { html: "<p>Sneaky</p>" }, r.rv)).rejects.toThrow("has been sent");
  });
});

describe("waiting too long", () => {
  it("reminds after 2 working days and lets the CEO decide after 3, once each", async () => {
    const r = await L.send("ann", "Code review");
    await runTimers(L.db, later(1));
    expect(await L.notes("lead")).toHaveLength(1);
    await expect(L.as("siam", (w) => approve(w, r.id), later(2))).rejects.toThrow();
    await runTimers(L.db, later(2));
    await runTimers(L.db, later(2));
    expect(await L.notes("lead")).toEqual(["Reminder: waiting for you", "New SOP waiting for your approval"]);
    await runTimers(L.db, later(3));
    await runTimers(L.db, later(4));
    expect((await L.notes("siam")).filter((t) => t.startsWith("Waiting more than"))).toHaveLength(1);
    const done = await L.as("siam", (w) => approve(w, r.id), later(3));
    expect(done).toMatchObject({ state: "published", decision: { by: "siam", behalf: "lead" } });
    expect(await L.notes("lead")).toContain("Approved on your behalf");
  });
  it("doesn't count weekends", async () => {
    const friday = later(4), r = await L.send("ann", "Code review", friday);
    await expect(L.as("siam", (w) => approve(w, r.id), later(3, friday))).rejects.toThrow();
    await L.as("siam", (w) => approve(w, r.id), later(5, friday));
  });
});

describe("inbox", () => {
  it("settles a request once it's decided", async () => {
    const r = await L.send("ann", "Code review");
    await L.as("lead", (w) => requestChanges(w, r.id, "Please add who reviews."));
    const row = async (who: string, title: string) => (await L.db.query.notifications.findMany()).find((n) => n.personId === who && n.title === title);
    expect(await row("lead", "New SOP waiting for your approval")).toMatchObject({ done: true, read: true });
    expect(await row("ann", "Changes requested")).toMatchObject({ done: false, read: false });
    await L.save("ann", r.id, { html: BODY + "<p>Reviewer.</p>" });
    await L.as("ann", (w) => submit(w, r.id, "Added it"));
    expect(await row("ann", "Changes requested")).toMatchObject({ done: true });
  });
  it("sends a reported problem to the author, then the line manager if they left", async () => {
    const r = await L.send("ann", "Code review");
    await L.as("lead", (w) => approve(w, r.id));
    expect(await L.as("zoe", (w) => reportProblem(w, "code-review", "Step 2 is wrong"))).toEqual({ name: "Ann Dev", isAuthor: true });
    await L.as("siam", (w) => removePerson(w, "ann"));
    expect(await L.as("zoe", (w) => reportProblem(w, "code-review", "Still wrong"))).toEqual({ name: "Dev Lead", isAuthor: false });
  });
});

describe("changing the author", () => {
  it("keeps a published SOP live and moves a waiting one to the new author's approver", async () => {
    await L.send("siam", "Office hours");
    const pub = (await listDocs(L.db))[0].revId, wait = await L.send("zoe", "Hotfix process");
    await expect(L.as("ann", (w) => setAuthor(w, [pub], "ann"))).rejects.toThrow("Only the owner");
    expect(await L.as("siam", (w) => setAuthor(w, [pub, wait.id], "ann"))).toBe(2);
    expect(await L.rev(pub)).toMatchObject({ state: "published", authorId: "ann", ownerId: "ann", addedBy: "siam" });
    expect(await L.rev(wait.id)).toMatchObject({ state: "pending-lm", approverId: "lead", authorId: "ann" });
    const org = makeOrg(await loadDirectory(L.db), "2026-11-02");
    expect(await queueFor(L.db, org, "siam")).toEqual([]);
    expect(await queueFor(L.db, org, "lead")).toHaveLength(1);
  });
  it("won't give the CEO an SOP that's waiting, or touch someone else's draft", async () => {
    const wait = await L.send("ann", "Code review"), draft = await L.as("bob", (w) => createDraft(w, { source: "blank", title: "Private" }));
    await expect(L.as("siam", (w) => setAuthor(w, [wait.id], "siam"))).rejects.toThrow("is the CEO");
    await expect(L.as("siam", (w) => setAuthor(w, [draft], "ann"))).rejects.toThrow("can't change the author");
  });
});

it("keeps drafts private, and opens SOPs in review to their approvers", async () => {
  const org = makeOrg(await loadDirectory(L.db), "2026-11-02"), draft = await L.rev(await L.as("ann", (w) => createDraft(w, { source: "blank", title: "Mine" }))), sent = await L.send("ann", "Code review");
  expect(["ann", "lead", "bob", "siam"].filter((p) => org.canView(p, draft))).toEqual(["ann", "siam"]);
  expect(["ann", "lead", "bob", "siam"].filter((p) => org.canView(p, sent))).toEqual(["ann", "lead", "siam"]);
  void MONDAY;
});
