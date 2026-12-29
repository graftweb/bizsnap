import { Button, Checkbox, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, Input, Label, Skeleton } from "@bizsnap/ui/components";
import { useEffect, useState, type FormEvent } from "react";
import type { DashboardItem } from "../api/types";
import type { IndexedWidget } from "../catalog";
import type { MessageKey } from "../i18n";
import { useShell } from "../shell/context";
import { fieldsOf, rawOf, readConfig, type FieldError, type FieldSpec } from "./schema-form";

const schemas = new Map<string, Promise<unknown>>();

/** A widget's config schema, from the package's files (same origin, the session's cookie). */
function loadSchema(url: string): Promise<unknown> {
  let p = schemas.get(url);
  if (!p) {
    p = fetch(url, { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status))));
    p.catch(() => schemas.delete(url));
    schemas.set(url, p);
  }
  return p;
}

const ERRORS: Record<FieldError, MessageKey> = {
  required: "form.required",
  number: "form.number",
  integer: "form.integer",
  minimum: "form.minimum",
  maximum: "form.maximum",
  maxLength: "form.maxLength",
  option: "form.option",
};

/** The settings of a placed widget, as a form generated from its schema. */
export function WidgetSettings({ item, decl, onClose, onSave }: { item: DashboardItem | null; decl: IndexedWidget | undefined; onClose(): void; onSave(config: Record<string, unknown>): void }) {
  const { t, text } = useShell();
  const [fields, setFields] = useState<FieldSpec[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [raw, setRaw] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, FieldError>>({});

  useEffect(() => {
    setFields(null);
    setFailed(false);
    setErrors({});
    if (!item || !decl?.configSchemaUrl) return;
    let live = true;
    loadSchema(decl.configSchemaUrl).then(
      (s) => {
        if (!live) return;
        const f = fieldsOf(s);
        setFields(f);
        setRaw(rawOf(f, item.config));
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [item, decl]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!fields) return;
    const r = readConfig(fields, raw);
    setErrors(r.errors);
    if (Object.keys(r.errors).length === 0) onSave(r.value);
  };

  return (
    <Dialog open={item !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="widget-settings">
        <DialogHeader>
          <DialogTitle>{t("widget.settingsOf", { name: decl ? text(decl.title) : "" })}</DialogTitle>
        </DialogHeader>
        {failed ? (
          <p className="text-sm text-muted-foreground" role="alert">
            {t("widget.settingsFailed")}
          </p>
        ) : !fields ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <form id="widget-settings" onSubmit={submit} className="space-y-4" noValidate>
            {fields.length === 0 && <p className="text-sm text-muted-foreground">{t("widget.noSettings")}</p>}
            {fields.map((f) => (
              <div key={f.key} className="space-y-1.5">
                {f.type === "boolean" ? (
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={raw[f.key] === true} onCheckedChange={(v) => setRaw({ ...raw, [f.key]: v === true })} />
                    {f.title}
                  </label>
                ) : (
                  <>
                    <Label htmlFor={"wf-" + f.key}>
                      {f.title}
                      {f.required && <span className="text-destructive"> *</span>}
                    </Label>
                    {f.type === "enum" ? (
                      <select
                        id={"wf-" + f.key}
                        className="h-(--bs-control-height) w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
                        value={String(raw[f.key] ?? "")}
                        onChange={(e) => setRaw({ ...raw, [f.key]: e.target.value })}
                      >
                        {!f.required && <option value="" />}
                        {f.options!.map((o) => (
                          <option key={String(o.value)} value={String(o.value)}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <Input
                        id={"wf-" + f.key}
                        inputMode={f.type === "string" ? undefined : "decimal"}
                        value={String(raw[f.key] ?? "")}
                        aria-invalid={errors[f.key] ? true : undefined}
                        onChange={(e) => setRaw({ ...raw, [f.key]: e.target.value })}
                      />
                    )}
                  </>
                )}
                {f.description && <p className="text-xs text-muted-foreground">{f.description}</p>}
                {errors[f.key] && (
                  <p className="text-xs text-destructive" role="alert">
                    {t(ERRORS[errors[f.key]!], { min: String(f.minimum ?? ""), max: String(f.maximum ?? f.maxLength ?? "") })}
                  </p>
                )}
              </div>
            ))}
          </form>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="widget-settings" disabled={!fields || fields.length === 0}>
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
