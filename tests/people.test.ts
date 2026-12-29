import { beforeEach, describe, expect, it } from "vitest";
import { addDept, cancelInvite, changeInvite, invite, personForSignIn, removeDept, removePerson, renameDept, saveStyles, setAccess } from "@/server/people";
import { authorRows, listDocs, listInvites, loadDirectory, loadStyles } from "@/server/queries";
import { approve, createDraft, proposeUpdate, setAuthor, submit } from "@/server/workflow";
import { makeOrg } from "@/lib/org";
import { DEFAULT_STYLES } from "@/lib/styles";
import { BODY, library, type Lib } from "./helpers";

let L: Lib;
beforeEach(async () => { L = await library(); });
const org = async () => makeOrg(await loadDirectory(L.db), "2026-11-02");
const role = async (id: string) => { const o = await org(); return o.accessOf(o.person(id)!); };
const signIn = (email: string, name = "") => L.as(null, (w) => personForSignIn(w, email, name));

describe("signing in", () => {
  it("lets in people on the list and nobody else", async () => {
    expect(await signIn("SIAM@x.test")).toBe("siam");
    expect(await signIn("stranger@gmail.com")).toBeNull();
  });
  it("turns an invite into an Employee with their Google name", async () => {
    await L.as("siam", (w) => invite(w, " Karim.Uddin@Gmail.com ", "dev"));
    const id = (await signIn("karim.uddin@gmail.com", "Karim Uddin"))!, o = await org();
    expect(o.person(id)).toMatchObject({ name: "Karim Uddin", deptId: "dev", admin: false, owner: false });
    expect(await role(id)).toBe("employee");
    expect(await listInvites(L.db)).toEqual([]);
    expect(await L.notes("siam")).toEqual(["Karim Uddin joined"]);
    expect(await signIn("karim.uddin@gmail.com")).toBe(id);
  });
  it("keeps up with someone's Google photo", async () => {
    const photo = async () => (await org()).person("ann")!.picture, as = (p: string | null) => L.as(null, (w) => personForSignIn(w, "ann@x.test", "Ann Google", p));
    await as("https://lh3.googleusercontent.com/a/one");
    expect(await photo()).toBe("https://lh3.googleusercontent.com/a/one");
    await as("https://lh3.googleusercontent.com/a/two");
    expect(await photo()).toBe("https://lh3.googleusercontent.com/a/two");
    await as(null);
    expect(await photo()).toBeNull();
    expect((await org()).person("ann")!.name).toBe("Ann Dev");
    await L.as("siam", (w) => invite(w, "new@x.test", "dev"));
    const id = await L.as(null, (w) => personForSignIn(w, "new@x.test", "New Person", "https://lh3.googleusercontent.com/a/new"));
    expect((await org()).person(id!)!.picture).toBe("https://lh3.googleusercontent.com/a/new");
  });
  it("only takes real, new emails, from the owner", async () => {
    await expect(L.as("lead", (w) => invite(w, "a@b.co", "dev"))).rejects.toThrow("Only the owner");
    await expect(L.as("siam", (w) => invite(w, "not an email", "dev"))).rejects.toThrow("full email address");
    await expect(L.as("siam", (w) => invite(w, "Ann@x.test", "dev"))).rejects.toThrow("already on the list");
    await L.as("siam", (w) => invite(w, "a@b.co", "dev"));
    await expect(L.as("siam", (w) => invite(w, "A@b.co", "des"))).rejects.toThrow("already on the list");
  });
  it("stops an invite that was removed", async () => {
    await L.as("siam", (w) => invite(w, "a@b.co", "dev"));
    const [i] = await listInvites(L.db);
    await L.as("siam", (w) => changeInvite(w, i.id, "des"));
    expect((await listInvites(L.db))[0].deptId).toBe("des");
    await L.as("siam", (w) => cancelInvite(w, i.id));
    expect(await signIn("a@b.co")).toBeNull();
  });
});

