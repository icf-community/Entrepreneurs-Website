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
import { Input } from "@/components/ui/Input";
import { CastPlate } from "@/components/waitlist/CastPlate";

type Joined = { firstName: string; email: string };

// The waiting list: the head, the form (or, once joined, a line saying so),
// and the cast plate, which takes the name as it is typed and sets it when
// they join. The look is design-system/waitlist.css.
export default function WaitlistClient() {
  const [firstName, setFirstName] = useState("");
  const [surname, setSurname] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [pouring, setPouring] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  // A token is spent once the server verifies it, even if the join then fails: a new key remounts the widget for a fresh check.
  const [challenge, setChallenge] = useState(0);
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
        setTurnstileToken("");
        setChallenge((n) => n + 1);
        return;
      }
      setPouring(false);
      setJoined({ firstName: parsed.data.firstName, email: parsed.data.email });
      // The form is gone, so focus moves to the sentence that replaced it.
      requestAnimationFrame(() => doneRef.current?.focus());
    });
  };

  // The stream runs while either name field has focus.
  const pour = { onFocus: () => setPouring(true), onBlur: () => setPouring(false) };

  return (
    <div className="wl">
      <div className="wl__grid">
        <div className="wl__head">
          {joined ? (
            <div role="status">
              <h1 ref={doneRef} tabIndex={-1} className="wl__title">
                You&apos;re on the list, {joined.firstName}
              </h1>
              <p className="wl__lede">
                We&apos;ll email <strong>{joined.email}</strong> the day Foundry opens to everyone.
              </p>
            </div>
          ) : (
            <>
              <h1 className="wl__title">Something is being forged at Imperial</h1>
              <p className="wl__lede">
                Foundry opens to every Imperial student soon. Put your name down and we&apos;ll email you the day it does.
              </p>
            </>
          )}
        </div>

        <div className="wl__plate">
          <CastPlate firstName={firstName} surname={surname} pouring={pouring} cast={joined !== null} />
        </div>

        <div className="wl__body">
          {joined ? (
            <div className="wl__actions">
              <ButtonLink href="/" variant="ghost" size="md">
                Back to home
              </ButtonLink>
            </div>
          ) : (
            <form ref={formRef} onSubmit={handleSubmit} noValidate aria-label="Join the waiting list" className="wl__form">
              {error && <ErrorBanner>{error}</ErrorBanner>}

              <div className="wl__pair">
                <Field label="First name" error={fieldErrors.firstName}>
                  <Input
                    id="firstName"
                    type="text"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    {...pour}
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
                    {...pour}
                    maxLength={80}
                    autoComplete="family-name"
                    required
                  />
                </Field>
              </div>

              <Field label="Imperial email" error={fieldErrors.email}>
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
                      How we use your details: <Link href="/privacy">privacy policy</Link>
                    </>
                  }
                  required
                />
                <FieldError id="consent-error">{fieldErrors.consent}</FieldError>
              </div>

              {turnstileConfigured && <TurnstileWidget key={challenge} onToken={setTurnstileToken} />}

              <div className="wl__actions">
                <Button type="submit" loading={pending} variant="primary" size="lg">
                  Join the waiting list
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
