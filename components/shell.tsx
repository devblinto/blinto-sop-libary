"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { logOut } from "@/app/actions";
import type { IconName } from "@/lib/icons";
import { listAnd, plural } from "@/lib/text";
import { useApp } from "./app-context";
import { ShortcutsDialog } from "./shortcuts";
import { Menu, type MenuItem } from "./menu";
import { TopSearch } from "./top-search";
import { Avatar, Icon, Logo, Sr } from "./ui";

const setCookie = (k: string, v: string) => { document.cookie = `${k}=${v}; path=/; max-age=31536000; samesite=lax`; };
export { setCookie };

/** The sidebar, top bar and page. Below 1024 px the sidebar is a drawer; wider, it can shrink to a rail of icons. */
export function Shell({ counts, rail: startRail, children }: { counts: { unread: number; changes: number }; rail: boolean; children: ReactNode }) {
  const { org, me } = useApp(), path = usePathname();
  const [nav, setNav] = useState(false), [rail, setRail] = useState(startRail), [keys, setKeys] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null), closeBtn = useRef<HTMLButtonElement>(null), first = useRef(true);
  const at = path.split("/")[1];
  const isMine = at === "new" || at === "edit";

  // A new page starts with focus on its title. Its links closed the drawer.
  useEffect(() => {
    setNav(false);
    if (first.current) { first.current = false; return; }
    const t = setTimeout(() => {
      const h = document.querySelector<HTMLElement>("#main h1"), a = document.activeElement;
      if (h && (!a || a === document.body || a.closest(".nav, .qpop, .top"))) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
    }, 60);
    return () => clearTimeout(t);
  }, [path]);
  // Other people's work shows up when you come back to the tab, and every 2 minutes. Not while writing.
  const router = useRouter(), fresh = useRef(0);
  useEffect(() => { fresh.current = Date.now(); }, [path]);
  useEffect(() => {
    if (at === "edit" || at === "new") return;
    const look = (after: number) => () => {
      if (document.hidden || Date.now() - fresh.current < after || document.querySelector("#overlay .back")) return;
      fresh.current = Date.now();
      router.refresh();
    };
    const back = look(20_000), t = setInterval(look(110_000), 120_000);
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", back); };
  }, [at, router]);
  const openNav = (open: boolean) => { setNav(open); setTimeout(() => (open ? closeBtn : menuBtn).current?.focus({ preventScroll: true }), 30); };
  useEffect(() => {
    if (!nav) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") openNav(false); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [nav]);

  const items: [href: string, icon: IconName, label: string, on: boolean, n?: number, sr?: string][] = [
    ["/", "home", "Home", path === "/"],
    ["/inbox", "inbox", "Inbox", at === "inbox", counts.unread, "unread"],
    ["/library", "notes", "Library", at === "library" || at === "sop"],
    ["/mine", "edit", "My SOPs", at === "mine" || isMine, counts.changes],
    ...(org.isApprover(me.id) ? [["/approvals", "tasks", "Approvals", at === "approvals" || at === "review"] as [string, IconName, string, boolean]] : []),
    ...(org.canSettings(me.id) ? [["/settings", "settings", "Settings", at === "settings"] as [string, IconName, string, boolean]] : []),
  ];
  const led = org.leadOf(me.id).filter((d) => !me.ceo || d.id !== me.deptId);
  const roles = [me.ceo && "CEO", !!led.length && (me.ceo || org.managesOnly(me.id) ? `Line manager, ${listAnd(led.map((d) => d.name))}` : "Line manager"), me.owner && "Owner", me.admin && "Admin"].filter(Boolean).join(", ");
  const account: MenuItem[] = [
    ...(org.canSettings(me.id) ? [{ icon: "settings", label: "Settings", href: "/settings" } as MenuItem] : []),
    { icon: "keyboard", label: "Keyboard shortcuts", onPick: () => setKeys(true) },
    "divider",
    { icon: "logout", label: "Log out", onPick: () => { void logOut(); } },
  ];
  const head = <><div className="mperson" role="presentation"><Avatar {...me} className="lg40" /><span><b>{me.name}</b><small>{org.deptsOf(me.id).map((d) => d.name).join(", ")}{roles && ` · ${roles}`}</small></span></div><div className="mdiv" role="separator" /></>;

  return (
    <>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>Skip to content</a>
      <div className={`shell${rail ? " siderail" : ""}${nav ? " navopen" : ""}`}>
        <aside className="side" id="side" aria-label="Main">
          <Link className="brand" href="/"><Logo /><span className="brand-sub">SOP Library</span></Link>
          <button type="button" className="iconbtn side-tog" aria-expanded={!rail} aria-controls="side" onClick={() => { setRail(!rail); setCookie("sop-sidebar", rail ? "full" : "rail"); }}>
            <Icon name="collapse" size={20} /><Icon name="expand" size={20} /><span className="tip">{rail ? "Show" : "Hide"} sidebar</span>
          </button>
          <button ref={closeBtn} type="button" className="iconbtn side-x" onClick={() => openNav(false)} aria-label="Close menu" aria-controls="side"><Icon name="close" /></button>
          <nav className="nav">
            {items.map(([href, icon, label, on, n, sr]) => (
              <Link key={href} href={href} aria-current={on ? "page" : undefined}><Icon name={icon} /><span className="nav-l">{label}</span>
                {!!n && <span className="count"><Sr>, </Sr>{n}{sr && <Sr> {sr}</Sr>}</span>}</Link>
            ))}
          </nav>
          <div className="sidefoot">
            <Menu items={account} head={head} menuClass="acctmenu" menuLabel="Account" buttonClass="acct acctsw" button={<><Avatar {...me} /><span><b>{me.name}</b></span><Icon name="updown" size={14} /><Sr>, account</Sr></>} />
          </div>
        </aside>
        <div className="scrim" onClick={() => openNav(false)} />
        <div className="col">
          <header className="top">
            <button ref={menuBtn} type="button" className="iconbtn menu-btn" onClick={() => openNav(!nav)} aria-label={`Open menu${counts.unread ? `, ${plural(counts.unread, "unread notification")}` : ""}`} aria-expanded={nav} aria-controls="side">
              <Icon name="menu" size={20} />{!!counts.unread && <span className="reddot ph-dot" />}
            </button>
            <TopSearch>
              {at !== "new" && at !== "review" && <>
                <Link className="btn pri sm newsop" href="/new"><Icon name="plus" /><span className="newsop-l">New SOP</span></Link>
                <Link className="iconbtn ph-only" href="/new" aria-label="New SOP"><Icon name="compose" size={20} /></Link>
              </>}
              <Menu items={account} head={head} menuClass="profmenu" menuLabel="Account" buttonClass="profbtn" buttonLabel={`Account: ${me.name}`} button={<><Avatar {...me} /><Icon name="chevdown" size={14} /></>} />
            </TopSearch>
          </header>
          <main className="main" id="main" tabIndex={-1}>{children}</main>
        </div>
      </div>
      {keys && <ShortcutsDialog onClose={() => setKeys(false)} />}
    </>
  );
}