describe("roles", () => {
  it("gives a department one line manager, and moves what's waiting", async () => {
    const mine = await L.send("bob", "Bob's SOP"), other = await L.send("ann", "Ann's SOP");
    await L.as("siam", (w) => setAccess(w, "bob", "dev", "lead"));
    expect([await role("bob"), await role("lead")]).toEqual(["lead", "employee"]);
    expect(await L.rev(other.id)).toMatchObject({ state: "pending-lm", approverId: "bob" });
    // Bob can't approve his own, so it goes to the CEO.
    expect(await L.rev(mine.id)).toMatchObject({ state: "pending-final", approverId: "siam" });
    expect(await L.notes("lead")).toContain("Bob Dev is now line manager of Development");
    await expect(L.as("lead", (w) => approve(w, other.id))).rejects.toThrow();
  });
  it("moves someone's own waiting SOPs when their role or department changes", async () => {
    const r = await L.send("ann", "Ann's SOP");
    await L.as("siam", (w) => setAccess(w, "ann", "des", "lead"));
    expect(await L.rev(r.id)).toMatchObject({ approverId: "siam", state: "pending-final", reason: "author-is-lead", homeDeptId: "des" });
    await L.as("siam", (w) => setAccess(w, "ann", "dev", "employee"));
    expect(await L.rev(r.id)).toMatchObject({ approverId: "lead", state: "pending-lm", homeDeptId: "dev" });
  });
  it("shows the owner only what they need to change an author", async () => {
    await L.as("siam", (w) => setAccess(w, "zoe", "des", "owner"));
    await L.send("ann", "Ann's SOP");
    const id = await L.as("zoe", (w) => createDraft(w, { source: "blank", title: "For Bob" }));
    const o = await org(), rows = async () => (await authorRows(L.db, o, "zoe")).map((r) => [r.title, r.href]);
    expect(await rows()).toEqual([["Ann's SOP", ""], ["For Bob", `/edit/${id}`]]);
    expect(Object.keys((await authorRows(L.db, o, "zoe"))[0]).sort()).toEqual(["deptId", "href", "id", "ownerId", "state", "title"]);
    await L.as("zoe", (w) => setAuthor(w, [id], "bob"));
    expect(await rows()).toContainEqual(["For Bob", ""]);
    await L.save("bob", id, { title: "Bob's own words" });
    expect(await rows()).toEqual([["Ann's SOP", ""]]);
  });
  it("lets someone be a line manager and an Admin", async () => {
    await L.as("siam", (w) => setAccess(w, "zoe", "des", "lead-admin"));
    expect(await role("zoe")).toBe("lead-admin");
    await L.as("siam", (w) => setAccess(w, "zoe", "des", "employee"));
    expect(await role("zoe")).toBe("employee");
    expect((await org()).dept("des")!.leadId).toBeNull();
  });
  it("hands over ownership once, and back", async () => {
    await expect(L.as("lead", (w) => setAccess(w, "lead", "dev", "owner"))).rejects.toThrow("Only the owner");
    await L.as("siam", (w) => setAccess(w, "zoe", "des", "owner"));
    expect([await role("zoe"), await role("siam")]).toEqual(["owner", "ceo"]);
    await expect(L.as("siam", (w) => invite(w, "a@b.co", "dev"))).rejects.toThrow("Only the owner");
    await L.as("zoe", (w) => setAccess(w, "siam", "ceo", "owner"));
    expect([await role("zoe"), await role("siam")]).toEqual(["admin", "owner"]);
  });
  it("protects the CEO and the owner", async () => {
    await expect(L.as("siam", (w) => removePerson(w, "siam"))).rejects.toThrow("owner can't be removed");
    await expect(L.as("siam", (w) => setAccess(w, "ann", "dev", "ceo"))).rejects.toThrow("Choose a role");
    await L.as("siam", (w) => setAccess(w, "zoe", "des", "owner"));
    await expect(L.as("zoe", (w) => removePerson(w, "siam"))).rejects.toThrow("CEO can't be removed");
    await expect(L.as("zoe", (w) => setAccess(w, "siam", "ceo", "employee"))).rejects.toThrow("Choose a role");
  });
  it("removes someone at once, hands on their approvals, and can bring them back", async () => {
    const r = await L.send("ann", "Ann's SOP");
    await L.as("siam", (w) => removePerson(w, "lead"));
    expect(await signIn("lead@x.test")).toBeNull();
    await expect(L.as("lead", (w) => createDraft(w, { source: "blank" }))).rejects.toThrow("Log in again");
    expect(await L.rev(r.id)).toMatchObject({ state: "pending-final", approverId: "siam" });
    await L.as("siam", (w) => invite(w, "lead@x.test", "des"));
    expect(await signIn("lead@x.test", "Dev Lead")).toBe("lead");
    expect(await role("lead")).toBe("employee");
  });
  it("frees an SOP that someone was updating when they left", async () => {
    await L.send("siam", "Office hours");
    await L.db.execute("update revisions set department_id = 'dev'");
    const { id } = await L.as("ann", (w) => proposeUpdate(w, "office-hours"));
    await L.save("ann", id, { html: BODY + "<p>x</p>" });
    await L.as("siam", (w) => removePerson(w, "ann"));
    expect((await L.as("bob", (w) => proposeUpdate(w, "office-hours"))).blocked).toBeUndefined();
  });
});

