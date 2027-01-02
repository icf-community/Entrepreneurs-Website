# Azure costs

Board: [#139](https://github.com/icf-community/Entrepreneurs-Website/issues/139)

## What it is

Three background services run on Azure Container Apps in UK South. They used to run on two virtual machines, which were most of the bill and sat almost idle. Moving them should take Azure from about £150 to about £28 a month. That is an estimate from list prices, not a bill.

## How it works

| Service | What it does | Estimate |
|---|---|---|
| `foundry-gateway-app` | Receives photo and CV uploads | £13 |
| `foundry-worker-app` | Reads CVs and GitHub profiles from a queue | £6 |
| AI executor | Runs Foundry AI searches | £4 |
| `icffoundry` registry | Stores the images the three services run | £4 |

- Each keeps one copy running. The gateway and worker start up to three when work arrives.
- The gateway and the worker have separate identities and key vaults on purpose. The gateway opens files from strangers, so it must not be able to reach the database password.
- The services pull their images with their own identities. The AI executor went down in December 2026 because it relied on a token that expired.

## Where it lives

- The full record, with the remaining steps and how to roll back: [container-apps-migration.md](../ops/container-apps-migration.md)
- Set-up: `infra/azure/provision-containerapps.sh` and `infra/azure/provision-ai.sh`
- The web server in front of the gateway: `infra/edge/`
- Deploys: `.github/workflows/deploy-gateway-aca.yml`, `deploy-worker-aca.yml`, `deploy-ai.yml`
- All our running costs: [D8-cost.md](../audits/D8-cost.md). Its Azure lines are out of date (#149).

## Watch out for

- **The old machines are switched off but still there** as a way back (#147). Don't delete them before 5 January 2027, and not if uploads or the worker are unhealthy.
- **A lock stops anything in the resource group being deleted.** Take it off for #147 and put it back afterwards.
- `deploy-gateway.yml`, `deploy-worker.yml` and `infra/vm/` belong to the old machines. Don't extend them.
- A container that can't start is charged at the busy rate, so a broken service costs more than a healthy one.

## How to check it

- Upload a profile photo on the site. That goes through Cloudflare, the gateway and storage.
- Sentry's `cv-worker` and `ai-executor` monitors show whether the other two are alive.
- Azure's cost analysis, grouped by resource, for a full month.
