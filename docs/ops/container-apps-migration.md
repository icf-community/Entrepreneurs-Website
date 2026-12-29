# The gateway and the worker on Azure Container Apps

**Status, 2026-12-29**

| Part | State |
|---|---|
| CV/GitHub worker | **Moved.** `foundry-worker-app` does the work; the three VM units are disabled |
| AI executor | Pulls from the Azure registry, at half its old size. It had been down since 2026-12-13, when its GitHub pull token expired |
| Upload gateway | **Moved.** DNS points `api` at the Container Apps environment (section 4) |
| VMs | Both deallocated, kept for rollback. Delete them on or after 2027-01-05 (section 5) |

## 1. What and why

The two D2s_v3 VMs were most of the Azure bill and averaged under 2% CPU. A Container App costs by the
second for what it reserves and starts more copies when load arrives. Everything stays in UK South
(London). Vercel, Supabase, the storage account, the hostname and every secret value are unchanged.

| Azure, per month before VAT | Before | After |
|---|---|---|
| Two VMs with disks and public IPs | about £139 | gone |
| Gateway (0.5 vCPU / 1 GiB, one warm replica) | | about £13 |
| Worker (0.25 vCPU / 0.5 GiB, one warm replica) | | about £6 |
| AI executor | about £10 | about £4 |
| Image registry (Basic) | | about £4 |
| **Total** | **about £150** | **about £28** |

Before is December 2026's daily cost with the AI executor healthy. After is UK South list prices at the
idle rate, which a warm replica gets while it uses under 0.01 vCPU and receives under 1 kB/s. (A replica
that cannot start is charged the active rate: the AI executor cost £1.38 a day while it was down and
£0.39 when healthy.) Extra replicas cost pennies an hour.

## 2. The setup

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
| Containers | `gateway` (0.4 vCPU / 0.8 GiB) + `edge` (0.1 / 0.2) | `worker` (0.25 / 0.5) |
| Replicas | 1 to 3, another at 4 requests each | 1 to 3, one per job waiting or running (a KEDA rule on `public.jobs`) |
| Ingress | external, Cloudflare IPv4 ranges only | none |
| Identity | `foundry-gateway-id`: Blob Data Contributor on the 3 containers | `foundry-worker-id`: Blob Data Reader on `member-cvs` only |
| Secrets | `foundry-gw-kv` (also holds the origin certificate) | `foundry-wk-kv` |
| Shutdown | 35 s to drain | 90 s to finish the current job |

All three apps pull from `icffoundry.azurecr.io` with their own identities (`AcrPull`), so no pull token
can expire. Two identities and two vaults, as there were two VMs: the gateway parses attacker-supplied
files and must not be able to reach the database password. `infra/edge/nginx.conf` explains how the edge
differs from the VM's nginx.

The VM ran three workers all day for a few jobs a day. The queue rule keeps that capacity and pays for it
only when jobs wait: a second job that arrives while one runs starts a replica within about 30 s.

## 3. What was done and checked (2026-12-17)

- **Images.** The gateway and worker run the exact image the VMs ran (same digest), pushed from the worker
  VM. The AI executor and the edge were built in the registry from their commits (`az acr build`). Trivy:
  both clean. The gateway image has fixable HIGH findings in its OS packages, as it did on the VM; the
  next deploy rebuilds it.
- **Secrets.** Each VM copied its own values into its vault with its own identity and compared them after:
  all identical. No value was printed or left Azure. Neither VM had a Sentry DSN, so neither app does.
- **Worker.** From inside the app: signs in as `cv_worker`, opens a stored CV, OpenAI accepts the key, GitHub
  answers. With the rule set to report three jobs it ran three replicas within 15 s. The VM units then
  finished and stopped cleanly with no job left in `running`.
- **Gateway**, from an address allowed for the test and then removed: health; an upload without a ticket is
  refused; CORS admits the site and nothing else; a post photo, a 24 MP photo, a profile photo and a CV are
  stored; a key cannot be overwritten; a wrong service token is refused; all 13 test files deleted again.
  Eight 12 MP photos at once all succeeded (slowest 15.9 s) as it went from one replica to three. In Docker,
  the VM's 512 MiB limit ran out of memory at four.
- **Visitor address.** The ingress reaches the edge from `100.64.0.0/10`, which `nginx.conf` trusts, so a
  request with `CF-Connecting-IP` is logged and rate-limited as that visitor and a faked `X-Forwarded-For`
  is ignored.
- **Certificate.** The VM's Cloudflare origin certificate (`*.imperialentrepreneurs.com`, to 2041) is in
  `foundry-gw-kv` as `cf-origin` and attached to the environment.

Traffic through Cloudflare to the new gateway was checked on 2026-12-29 (section 4).

## 4. Move the gateway's DNS (done 2026-12-29)

