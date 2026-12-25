"use client";

import * as React from "react";
import { ClipboardCopy, Download, ExternalLink, FileUp, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useT } from "@/lib/i18n/client";
import { applyImport, type ImportResult } from "@/lib/notes/import";
import { planImport, readExport, type ImportPlan } from "@/lib/notes/notepad-pro";
import { exportPage, exportScript, type ExportTexts } from "@/lib/notes/notepad-pro-export";
import { useNotebook } from "@/components/notebook/context";
import { download } from "@/components/notebook/files";
import { useTemplate } from "@/components/notebook/note-dialogs";
import { Passphrase, usePassphraseProblem } from "@/components/notebook/note-lock";
import { useSuiteSettings } from "@/components/tools/provider";
import { Button, ToolDialog } from "@/components/tools/ui";

/** A page of the old app's address that does not exist, so the app does not start on it. */
export function quietPage(address: string): string | null {
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(address.trim()) ? address.trim() : `https://${address.trim()}`);
    if (!["https:", "http:"].includes(url.protocol) || !url.hostname) return null;
    return new URL("famora-export-no-such-page", new URL("./", url.origin + url.pathname)).href;
  } catch { return null; }
}

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const locale = useLocale();
  const { store, setSetting, perform } = useNotebook();
  const suite = useSuiteSettings();
  const { save: saveTemplate } = useTemplate();
  const [address, setAddress] = React.useState("");
  const [plan, setPlan] = React.useState<ImportPlan | null>(null);
  const [error, setError] = React.useState("");
  const [passphrase, setPassphrase] = React.useState("");
  const [again, setAgain] = React.useState("");
  const [versions, setVersions] = React.useState(true);
  const [settings, setSettings] = React.useState(false);
  const [progress, setProgress] = React.useState<[number, number] | null>(null);
  const [result, setResult] = React.useState<ImportResult | null>(null);
  const file = React.useRef<HTMLInputElement>(null);
  const field = React.useId();
  const problem = usePassphraseProblem(passphrase, again);

  const texts: ExportTexts = {
    title: t("Take my notes out of NotePad Pro"), intro: t("This page reads your NotePad Pro notes in this browser and saves them in one file on this device. It changes nothing and sends nothing."), button: t("Save my notes in a file"),
    done: t("Saved: {documents} documents and {notes} quick notes. Now choose this file in Famora."), none: t("No NotePad Pro notes were found in this browser at this address."),
    blank: t("Your first document is empty. NotePad Pro empties it each time it is opened again. If it once had text, Famora looks for it in the saved versions."), running: t("NotePad Pro itself is running on this page. It may already have emptied your first document. Next time, use a page where it does not run."),
  };
  const quiet = quietPage(address);

  const read = async (chosen: File) => {
    setError("");
    setPlan(null);
    try {
      const data = chosen.size < 200_000_000 ? readExport(await chosen.text()) : null;
      if (!data) return setError(t("This is not a file from the NotePad Pro export."));
      const when = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
      setPlan(await planImport(data, store.userId, {
        untitled: t("Untitled"), locked: t("Locked note"), versions: t("Earlier versions"),
        version: (title, date) => t("{title} ({date})", { title, date: when.format(date) }), part: (title, number) => t("{title}, part {number}", { title, number }),
      }));
    } catch { setError(t("This file could not be read.")); }
  };
  const start = () => void perform(async () => {
    // First know what is already there, or it could be added twice.
    await store.sync();
    setProgress([0, 1]);
    try {
      const done = await applyImport(store, plan!, { passphrase: passphrase || null, lockedName: t("Locked note"), versions, progress: (at, all) => setProgress([at, all]) });
      if (settings) {
        const { theme, autosave, spellcheck, pages } = plan!.settings;
        if (autosave !== undefined) setSetting("notebookAutosave", autosave);
        if (spellcheck !== undefined) setSetting("notebookSpelling", spellcheck);
        if (pages !== undefined) setSetting("notebookPages", pages);
        if (theme) suite.set("theme", theme);
      }
      if (plan!.settings.template) await saveTemplate(plan!.settings.template);
      setResult(done);
    } finally { setProgress(null); }
  });

  if (result)
    return (
      <ToolDialog title={t("Import from NotePad Pro")} open onClose={onClose}>
        <div className="t-group" role="status" data-testid="import-result">
          <p><b>{t("Notes added: {count}.", { count: result.added })}</b></p>
          {result.same > 0 && <p>{t("Already here and not added again: {count}.", { count: result.same })}</p>}
          {result.copies > 0 && <p>{t("Changed since the last import and added as a second copy: {count}.", { count: result.copies })}</p>}
          {result.leftLocked > 0 && <p>{t("Locked notes left out because no passphrase was given: {count}. Import the file again to add them.", { count: result.leftLocked })}</p>}
          {result.lostPictures > 0 && <p>{t("Pictures that could not be read: {count}.", { count: result.lostPictures })}</p>}
          {result.failed.length > 0 && <p role="alert">{t("Not added: {names}. Everything else is safe; you can import the file again.", { names: result.failed.slice(0, 10).join(", ") })}</p>}
          <p className="t-muted">{t("Keep the file until you have checked your notes.")}</p>
        </div>
        <div className="t-actions"><Button look="primary" onClick={onClose}>{t("Done")}</Button></div>
      </ToolDialog>
    );

  const count = (test: (note: ImportPlan["notes"][number]) => boolean) => plan?.notes.filter(test).length ?? 0;
  const locked = count((note) => note.locked);
  const old = count((note) => note.version);
  return (
    <ToolDialog title={t("Import from NotePad Pro")} className="n-widedialog" open onClose={() => { if (!progress) onClose(); }}>
      {!plan && <>
        <p className="t-note n-problem" role="note"><TriangleAlert size={20} aria-hidden /><span><b>{t("Do not open NotePad Pro before you have the file.")}</b> {t("Each time it is opened again, it empties your first document. The steps below read your notes without starting it.")}</span></p>
        <ol className="n-steps">
          <li>
            <h3>{t("Get your notes out")}</h3>
            <p>{t("Use the same browser, on the same computer or phone, where you used NotePad Pro.")}</p>
            <details open>
              <summary>{t("I used it on a website")}</summary>
              <div className="n-field"><label htmlFor={field}>{t("Address of NotePad Pro")}</label><input id={field} className="t-field" type="url" placeholder="https://…" value={address} onChange={(event) => setAddress(event.target.value)} /></div>
              <ol className="n-list">
                <li>{quiet ? <a href={quiet} target="_blank" rel="noopener noreferrer">{t("Open this page of that website")} <ExternalLink size={14} aria-hidden /></a> : t("Type the address above; a link appears here.")} {t("It says that the page was not found. That is right: NotePad Pro does not run there.")}</li>
                <li>{t("On that page press F12 (on a Mac: ⌥⌘J) and choose “Console”.")}</li>
                <li>{t("Copy the code, paste it there and press Enter. Your browser may first ask you to type a few words to allow pasting.")} <Button onClick={() => void navigator.clipboard.writeText(exportScript(texts)).then(() => toast.success(t("Copied.")), () => toast.error(t("Copying did not work. Use the page below instead.")))}><ClipboardCopy size={18} aria-hidden />{t("Copy the code")}</Button></li>
              </ol>
              <p className="t-muted">{t("Only paste code that you copied here yourself. It reads only your notes and settings, never the key for the AI assistant.")}</p>
            </details>
            <details>
              <summary>{t("I opened it as a file on my computer")}</summary>
              <p>{t("Save this page in the folder where NotePad Pro's index.html is, and open it from there in the same browser.")}</p>
              <Button onClick={() => download("famora-export.html", exportPage(texts), "text/html")}><Download size={18} aria-hidden />{t("Save the export page")}</Button>
            </details>
            <details>
              <summary>{t("I used the desktop app or signed in to its cloud")}</summary>
              <p>{t("The desktop app keeps its notes in a place this cannot reach, and copies in the old cloud account are not read. Only what is in this browser is brought over. Notes you had only in the cloud are not included.")}</p>
            </details>
          </li>
          <li><h3>{t("Choose the file")}</h3><p>{t("You see what is in it before anything is added.")}</p></li>
        </ol>
      </>}
      <input ref={file} type="file" accept=".json,application/json" hidden data-testid="import-file" onChange={(event) => { const chosen = event.target.files?.[0]; event.target.value = ""; if (chosen) void read(chosen); }} />
      {error && <p role="alert" className="n-problem">{error}</p>}
      {plan && (
        <div className="t-group" data-testid="import-plan">
          <ul className="n-list">
            <li>{t("Documents: {count}", { count: count((note) => note.kind === "document" && !note.version) })}</li>
            <li>{t("Quick notes: {count}", { count: count((note) => note.kind === "quick") })}</li>
            <li>{t("Folders and labels: {count}", { count: plan.groups.length })}</li>
          </ul>
          <p className="t-muted">{t("They go into your personal notebook, where only you can see them.")}</p>
          {plan.firstBlank && <p className="t-note"><TriangleAlert size={18} aria-hidden />{old ? t("Your first document is empty in this file. If it once had text, look for it in “Earlier versions”.") : t("Your first document is empty in this file, and there are no saved versions of it.")}</p>}
          {old > 0 && <label className="n-check"><input type="checkbox" checked={versions} onChange={(event) => setVersions(event.target.checked)} />{t("Also add {count} earlier versions, archived in a folder of their own", { count: old })}</label>}
          {Object.keys(plan.settings).some((key) => key !== "template") && <label className="n-check"><input type="checkbox" checked={settings} onChange={(event) => setSettings(event.target.checked)} />{t("Also use its settings (theme, saving, spelling, pages)")}</label>}
          {plan.shared > 0 && <p className="t-note">{t("Notes that were shared by e-mail: {count}. They become yours alone; share them again in Famora.", { count: plan.shared })}</p>}
          {locked > 0 && (
            <fieldset className="t-group n-fieldset">
              <legend>{t("Locked notes: {count}", { count: locked })}</legend>
              <p className="t-muted">{t("NotePad Pro kept them unencrypted behind a short PIN. Famora encrypts them with a passphrase you choose now. Without one they are left out.")} {t("If you lose the passphrase, nobody can open this note again. Famora cannot reset it.")}</p>
              <Passphrase fresh label={t("Passphrase")} value={passphrase} onChange={setPassphrase} />
              <Passphrase fresh label={t("Repeat the passphrase")} value={again} onChange={setAgain} />
              {passphrase && problem && <p className="t-muted" role="status">{problem}</p>}
            </fieldset>
          )}
          {plan.problems.length > 0 && <details><summary>{t("Parts of the file that need care: {count}", { count: plan.problems.length })}</summary><ul className="n-list">{plan.problems.slice(0, 50).map((one, index) => <li key={index}>{one.name}: {t(one.what === "unreadable" ? "damaged, nothing in it could be read" : one.what === "damaged" ? "damaged and left out" : "too long for one note, so it is split into parts")}</li>)}</ul></details>}
        </div>
      )}
      {progress && <progress max={progress[1]} value={progress[0]} aria-label={t("Adding your notes")} />}
      <div className="t-actions">
        <Button onClick={() => file.current?.click()} disabled={progress !== null}><FileUp size={18} aria-hidden />{plan ? t("Choose another file") : t("Choose the file")}</Button>
        {plan && <Button look="primary" disabled={progress !== null || !plan.notes.length || (passphrase !== "" && (Boolean(problem) || again !== passphrase))} onClick={start}>{t("Add to my notebook")}</Button>}
      </div>
    </ToolDialog>
  );
}
