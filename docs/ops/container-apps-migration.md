# Moving the gateway and the worker to Azure Container Apps

**Status (2026-12-12): the code is written and tested without Azure; nothing has been run in Azure.**
The two VMs still serve everything, and merging this branch changes nothing in production: the new
deploy workflows are manual-only. Section 8 lists exactly what was tested and what still needs the
production subscription.

## 1. What and why

The upload gateway (`foundry-gateway` VM) and the CV/GitHub worker (`foundry-worker` VM) move to
Azure Container Apps, into the environment the AI executor already uses (`foundry-ai-env`, UK South).
Vercel, Supabase, the storage account and its three containers, and the `api.imperialentrepreneurs.com`
hostname do not change. Neither do the secret values, so Vercel needs no edit.

Why: the two D2s_v3 VMs are about 90% of the Azure bill and sit at under 2% CPU on average. A
Container App costs by the second for what it reserves and scales out when load arrives. Nothing in
the application code changes: the Python side touches Azure only in `server/app/storage.py`, and it
already authenticates with a managed identity.

| Azure, per month before VAT | Today (Nov) | After |
|---|---|---|
| Two VMs, disks, public IPs, network | about £141 | gone |
| Gateway app (0.75 vCPU / 1.5 GiB, one warm replica) | | about £15 |
| Worker app (0.5 vCPU / 1 GiB) | | about £10 |
| AI executor (already there) | about £12 | about £12 |
| Key Vaults, logs | | £1–2 |
| **Total** | **about £141** | **about £40 (range £30–50)** |

List prices and the December usage pattern; the first full month on Container Apps is the real
number (Cost Management, group by resource). A gateway replica beyond the first costs pennies an hour
while it exists (about 2p idle, up to about 6p busy). Engineering time was valued as free.

## 2. Target setup

```
Browser ─▶ Cloudflare ─▶ Container Apps ingress ─▶ ┌─ replica ──────────────────────────────┐
            (Turnstile,    (TLS with the Cloudflare │ edge (nginx :8080) ─▶ gateway           │──▶ Blob
             Full strict)   origin cert; admits     │  flood guard, 10 MB    127.0.0.1:8000   │    (identity)
                            only Cloudflare ranges) │  cap, real visitor IP  (unchanged)      │
                                                    └─────────────────────────────────────────┘
Supabase ◀── foundry-worker-app (no ingress, python -m app.worker, same image as the gateway)
```

| | `foundry-gateway-app` | `foundry-worker-app` |
|---|---|---|
| Containers | `gateway` (0.5 vCPU / 1 GiB) + `edge` (0.25 / 0.5) | `worker` (0.5 / 1) |
| Replicas | 1 to 3, scales on 10 concurrent requests each | 1 (like `foundry-worker@1`) |
| Ingress | external, Cloudflare IPv4 ranges only | none |
| Identity | `foundry-gateway-id`: Blob Data Contributor on the 3 containers | `foundry-worker-id`: Blob Data Reader on `member-cvs` only |
| Secrets | `foundry-gw-kv` (Key Vault references) | `foundry-wk-kv` |
| Shutdown | 35 s to drain | 90 s to finish the current job |

Two identities and two vaults, as there were two VMs: the gateway parses attacker-supplied files and
must not be able to reach the database password. The edge is the VM's nginx config reduced to what
still applies (`infra/edge/nginx.conf` explains each difference).

## 3. What is on the branch

| File | What it is |
|---|---|
| `infra/edge/` | the edge container: `nginx.conf`, `Dockerfile`, `test.sh` (a Docker test of its behaviour) |
| `infra/azure/provision-containerapps.sh` | owner-run: vaults, identities, role grants, both apps. Idempotent |
| `infra/azure/smoke-gateway.py` | checks a running gateway from outside, including a real upload |
| `.github/workflows/deploy-gateway-aca.yml`, `deploy-worker-aca.yml` | deploys to the new apps. Manual-only until cutover |
| `.github/workflows/edge-image.yml` | builds, tests and scans the edge image on PRs |

