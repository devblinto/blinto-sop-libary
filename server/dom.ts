import { parseHTML } from "linkedom";
import { setParser } from "@/lib/html/dom";

setParser((html) => parseHTML(`<!doctype html><html><head></head><body>${html}</body></html>`).document.body as unknown as HTMLElement);
