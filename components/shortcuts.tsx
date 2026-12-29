"use client";
import { Dialog } from "./dialog";
import { Btn } from "./ui";

/* "Ctrl+B" is a chord; "then", "to" and "or" are words between keys; [_] is "[ ]". */
function Keys({ of }: { of: string }) {
  return of.split(" ").map((t, i) => (
    <span key={i} style={{ display: "contents" }}>{i > 0 && " "}{/^(then|to|or)$/.test(t) ? <span>{t}</span> : t === "[_]" ? <kbd>[ ]</kbd> : t.split("+").map((k) => <kbd key={k}>{k}</kbd>)}</span>
  ));
}
type Group = [title: string, rows: [string, string][]];
const APP: Group[] = [
  ["General", [["Search", "/ or Ctrl+K"], ["Close a menu, dialog or search", "Escape"], ["Skip to the page content", "Tab"]]],
  ["Navigation", [["Move through search results", "↓ or ↑"], ["Open a result", "Enter"], ["Move through a menu", "↓ or ↑"]]],
  ["Text editor", [["All editor shortcuts", "Ctrl+/"], ["Bold", "Ctrl+B"], ["Italic", "Ctrl+I"], ["Link", "Ctrl+K"], ["Block menu", "/"]]],
];
const EDITOR: Group[] = [
  ["General", [["Undo", "Ctrl+Z"], ["Redo", "Ctrl+Shift+Z"], ["Paste as plain text", "Ctrl+Shift+V"], ["Keyboard shortcuts", "Ctrl+/"], ["Close a menu or dialog", "Esc"]]],
  ["Text editor", [["Bold", "Ctrl+B"], ["Italic", "Ctrl+I"], ["Link", "Ctrl+K"], ["Text", "Ctrl+Alt+0"], ["Heading 2 to 6", "Ctrl+Alt+2 to 6"], ["Line break in a block", "Shift+Enter"]]],
  ["Blocks", [["Turn into or insert", "/"], ["Numbered list", "Ctrl+Shift+7"], ["Bulleted list", "Ctrl+Shift+8"], ["Checklist", "Ctrl+Shift+9"], ["Move block up or down", "Ctrl+Shift+↑ or ↓"], ["Duplicate block", "Ctrl+Shift+D"], ["Indent or outdent a list item", "Tab or Shift+Tab"], ["Headings as you type", "## to ######"], ["Lists as you type", "- or 1. or [_]"]]],
  ["Navigation", [["Go to the toolbar", "Alt+F10"], ["Next or previous table cell", "Tab or Shift+Tab"], ["Leave the editor", "Esc then Tab"]]],
];
export function ShortcutsDialog({ editor, onClose }: { editor?: boolean; onClose: () => void }) {
  return (
    <Dialog title="Keyboard shortcuts" wide className={editor ? "keysdlg ekdlg" : "keysdlg"} onClose={onClose} foot={<Btn variant="pri" onClick={onClose}>Close</Btn>}>
      <p className="dlg-intro">On a Mac, use Cmd instead of Ctrl{editor && " and Option instead of Alt"}.</p>
      <div className="kgrid">{(editor ? EDITOR : APP).map(([h, rows]) => (
        <div key={h} className="kgroup"><h3>{h}</h3><dl className="ekeys">{rows.map(([a, b]) => <div key={a}><dt>{a}</dt><dd><Keys of={b} /></dd></div>)}</dl></div>
      ))}</div>
    </Dialog>
  );
}