Deliberately not changed: `infra/vm/`, `deploy-gateway.yml`, `deploy-worker.yml`, `provision.sh`,
`provision-worker.sh`, the README's VM sections, `secret-rotation.md`. They describe production until
section 6.

## 4. Before you start

1. **Sign in to the right subscription.** `az login`, then `az account set --subscription <id>`, then
   `az group exists -n foundry-rg` must print `true`. (The CLI on the machine that wrote this was signed
   in to a different subscription, which is why nothing here has touched Azure.)
2. You need Owner on `foundry-rg` (or Contributor plus User Access Administrator): the script creates role
   assignments.
3. **Supabase Network Restrictions must be off** (Dashboard, Database, Network Restrictions). A VM had a
   fixed address; a Container App's outbound address is shared and can change, so an allow-list would cut
   the worker off. Nothing in the repo says one exists, but the dashboard was not checked.
4. A GitHub token with `read:packages` only, for pulling the private images (the same kind the VMs use).
5. Cloudflare access: add DNS records and create an Origin Server certificate.
6. `jq` and `curl` installed.

## 5. The move, in order

### A. Merge and publish the images (20 minutes)

1. Merge the branch. Nothing deploys.
2. Actions, **Deploy gateway (Container Apps)**, Run workflow, tick **publish_only**. This pushes
   `foundry-gateway:<sha>` and `foundry-edge:<content hash>` and `:latest` to GHCR. The first push of the
   `foundry-edge` package needs the repo link that the workflow's image label sets; if GHCR says
   `denied`, link the package to the repo under Package settings.

### B. Provision (about an hour)

Copy what the VMs run today, so nothing is retyped or drifts:

```bash
az vm run-command invoke -g foundry-rg -n foundry-gateway --command-id RunShellScript \
  --scripts 'cat /etc/foundry/gateway.env' --query 'value[0].message' -o tsv > gateway.env
az vm run-command invoke -g foundry-rg -n foundry-worker --command-id RunShellScript \
  --scripts 'cat /etc/foundry/worker.env' --query 'value[0].message' -o tsv > worker.env
chmod 600 gateway.env worker.env
```

Then run it (the script shows the subscription and asks before doing anything):

```bash
export GHCR_USERNAME=<your github username>
read -rs GHCR_TOKEN && export GHCR_TOKEN          # paste the read:packages token; nothing is echoed
export DEPLOY_APP_ID=<the repo variable AZURE_CLIENT_ID>   # lets CI deploy to the new apps
GATEWAY_ENV_FILE=./gateway.env WORKER_ENV_FILE=./worker.env infra/azure/provision-containerapps.sh all
rm gateway.env worker.env                          # they held live secrets
```

Secrets go to Key Vault from a 0600 temp file and are never printed or put on a command line. A secret
that already exists is never overwritten. An unknown key in an env file stops the run, so nothing is
silently dropped.

Then set the GitHub **environment** variables (Settings, Environments, production):
`AZURE_GATEWAY_APP_NAME=foundry-gateway-app`, `AZURE_WORKER_APP_NAME=foundry-worker-app`. Run **Deploy
gateway (Container Apps)** and **Deploy worker (Container Apps)** once each, so the apps move from
`:latest` to the commit's image. Each finishes by confirming the revision that is running.

### C. Checks before any traffic (these are the unknowns)

None of these need production traffic. If one fails, the fix is named.

