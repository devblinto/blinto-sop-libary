"use client";
import { Icon } from "./ui";

export const ViewSwitch = ({ list, hidden, onChange }: { list: boolean; hidden?: boolean; onChange: (list: boolean) => void }) => (
  <div className="seg segview" role="group" aria-label="View" hidden={hidden}>
    <button type="button" onClick={() => onChange(true)} aria-pressed={list} aria-label="List" title="List"><Icon name="list" /></button>
    <button type="button" onClick={() => onChange(false)} aria-pressed={!list} aria-label="Grid" title="Grid"><Icon name="board" /></button>
  </div>
);
