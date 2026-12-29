import Link from "next/link";
import { query } from "@/lib/docs";
import { Icon } from "./ui";

/** Home > department > title. On phones only the parent shows. */
export function SopCrumb({ slug, title, dept, tail }: { slug: string; title: string; dept: string; tail?: string }) {
  const sep = <Icon name="chevright" size={14} />, deptHref = "/library" + query({ department: dept });
  const up = (href: string, text: string) => <Link className="up" href={href}><Icon name="chevleft" /><span>{text}</span></Link>;
  return (
    <nav className="crumb rdcrumb" aria-label="Breadcrumb"><Link href="/">Home</Link>{sep}
      {tail ? <><Link href={deptHref}>{dept}</Link>{sep}{up(`/sop/${slug}`, title)}{sep}<b aria-current="page">{tail}</b></> : <>{up(deptHref, dept)}{sep}<b aria-current="page">{title}</b></>}</nav>
  );
}