Before the switch, the same steps were run on a temporary hostname (`api-next`) and `smoke-gateway.py`
passed through Cloudflare; it passed again on `api` straight after. The temporary hostname and its records
are gone. Keep the `asuid.api` TXT record. The old `api` address, for rollback, is the gateway VM's public
IP: `az network public-ip show -g foundry-rg -n foundry-gatewayPublicIP --query ipAddress -o tsv`.

The steps, for reference:

1. **Prove ownership.** Add `TXT asuid.api`, DNS only, with the verification id:
   `az containerapp show -g foundry-rg -n foundry-gateway-app --query properties.customDomainVerificationId -o tsv`
2. **Bind the hostname:**
   ```bash
   az containerapp hostname bind -g foundry-rg -n foundry-gateway-app --environment foundry-ai-env \
     --hostname api.imperialentrepreneurs.com --certificate cf-origin
   ```
3. **Switch.** Note the current address of the `api` A record, then change it to the environment's address,
   still **proxied**: `az containerapp env show -g foundry-rg -n foundry-ai-env --query properties.staticIp -o tsv`
4. **Check at once:** upload a profile photo on the site; the edge log shows your own public address first
   on the line; Sentry and Cloudflare's 5xx graph stay quiet.
   ```bash
   az containerapp logs show -g foundry-rg -n foundry-gateway-app --container edge --tail 30 --format text
   ```
   `infra/azure/smoke-gateway.py` does the same checks from a script, but Cloudflare's Bot Fight Mode may
   refuse it.
5. **In the repo:** `deploy-gateway.yml` loses its push trigger, and `deploy-gateway-aca.yml` gets it
   (`server/**`, `infra/edge/**` and its own file).
6. **Stop paying for the VM:** `az vm deallocate -g foundry-rg -n foundry-gateway`. Its disk and address stay.

**Rollback:** put the old address back in the `api` record. It takes effect in seconds while the VM is
running; if it is deallocated, start it first (`az vm start`, about two minutes).

**Worker rollback:** `az vm start -g foundry-rg -n foundry-worker`, then on it
`systemctl enable --now foundry-worker@{1,2,3}`. The app can keep running: workers never share a job.

## 5. Retire the VMs (a week after section 4)

**In Azure:** the `foundry-no-delete` lock on the resource group blocks every delete inside it, role
assignments included. Remove it, do all of this, then put it back
(`az lock create -g foundry-rg -n foundry-no-delete --lock-type CanNotDelete`):
- Delete both VMs with their disks, NICs, public IPs, NSGs and VNets.
- Remove the roles used to copy things on 2026-12-17: the worker VM's `AcrPush` on the registry and
  `Key Vault Secrets Officer` on `foundry-wk-kv`; the gateway VM's `Key Vault Secrets Officer` and
  `Key Vault Certificates Officer` on `foundry-gw-kv`. They stop working when the VMs go, but do not
  disappear.
- Remove the CI identity's two VM roles ("Foundry Gateway Deployer", "Foundry Worker Deployer").

**On GitHub:** delete the `foundry-gateway-ghcr-pull` token and the variables `AZURE_VM_NAME` and
`AZURE_WORKER_VM_NAME`.

**In the repo:** delete `deploy-gateway.yml`, `deploy-worker.yml`, `infra/vm/`, `infra/deploy.sh`,
`infra/deploy-worker.sh`, `infra/azure/provision-worker.sh` and the VM, NSG and VNet parts of
`provision.sh` (keep its storage, lifecycle policy, Vercel principal and budget, which `prod-smoke.yml`
relies on). Rename the two `-aca` workflows. Rewrite the README's VM sections and rows 1, 5 to 9 and 14 of
`secret-rotation.md`. Lower the budget alert from £60 to about £40.

## 6. Day to day

- **Deploy:** the worker on every push to `main` that touches `server/`; the gateway on every push that
  touches `server/` or `infra/edge/`. Each workflow ends by confirming the revision that is running.
- **Logs:** `az containerapp logs show -g foundry-rg -n <app> --container gateway|edge|worker --follow true`,
  or Log Analytics (`ContainerAppConsoleLogs_CL`).
- **Bad deploy:** `az containerapp revision list -g foundry-rg -n <app> -o table`, then activate the previous
  revision and deactivate the bad one.
- **Uploads slow:** give the gateway more, keeping the sum with the edge an allowed size:
  `az containerapp update -g foundry-rg -n foundry-gateway-app --container-name gateway --cpu 0.65 --memory 1.3Gi`
- **Cloudflare changes its ranges:** re-run `provision-containerapps.sh gateway`; it re-applies the current
  list. Remove retired ranges by hand.
- **A secret changes:** `secret-rotation.md`.

**Differences from the VMs:** they ran the containers with a read-only root, no capabilities and a process
limit, which Container Apps does not offer. Both images run as a non-root user, the worker has no ingress,
and the edge is unprivileged.