describe("someone in several departments", () => {
  const both = (access: "employee" | "lead" | "admin" = "employee", leads?: string[]) => L.as("siam", (w) => setAccess(w, "ann", "dev", access, { alsoIn: ["des", "des", "dev"], leads }));
  /** A published Design SOP. */
  const design = async () => { await L.send("siam", "Logo rules"); await L.db.execute("update revisions set department_id = 'des'"); };
  it("can update the SOPs of each, and nobody else's", async () => {
    await design();
    await expect(L.as("ann", (w) => proposeUpdate(w, "logo-rules"))).rejects.toThrow("Only people in the department");
    await both();
    const o = await org();
    expect([o.person("ann")!.deptId, o.person("ann")!.alsoIn]).toEqual(["dev", ["des"]]);
    expect(["dev", "des", "ceo"].map((deptId) => o.canUpdate("ann", { deptId }))).toEqual([true, true, false]);
    expect(o.canUpdate("ann", { deptId: null })).toBe(false);
    expect(await L.notes("ann")).toEqual(["Your department or role changed"]);
    const { id } = await L.as("ann", (w) => proposeUpdate(w, "logo-rules"));
    await L.save("ann", id, { html: BODY + "<p>Leave space around it.</p>", summary: "Adds spacing." });
    // It goes to the line manager of Ann's main department, not to Design's.
    await L.as("siam", (w) => setAccess(w, "zoe", "des", "lead"));
    expect(await L.as("ann", (w) => submit(w, id))).toMatchObject({ state: "pending-lm", approverId: "lead", homeDeptId: "dev" });
  });
  it("stops updates when they no longer work there", async () => {
    await design(); await both();
    const { id } = await L.as("ann", (w) => proposeUpdate(w, "logo-rules"));
    await L.save("ann", id, { html: BODY + "<p>x</p>", summary: "x" });
    await L.as("siam", (w) => setAccess(w, "ann", "dev", "employee"));
    await expect(L.as("ann", (w) => submit(w, id))).rejects.toThrow("not in the department");
    expect((await L.as("zoe", (w) => proposeUpdate(w, "logo-rules"))).blocked).toBeUndefined();
  });
  it("can manage one of them or both", async () => {
    const dev = await L.send("bob", "Bob's SOP"), des = await L.send("zoe", "Zoe's SOP");
    expect(await L.rev(des.id)).toMatchObject({ state: "pending-final", approverId: "siam", reason: "no-lead" });
    await both("lead", ["dev", "des"]);
    let o = await org();
    expect(o.leadOf("ann").map((d) => d.id).sort()).toEqual(["des", "dev"]);
    expect([o.roleLabel("ann"), o.roleLabel("ann", "des"), o.managesOnly("ann")]).toEqual(["Line manager, Design and Development", "Line manager, Design", ""]);
    expect(await L.notes("ann")).toEqual(expect.arrayContaining(["You're line manager of Development", "You're line manager of Design", "Your department or role changed"]));
    expect(await L.notes("lead")).toContain("Ann Dev is now line manager of Development");
    expect(await L.rev(dev.id)).toMatchObject({ approverId: "ann" });
    const next = await L.send("zoe", "Zoe's second SOP");
    expect(next).toMatchObject({ state: "pending-lm", approverId: "ann", homeDeptId: "des" });
    await L.as("ann", (w) => approve(w, next.id));
    // Their own goes to the CEO, and it stays that way while they manage either department.
    expect(await L.send("ann", "Ann's SOP")).toMatchObject({ state: "pending-final", approverId: "siam", reason: "author-is-lead" });
    await both("lead", ["des"]);
    o = await org();
    expect([o.dept("dev")!.leadId, o.dept("des")!.leadId, o.managesOnly("ann")]).toEqual([null, "ann", "Design"]);
    expect(await L.rev(dev.id)).toMatchObject({ state: "pending-final", approverId: "siam" });
    expect(o.routeFor("ann").reason).toBe("author-is-lead");
    await both("employee");
    expect((await org()).leadOf("ann")).toEqual([]);
  });
  it("hears about everything that changed in one save", async () => {
    const texts = async () => (await L.db.execute("select title || ': ' || body t from notifications where person_id = 'ann' order by created_at, title")) as unknown as { rows: { t: string }[] };
    await both("lead", ["dev"]);
    await L.db.execute("delete from notifications");
    await both("lead", ["des"]);
    expect((await texts()).rows.map((r) => r.t).sort()).toEqual(["You're line manager of Design: You approve SOPs written by people in Design.", "Your department or role changed: Line manager of Design, Development (also Design)."]);
    // Ann only also works in Design, so its next line manager doesn't approve hers.
    await both();
    await L.as("siam", (w) => setAccess(w, "zoe", "des", "lead"));
    expect((await L.db.execute("select body from notifications where person_id = 'zoe'") as unknown as { rows: { body: string }[] }).rows[0].body).toBe("You approve SOPs written by people whose main department is Design.");
    // In one department, one notice says it all, as before.
    await L.db.execute("delete from notifications");
    await L.as("siam", (w) => setAccess(w, "bob", "dev", "lead"));
    expect(await L.notes("bob")).toEqual(["You're line manager of Development"]);
  });
  it("doesn't tell a line manager that they joined their own team", async () => {
    await L.as("siam", (w) => setAccess(w, "ann", "dev", "lead", { alsoIn: ["des"], leads: ["des"] }));
    for (const id of ["bob", "lead"]) await L.as("siam", (w) => removePerson(w, id));
    await L.db.execute("delete from notifications");
    await L.as("siam", (w) => removeDept(w, "dev", "des"));
    expect(await L.notes("ann")).toEqual(["You're now in Design"]);
  });
  it("only manages departments they work in", async () => {
    await expect(both("lead", [])).rejects.toThrow("Choose at least one department");
    await expect(both("lead", ["ceo"])).rejects.toThrow("has to work in the department");
    await expect(L.as("siam", (w) => setAccess(w, "ann", "dev", "employee", { alsoIn: ["nowhere"] }))).rejects.toThrow("Choose a department");
    await expect(L.as("siam", (w) => setAccess(w, "siam", "ceo", "owner", { alsoIn: ["dev"] }))).rejects.toThrow();
    await expect(L.as("lead", (w) => setAccess(w, "lead", "dev", "lead", { alsoIn: ["des"] }))).rejects.toThrow("Only the owner");
    await both("employee", ["dev", "des"]); // a role without a department to manage ignores the list
    expect((await org()).isLead("ann")).toBe(false);
  });
  it("can be invited to several", async () => {
    await L.as("siam", (w) => invite(w, "hr@x.test", "dev", ["des", "dev"]));
    const [i] = await listInvites(L.db);
    expect(i).toMatchObject({ deptId: "dev", alsoIn: ["des"] });
    await L.as("siam", (w) => changeInvite(w, i.id, "des", ["dev"]));
    const id = (await signIn("hr@x.test", "Hana HR"))!;
    expect((await org()).person(id)).toMatchObject({ deptId: "des", alsoIn: ["dev"] });
    await L.as("siam", (w) => removePerson(w, id));
    await L.as("siam", (w) => invite(w, "hr@x.test", "des"));
    await signIn("hr@x.test", "Hana HR");
    expect((await org()).person(id)).toMatchObject({ deptId: "des", alsoIn: [] });
  });
  it("follows when a department is removed", async () => {
    await both("lead", ["dev", "des"]);
    await L.as("siam", (w) => setAccess(w, "bob", "dev", "employee", { alsoIn: ["ceo", "des"] }));
    await L.as("siam", (w) => invite(w, "a@x.test", "ceo", ["des"]));
    await expect(L.as("siam", (w) => removeDept(w, "des", null))).rejects.toThrow("Choose a department");
    await L.as("siam", (w) => removeDept(w, "des", "dev"));
    let o = await org();
    expect(["ann", "bob", "zoe"].map((id) => [o.person(id)!.deptId, o.person(id)!.alsoIn])).toEqual([["dev", []], ["dev", ["ceo"]], ["dev", []]]);
    expect((await listInvites(L.db))[0]).toMatchObject({ deptId: "ceo", alsoIn: ["dev"] });
    expect(o.leadOf("ann").map((d) => d.id)).toEqual(["dev"]);
    expect(await L.notes("ann")).toContain("Design was removed");
    expect(await L.notes("zoe")).toContain("You're now in Development");
    // A main department that goes takes the person to one they already work in, once.
    await L.as("siam", (w) => removeDept(w, "dev", "ceo"));
    o = await org();
    expect(o.person("bob")).toMatchObject({ deptId: "ceo", alsoIn: [] });
    expect((await listInvites(L.db))[0]).toMatchObject({ deptId: "ceo", alsoIn: [] });
  });
});

