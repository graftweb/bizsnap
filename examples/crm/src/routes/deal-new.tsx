import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { XIcon } from "lucide-react";
import { Button, FormSection, Input, Label, Page, PageHeader, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@bizsnap/ui/components";
import { ApiError, useApi, type Person } from "../api";
import { useShell } from "../shell";
import { useT } from "../i18n";
import { useLoad } from "../use-load";

export function Component() {
  const t = useT();
  const api = useApi();
  const { ui } = useShell();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const customers = useLoad(() => api.customers(), [api]);
  const [customerId, setCustomerId] = useState(params.get("customer") ?? "");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [owner, setOwner] = useState<Person | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { id } = await api.addDeal({ customerId: Number(customerId), title, amount: Number(amount), ...(owner ? { owner } : {}) });
      void ui.toast({ title: t.created, level: "success" });
      navigate("/deals/" + id, { replace: true });
    } catch (err) {
      void ui.toast({ title: t.error, description: String((err as Error).message), level: "error", durationMs: 0 });
      setBusy(false);
    }
  };

  return (
    <Page>
      <PageHeader title={t.newDeal} breadcrumbs={[{ label: t.deals, href: "/" }, { label: t.newDeal }]} />
      <form onSubmit={submit} className="flex flex-col gap-(--bs-section-gap)">
        <FormSection title={t.basics}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="customer">{t.customer} *</Label>
            <Select value={customerId} onValueChange={setCustomerId} required>
              <SelectTrigger id="customer">
                <SelectValue placeholder={t.customer} />
              </SelectTrigger>
              <SelectContent>
                {(customers.data ?? []).map((c) => (
                  <SelectItem key={c.id} value={String(c.id)}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="title">{t.title} *</Label>
            <Input id="title" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="amount">{t.amount} *</Label>
            <Input id="amount" type="number" min={0} step={1} required value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <OwnerPicker value={owner} onChange={setOwner} />
        </FormSection>
        <div className="sticky bottom-0 flex justify-end gap-2 border-t bg-background py-3">
          <Button type="button" variant="outline" onClick={() => navigate(-1)}>
            {t.cancel}
          </Button>
          <Button type="submit" disabled={busy || !customerId}>
            {t.save}
          </Button>
        </div>
      </form>
    </Page>
  );
}

// People come from the Host's directory through the backend. The first search may make the Shell ask the user
// to allow it (host:users.read); the search waits for the answer.
function OwnerPicker({ value, onChange }: { value: Person | null; onChange: (p: Person | null) => void }) {
  const t = useT();
  const api = useApi();
  const [q, setQ] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [failed, setFailed] = useState<"denied" | "error" | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setFailed(null);
    if (!q.trim()) return setPeople([]);
    let current = true;
    const timer = setTimeout(
      () =>
        api.people(q).then(
          (p) => current && setPeople(p),
          (e) => {
            if (!current) return;
            setPeople([]);
            setFailed(e instanceof ApiError && e.status === 403 ? "denied" : "error");
          },
        ),
      250,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [api, q, attempt]);

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="owner">{t.owner}</Label>
      {value ? (
        <div className="flex items-center gap-2">
          <span>{value.name}</span>
          <Button type="button" size="icon-sm" variant="ghost" aria-label={t.cancel} onClick={() => onChange(null)}>
            <XIcon aria-hidden />
          </Button>
        </div>
      ) : (
        <>
          <Input id="owner" placeholder={t.findPeople} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" aria-invalid={failed ? true : undefined} aria-describedby="owner-help" />
          {failed ? (
            <p id="owner-help" role="alert" className="text-xs text-destructive">
              {failed === "denied" ? t.peopleDenied : t.peopleFailed}{" "}
              <button type="button" className="font-medium underline underline-offset-2" onClick={() => setAttempt((n) => n + 1)}>
                {t.retry}
              </button>
            </p>
          ) : (
            <p id="owner-help" className="text-sm text-muted-foreground">
              {t.ownerHint}
            </p>
          )}
          {people.length > 0 && (
            <ul className="flex flex-col rounded-md border">
              {people.map((p) => (
                <li key={p.id}>
                  <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-accent hover:text-accent-foreground" onClick={() => (onChange(p), setQ(""))}>
                    {p.name}
                    {p.email && <span className="ml-2 text-muted-foreground">{p.email}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