| # | Check | How | If it fails |
|---|---|---|---|
| C1 | Both apps run | the deploy workflows end green; `az containerapp revision list -g foundry-rg -n foundry-gateway-app -o table` | read the system log: `az containerapp logs show -g foundry-rg -n <app> --type system` |
| C2 | Key Vault references resolve | the revision starts; no "secret" errors in the system log | the identity lacks Key Vault Secrets User, or the role has not propagated (wait, then `az containerapp revision restart`) |
| C3 | Two containers share localhost | `GET /health` through the ingress (check D4) returns 200: that is edge to gateway over `127.0.0.1:8000` | if the platform does not share the network namespace, the edge cannot be a sidecar: move nginx's job into the gateway image |
| C4 | The worker reaches Supabase and polls | `az containerapp logs show -g foundry-rg -n foundry-worker-app --container worker --tail 50`; Sentry cron `cv-worker` checks in | Supabase Network Restrictions, or a wrong `DATABASE_URL` (it must be the session pooler, as `cv_worker`) |
| C5 | The grace periods took | `az containerapp show -g foundry-rg -n foundry-worker-app --query properties.template.terminationGracePeriodSeconds` prints 90 (gateway: 35) | set it with `--termination-grace-period` |
| C6 | CI can deploy | the deploy workflows in B were green | `AuthorizationFailed ... assign/action` means the CI identity needs Managed Identity Operator on the app's identity; `DEPLOY_APP_ID` does this, or run next-steps item 2 |

Running two workers at once is safe (jobs are claimed with `for update skip locked`, and the reaper
requeues a stalled job), so C4 can be checked while the VM worker is still up.

### D. Test the gateway through Cloudflare (parallel run)

The new app answers only Cloudflare, so test it through a proxied hostname of its own,
`api-next.imperialentrepreneurs.com`, while real traffic stays on the VM.

1. **Origin certificate.** Cloudflare, SSL/TLS, Origin Server, Create Certificate: RSA, hostnames
   `api.imperialentrepreneurs.com` and `api-next.imperialentrepreneurs.com`. Save `origin.pem` and
   `origin.key`, then:
   ```bash
   PFX_PASSWORD=$(openssl rand -base64 18)
   openssl pkcs12 -export -in origin.pem -inkey origin.key -out origin.pfx -passout pass:"$PFX_PASSWORD"
   az containerapp env certificate upload -g foundry-rg -n foundry-ai-env \
     --certificate-name cf-origin --certificate-file origin.pfx --password "$PFX_PASSWORD"
   rm origin.pfx origin.key
   ```
   The SSL/TLS mode for the zone must be **Full (strict)** (it already is for the VM).
2. **DNS (Cloudflare).** `TXT asuid.api-next` = the domain verification id, DNS only. `CNAME api-next` = the
   app address, **proxied**. The script prints both values at the end of the gateway step; or
   `az containerapp show -g foundry-rg -n foundry-gateway-app --query "{fqdn:properties.configuration.ingress.fqdn, verification:properties.customDomainVerificationId}"`.
3. **Bind it:**
   ```bash
   az containerapp hostname bind -g foundry-rg -n foundry-gateway-app \
     --hostname api-next.imperialentrepreneurs.com --certificate cf-origin --environment foundry-ai-env
   ```
   If this complains it cannot validate the CNAME (a proxied record resolves to Cloudflare), turn the
   `api-next` record grey (DNS only) for the bind, then proxied again.
4. **Smoke test:**
   ```bash
   export UPLOAD_TICKET_SECRET=$(az keyvault secret show --vault-name foundry-gw-kv --name upload-ticket-secret --query value -o tsv)
   export SERVICE_TOKEN=$(az keyvault secret show --vault-name foundry-gw-kv --name service-token --query value -o tsv)
   python3 infra/azure/smoke-gateway.py https://api-next.imperialentrepreneurs.com
   ```
   It uploads one small image and deletes it again. A Cloudflare 403 page instead of JSON is Bot Fight
   Mode refusing a script: run it from a home connection.
