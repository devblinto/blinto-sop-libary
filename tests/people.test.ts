import { beforeEach, describe, expect, it } from "vitest";
import { addDept, cancelInvite, changeInvite, invite, personForSignIn, removeDept, removePerson, renameDept, saveStyles, setAccess } from "@/server/people";
import { authorRows, listDocs, listInvites, loadDirectory, loadStyles } from "@/server/queries";
import { approve, createDraft, proposeUpdate, setAuthor } from "@/server/workflow";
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
