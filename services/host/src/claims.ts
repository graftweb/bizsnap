/** The claims the host signs into every user assertion: an app backend reads them as ctx.principal.claims. */
export interface BizSnapClaims {
  name: string;
  /** BizSnap role ids. */
  roles: string[];
  /** BCP 47 language tag. */
  locale: string;
  /** IANA time zone. */
  tz: string;
  orgUnits?: string[];
}