5. **Real visitor address.** The flood guard keys on it, so this matters more than any other check here:
   ```bash
   az containerapp logs show -g foundry-rg -n foundry-gateway-app --container edge --tail 30 --format text
   ```
   Each request line starts with **your public IP**, then `peer=` (a private address) and `cf=` (your
   public IP again). If the first field is the peer, the ingress's address is outside the ranges in
   `set_real_ip_from` in `infra/edge/nginx.conf`: add its range, redeploy, and recheck. Until this is
   right, the guard would throttle every visitor as one client.
6. **Rate-limit sanity.** `infra/edge/test.sh` proves the 10 r/s, burst 300 behaviour in Docker. Here,
   confirm `peer=` and `cf=` and you have confirmed the only thing Docker could not.

### E. Cut the gateway over (30 minutes, a quiet hour)

1. Add the real hostname: `TXT asuid.api` (same verification id), then
   `az containerapp hostname bind ... --hostname api.imperialentrepreneurs.com --certificate cf-origin ...`.
2. In Cloudflare, note the current `api` A record (the VM's address), delete it, and add `CNAME api` to
   the app address, **proxied**. A few seconds of gap is expected.
3. At once: `python3 infra/azure/smoke-gateway.py https://api.imperialentrepreneurs.com`; watch the edge
   and gateway logs, Sentry, and an upload from the real site (a profile photo).
4. Vercel needs nothing: `UPLOAD_GATEWAY_URL` is the same hostname, the secrets are the same.

**Rollback:** in Cloudflare, put the A record back. It takes effect in seconds and the VM is still
running and deployed.

### F. Cut the worker over

Any time after C4 passes:

```bash
az vm run-command invoke -g foundry-rg -n foundry-worker --command-id RunShellScript \
  --scripts 'systemctl disable --now foundry-worker@1'
```

It finishes the job it is on (90 s). Then watch jobs drain and `cv-worker` keep checking in.

**Rollback:** `systemctl enable --now foundry-worker@1` on the VM, then
`az containerapp revision deactivate -g foundry-rg -n foundry-worker-app --revision <active revision>`.

### G. Soak (one week)

Keep both VMs running and deployed by the old workflows. Push server changes to the new apps by
dispatching the two `(Container Apps)` workflows. Each day: Sentry, the Cloudflare 5xx graph, the
edge logs for `429`s from real visitors, and Cost Management by resource. Tune from what you see:
`az containerapp update -g foundry-rg -n foundry-gateway-app --container-name gateway --cpu 1.0 --memory 2.0Gi`
if a burst of uploads runs slowly (the sum with the edge must stay an allowed size).

## 6. Retire the VMs (a separate PR, after the soak)

**In the repo:**
- Delete `deploy-gateway.yml` and `deploy-worker.yml`. Rename the two `-aca` workflows to those names
  and give them the push trigger the VM ones had:
  ```yaml
  on:
    push:
      branches: [main]
      paths: ['server/**', 'infra/edge/**', '.github/workflows/deploy-gateway.yml']   # worker: 'server/**' and its own file
    workflow_dispatch:
  ```
  (keep `publish_only` on the gateway one).
- Delete `infra/vm/`, `infra/deploy.sh`, `infra/deploy-worker.sh`, `infra/azure/provision-worker.sh`, and
  the VM, NSG and VNet parts of `infra/azure/provision.sh`. Keep its storage, containers, lifecycle
  policy, Vercel service principal and budget: `check-lifecycle-policy.sh` and `prod-smoke.yml` still
  rely on them.
- Rewrite the README's "First run", "Every deploy", "What holds this together", "Ongoing", "Auto-deploy"
  and "Rollback" for Container Apps; update `docs/ops/secret-rotation.md` (the VM env files become Key
  Vault secrets: set the new version, then `az containerapp revision restart`); update the D8 cost doc.

**In Azure:**
- The resource group has a `foundry-no-delete` lock (`provision.sh`), which also blocks deleting anything
  inside it. Remove it, delete the two VMs with their disks, NICs, public IPs, NSG and VNet, then put it
  back: `az lock create -g foundry-rg -n foundry-no-delete --lock-type CanNotDelete`.
- Remove the CI identity's VM-scoped role assignments and the "Foundry Worker Deployer" custom role, and
  the repo variables `AZURE_VM_NAME` and `AZURE_WORKER_VM_NAME`.
- Cost Management a month later: the two VM lines are gone and the total is near section 1's.

## 7. Day to day afterwards

- **Deploy:** push to `main` (once retired); each workflow ends by confirming what is running.
- **Logs:** `az containerapp logs show -g foundry-rg -n foundry-gateway-app --container gateway|edge --follow true`
  (also in Log Analytics; set a daily cap on that workspace so a noisy deploy cannot surprise the bill).
- **Bad deploy:** `az containerapp revision list -g foundry-rg -n <app> -o table`, then
  `az containerapp revision activate ... --revision <previous>` and deactivate the bad one, as for the AI
  executor.
- **Cloudflare publishes new IP ranges:** re-run `infra/azure/provision-containerapps.sh gateway`; it
  re-applies the current list. Remove retired ranges by hand (`az containerapp ingress access-restriction`).
- **Rotate a secret:** `az keyvault secret set --vault-name foundry-gw-kv --name upload-ticket-secret ...`
  (it must still equal Vercel's `UPLOAD_TICKET_SECRET`), then
  `az containerapp revision restart -g foundry-rg -n foundry-gateway-app --revision <active>`.
- **If `provision-containerapps.sh` stops half-way:** run it again. If `az containerapp create` failed
  after the app appeared, delete the app (`az containerapp delete -g foundry-rg -n <app>`) and run it
  again; vaults, identities, grants and secrets are kept.

## 8. What was tested, and what was not

**Tested on a laptop, with no Azure:**

| What | How |
|---|---|
| The edge: valid config; the gateway sees the Cloudflare-reported visitor address, a client-supplied `X-Forwarded-For` is replaced, `Host` passes through; `/health` stays out of the log; a 9 MB upload goes through and an 11 MB one gets 413; the flood guard serves 301 of 400 at once and refuses the rest with 429, per visitor, another visitor unaffected | `infra/edge/test.sh` in Docker, with a stand-in gateway sharing the edge's network namespace |
| The provisioning script | against a stub `az`: a fresh run, a second run (creates nothing, never overwrites a secret), an unknown env key, missing values, a declined prompt, the wrong subscription, a bad Cloudflare list. No secret value appeared in the script's output or in any recorded call; secret temp files were mode 600; a `$$` in a password was not shell-expanded. shellcheck clean |
| The two app definitions | through the Azure CLI's own `--yaml` parser: every key survives (a typo'd key is dropped silently, and the check catches that) |
| The workflows | actionlint clean; the revision-verification and "is this container already current" logic against sample Azure responses, including a missing container, a stale edge, an inactive revision |
| `smoke-gateway.py` | against the real gateway app with only Azure Blob swapped for memory: passes; fails on a wrong secret and on a disallowed origin |

**Not tested, because it needs the production subscription** (each has a check in section 5):
that Azure accepts the app definitions (resource-level validation), Key Vault references resolving,
the user-assigned identity reaching Blob (`AZURE_CLIENT_ID` selects it), the two containers sharing
localhost on the platform, the ingress restrictions with Cloudflare in front, binding a custom domain
behind a proxied record, the grace periods being honoured, the ingress's real peer addresses (check D5),
Supabase accepting the worker from Container Apps, the CI identity's role being enough, and an 8 MB
upload through Cloudflare end to end.

**Differences accepted:** the VM ran the containers with a read-only root, dropped capabilities and a
process limit. Container Apps offers no equivalent settings. Both images run as a non-root user, the
worker has no ingress, and the edge is unprivileged. Cloudflare's IPv4 ranges only, as the VM's network
rule did. A pull token for GHCR is stored as a Container Apps secret, not in Key Vault (a Key Vault
reference as a registry password could not be confirmed).
