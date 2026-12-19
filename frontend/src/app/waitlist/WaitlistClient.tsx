"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { joinWaitlist } from "./actions";
import { TurnstileWidget } from "@/components/forms/TurnstileWidget";
import { turnstileConfigured } from "@/lib/turnstileConfig";
import { ErrorBanner } from "@/components/forms/Banners";
import { Field, FieldError } from "@/components/forms/Field";
import { WAITLIST_CONSENT, waitlistSchema } from "@/lib/validation/waitlist";
import { collectFieldErrors, showFieldErrors, FORM_ERROR, type FieldErrors } from "@/lib/validation/fields";
import { Button } from "@/components/ui/Button";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Checkbox } from "@/components/ui/Checkbox";
import { FormActions } from "@/components/ui/FormActions";
import { FormSection } from "@/components/ui/FormSection";
import { Input } from "@/components/ui/Input";
import { PageHead } from "@/components/ui/PageHead";
import { Panel } from "@/components/ui/Panel";
import { Orbits } from "@/components/ui/Orbits";

type Joined = { firstName: string; surname: string; email: string; place: number };

// The waiting list: the page head, the form (or, once joined, the person's
// place in the list), and the orbits beside them, where the visitor's point
// of light becomes their face when they join.
export default function WaitlistClient() {
  const [firstName, setFirstName] = useState("");
  const [surname, setSurname] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState("");
  const [joined, setJoined] = useState<Joined | null>(null);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setFieldErrors({});

    // The action runs this same schema; running it here first puts a typo beside its field.
    const parsed = collectFieldErrors(waitlistSchema, { firstName, surname, email, consent });
    if (!parsed.ok) {
      setError(parsed.errors[FORM_ERROR] ?? "");
      showFieldErrors(parsed.errors, setFieldErrors, formRef.current);
      return;
    }
    if (turnstileConfigured && !turnstileToken) {
      setError("Please complete the verification challenge below.");
      return;
    }

    startTransition(async () => {
      const res = await joinWaitlist({ firstName, surname, email, consent, turnstileToken });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const { data } = parsed;
      setJoined({ firstName: data.firstName, surname: data.surname, email: data.email, place: res.place });
      // The form is gone, so focus moves to the sentence that replaced it.
      requestAnimationFrame(() => doneRef.current?.focus());
    });
  };

  return (
    <div className="lm-scene-split">
      <div className="lm-scene-split__grid">
        <div className="lm-scene-split__head">
          <PageHead
            context="Waiting list"
            title="Get in first."
            lede="Foundry opens to all of Imperial soon. Join the list and we'll email you the day it does."
          />
        </div>

        <div className="lm-scene-split__scene">
          <Orbits joined={joined !== null} name={joined ? `${joined.firstName} ${joined.surname}` : ""} />
        </div>

        <div className="lm-scene-split__body">
          {joined ? (
            <Panel tone="lit" size="lg" className="lm-ticket" role="status">
              <h2 ref={doneRef} tabIndex={-1} className="lm-ticket__title">
                You&apos;re on the list, {joined.firstName}.
              </h2>
              <p className="lm-ticket__place">
                <span className="lm-ticket__label">Your place</span>
                <span className="lm-ticket__number">No. {joined.place.toLocaleString("en-GB")}</span>
              </p>
              <p className="lm-ticket__line">
                We&apos;ll email <span className="text-text-primary">{joined.email}</span> when Foundry opens.
              </p>
              <div className="lm-ticket__actions">
                <ButtonLink href="/" variant="ghost" size="md">
                  Back to home
                </ButtonLink>
              </div>
            </Panel>
          ) : (
            <FormSection as="form" ref={formRef} onSubmit={handleSubmit} noValidate aria-label="Join the waiting list">
              {error && <ErrorBanner>{error}</ErrorBanner>}

              <div className="lm-scene-split__pair">
                <Field label="First name" error={fieldErrors.firstName}>
                  <Input
                    id="firstName"
                    type="text"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    maxLength={80}
                    autoComplete="given-name"
                    required
                  />
                </Field>
                <Field label="Surname" error={fieldErrors.surname}>
                  <Input
                    id="surname"
                    type="text"
                    value={surname}
                    onChange={(e) => setSurname(e.target.value)}
                    maxLength={80}
                    autoComplete="family-name"
                    required
                  />
                </Field>
              </div>

              <Field label="Imperial email" hint="@imperial.ac.uk or @ic.ac.uk" error={fieldErrors.email}>
                <Input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  maxLength={254}
                  autoComplete="email"
                  inputMode="email"
                  placeholder="you@imperial.ac.uk"
                  required
                />
              </Field>

              {/* Outside a Field (a checkbox is its own label), so the error sits in a data-invalid wrapper that showFieldErrors can find. */}
              <div data-invalid={fieldErrors.consent ? "" : undefined}>
                <Checkbox
                  id="consent"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  aria-describedby={fieldErrors.consent ? "consent-error" : undefined}
                  aria-invalid={fieldErrors.consent ? true : undefined}
                  label={WAITLIST_CONSENT}
                  hint={
                    <>
                      How we use your details: <Link href="/privacy">privacy policy</Link>.
                    </>
                  }
                  required
                />
                <FieldError id="consent-error">{fieldErrors.consent}</FieldError>
              </div>

              {turnstileConfigured && <TurnstileWidget onToken={setTurnstileToken} />}

              <FormActions>
                <Button type="submit" loading={pending} variant="primary" size="lg" lit>
                  Join the waiting list
                </Button>
              </FormActions>
            </FormSection>
          )}
        </div>
      </div>
    </div>
  );
}
