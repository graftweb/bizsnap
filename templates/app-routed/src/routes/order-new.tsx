import { useState, type FormEvent } from "react";
import { useBlocker, useNavigate } from "react-router";
import { Button, FormSection, Input, Label, Page, PageHeader, Textarea } from "@bizsnap/ui/components";
import { createOrder } from "../data";
import { useShell } from "../shell";
import { useT } from "../i18n";

export function Component() {
  const t = useT();
  const navigate = useNavigate();
  const { ui } = useShell();
  const [customer, setCustomer] = useState("");
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState(false);
  const dirty = !saved && (customer !== "" || note !== "");

  // Unsaved changes: ask before leaving, including the Shell's back button (the Shell's history is the app's).
  const blocker = useBlocker(dirty);
  if (blocker.state === "blocked") {
    void ui.confirm.with({ timeoutMs: 0 })({ title: t.cancel + "?", destructive: true }).then((ok) => (ok ? blocker.proceed() : blocker.reset()));
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const order = createOrder({ customer, note });
    setSaved(true);
    void ui.toast({ title: t.created, level: "success" });
    navigate("/" + order.id, { replace: true });
  };

  return (
    <Page>
      <PageHeader title={t.newOrder} breadcrumbs={[{ label: t.orders, href: "/" }, { label: t.newOrder }]} />
      <form onSubmit={submit} className="flex flex-col gap-(--bs-section-gap)">
        <FormSection title={t.basics} description={t.basicsHint}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="customer">{t.customer} *</Label>
            <Input id="customer" required aria-required value={customer} onChange={(e) => setCustomer(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="note">{t.note}</Label>
            <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </FormSection>
        <div className="sticky bottom-0 flex justify-end gap-2 border-t bg-background py-3">
          <Button type="button" variant="outline" onClick={() => navigate(-1)}>
            {t.cancel}
          </Button>
          <Button type="submit">{t.save}</Button>
        </div>
      </form>
    </Page>
  );
}