describe("departments", () => {
  it("can be added and renamed, without two the same", async () => {
    await L.as("siam", (w) => addDept(w, "  Growth  "));
    await expect(L.as("siam", (w) => addDept(w, "growth!"))).rejects.toThrow("already exists");
    await expect(L.as("siam", (w) => addDept(w, "All departments"))).rejects.toThrow("already exists");
    await L.as("siam", (w) => renameDept(w, "dev", "Engineering"));
    expect((await org()).depts.map((d) => d.name)).toEqual(["CEO's Office", "Design", "Engineering", "Growth"]);
  });
  it("moves everything when one is removed", async () => {
    const r = await L.send("ann", "Ann's SOP");
    await L.send("siam", "Office hours");
    await L.db.execute("update revisions set support = '{dev,des}' where author_id = 'siam'");
    await L.as("siam", (w) => invite(w, "a@b.co", "dev"));
    await expect(L.as("siam", (w) => removeDept(w, "dev", null))).rejects.toThrow("Choose a department");
    await expect(L.as("siam", (w) => removeDept(w, "ceo", "dev"))).rejects.toThrow("CEO's department");
    await L.as("siam", (w) => setAccess(w, "zoe", "des", "lead"));
    await L.as("siam", (w) => removeDept(w, "dev", "des"));
    const o = await org();
    expect(o.depts.map((d) => d.id).sort()).toEqual(["ceo", "des"]);
    expect(o.person("ann")!.deptId).toBe("des");
    expect(await L.rev(r.id)).toMatchObject({ deptId: "des", homeDeptId: "des", state: "pending-lm", approverId: "zoe" });
    expect((await listInvites(L.db))[0].deptId).toBe("des");
    expect((await listDocs(L.db))[0].support).toEqual(["des"]);
    await L.as("siam", (w) => addDept(w, "Empty"));
    await L.as("siam", async (w) => removeDept(w, w.org.depts.find((d) => d.name === "Empty")!.id, null));
  });
});

it("checks reading styles on the server", async () => {
  const s = structuredClone(DEFAULT_STYLES);
  s.colors.link = "#aaaaaa";
  await expect(L.as("siam", (w) => saveStyles(w, s))).rejects.toThrow("too light");
  s.colors.link = "red;}body{display:none";
  await expect(L.as("siam", (w) => saveStyles(w, s))).rejects.toThrow("hex colour");
  s.colors.link = "#0060ad"; s.desktop.h2 = { size: 26, line: 34 };
  await expect(L.as("ann", (w) => saveStyles(w, s))).rejects.toThrow("Only the owner, the CEO and Admins");
  await L.as("siam", (w) => saveStyles(w, s));
  expect(await loadStyles(L.db)).toEqual(s);
});
