#!/usr/bin/env bash
#
# Foundry · Azure provisioning for the upload gateway and the CV/GitHub
# worker on Azure Container Apps (the replacement for the two VMs; the whole
# move is described in docs/ops/container-apps-migration.md).
#
# OWNER-RUN. Nothing in the repo runs this. Read the runbook first: it lists
# what to test before this runs and what to do after.
#
#   ./provision-containerapps.sh registry         the image registry; run it first, then push the images
#   GATEWAY_IMAGE=... ./provision-containerapps.sh worker
#   GATEWAY_IMAGE=... EDGE_IMAGE=... ./provision-containerapps.sh gateway
#   ./provision-containerapps.sh --print-only     just print the next steps
#
# Creates, in the existing resource group and the existing Container Apps
# environment (foundry-ai-env, UK South, made by provision-ai.sh):
#
#   registry * icffoundry: an Azure Container Registry (Basic, UK South). The
#              apps pull from it with their own identities (AcrPull), so there
#              is no pull token to expire. GitHub's registry needs one, because
#              org policy keeps the packages private, and the AI executor went
#              down on 2026-12-13 when its token lapsed.
#   gateway  * foundry-gateway-id: Storage Blob Data Contributor on the three
#              containers (what the VM's identity has today) and Key Vault
#              Secrets User on its own vault, nothing else.
#            * foundry-gw-kv: UPLOAD_TICKET_SECRET, SERVICE_TOKEN, and the
#              Sentry DSN if there is one.
#            * foundry-gateway-app: two containers in one replica (the
#              gateway, and the nginx edge from infra/edge in front of it),
#              external ingress that admits only Cloudflare's IPv4 ranges,
#              autoscale 1 to 3 on concurrent requests, 35 s to drain.
#   worker   * foundry-worker-id: Storage Blob Data Reader on member-cvs ONLY
#              and Key Vault Secrets User on its own vault.
#            * foundry-wk-kv: DATABASE_URL (the cv_worker role),
#              OPENAI_API_KEY, GITHUB_TOKEN_ENCRYPTION_KEY,
#              GITHUB_OAUTH_CLIENT_SECRET, and the Sentry DSN if there is one.
#            * foundry-worker-app: no ingress, `python -m app.worker`, one
#              replica and up to three while jobs queue (the VM ran three all
#              the time), 90 s to finish a job on shutdown.
#
# Two identities and two vaults, not one of each: the same least-privilege
# split the two VMs have. The gateway parses attacker-supplied files; a bug
# there must not be able to reach the database password.
#
# SECRETS. A secret already in the vault is used as it is and never
# overwritten. (In December 2026 each VM copied its own into the vault with its
# own identity, so no value ever left Azure.) One that is missing comes from the
# env file below or a silent prompt, goes to Key Vault from a 0600 temp file,
# never onto a command line, and is never printed. The env file also carries
# the plain settings, such as ALLOWED_ORIGINS.
#
#   GATEWAY_ENV_FILE=./gateway.env ./provision-containerapps.sh gateway
#   WORKER_ENV_FILE=./worker.env   ./provision-containerapps.sh worker
#
# It does NOT touch the VMs, DNS, Cloudflare, Vercel or GitHub.
#
# SAFE TO RE-RUN. Every step checks for what it is about to create. Re-running
# the gateway step also re-applies Cloudflare's current IP ranges, the
# equivalent of re-running provision.sh for the VM's network rule.
#
# Requires: az CLI logged in to the RIGHT subscription (this script shows it
# and asks), jq, curl, and provision.sh and provision-ai.sh already run (same
# resource group, same environment).
set -euo pipefail
umask 077

# ─── Settings ───────────────────────────────────────────────────────
# Override any of these from the environment.
RG="${RG:-foundry-rg}"
LOC="${LOC:-uksouth}"
ENV_NAME="${ENV_NAME:-foundry-ai-env}"
SA="${SA:-}"                       # storage account; found from $RG when unset

GATEWAY_APP="${GATEWAY_APP:-foundry-gateway-app}"
GATEWAY_IDENTITY="${GATEWAY_IDENTITY:-foundry-gateway-id}"
GATEWAY_KV="${GATEWAY_KV:-foundry-gw-kv}"
WORKER_APP="${WORKER_APP:-foundry-worker-app}"
WORKER_IDENTITY="${WORKER_IDENTITY:-foundry-worker-id}"
WORKER_KV="${WORKER_KV:-foundry-wk-kv}"

REGISTRY="${REGISTRY:-icffoundry}"

# What to create the apps with, already pushed to the registry and pinned to a
# commit (the edge: to the content of infra/edge). Later deploys come from the
# deploy workflows, which pin the same way.
GATEWAY_IMAGE="${GATEWAY_IMAGE:-}"
EDGE_IMAGE="${EDGE_IMAGE:-}"

# The sum for a replica must be one of the sizes Container Apps offers (0.25
# vCPU / 0.5 GiB, 0.5 / 1, 0.75 / 1.5, ...). The worker gets the 512 MiB its VM
# unit allowed it; the gateway container gets more than the 512 MiB it had.
GATEWAY_CPU="${GATEWAY_CPU:-0.4}";  GATEWAY_MEMORY="${GATEWAY_MEMORY:-0.8Gi}"
EDGE_CPU="${EDGE_CPU:-0.1}";        EDGE_MEMORY="${EDGE_MEMORY:-0.2Gi}"
WORKER_CPU="${WORKER_CPU:-0.25}";   WORKER_MEMORY="${WORKER_MEMORY:-0.5Gi}"
GATEWAY_MIN="${GATEWAY_MIN:-1}";    GATEWAY_MAX="${GATEWAY_MAX:-3}"
# Requests per replica before another starts. A phone photo needs about 85 MiB
# and 2.5 s while it is re-encoded, so a replica holds about seven at once. (The
# VM's 512 MiB held three: four at once ran it out of memory.)
GATEWAY_CONCURRENCY="${GATEWAY_CONCURRENCY:-4}"
WORKER_MIN="${WORKER_MIN:-1}";      WORKER_MAX="${WORKER_MAX:-3}"
# One replica per job waiting or running. Counting the running ones is what
# starts a third replica while two are busy, and keeps a busy one alive. The
# claim is `for update skip locked`, so replicas never share a job.
WORKER_QUEUE_SQL="select count(*) from public.jobs where status = 'running' or (status = 'pending' and next_attempt_at <= now())"

# The three blob containers. The literal names must match provision.sh and the
# blob_deletion_queue.container CHECK constraint.
POST_CONTAINER="${POST_CONTAINER:-post-images}"
AVATAR_CONTAINER="${AVATAR_CONTAINER:-profile-pictures}"
CV_CONTAINER="${CV_CONTAINER:-member-cvs}"

# Optional: the GitHub OIDC app registration's client id (the repo variable
# AZURE_CLIENT_ID). When set, it is granted rights to push images and deploy.
DEPLOY_APP_ID="${DEPLOY_APP_ID:-}"

# Which keys the env files may hold. An unknown key stops the run rather than
# being silently dropped, the same fail-loud stance as server/app/config.py.
GATEWAY_SECRET_KEYS="UPLOAD_TICKET_SECRET SERVICE_TOKEN SENTRY_DSN"
GATEWAY_PLAIN_KEYS="AZURE_STORAGE_ACCOUNT AZURE_BLOB_CONTAINER AZURE_AVATAR_CONTAINER AZURE_CV_CONTAINER ALLOWED_ORIGINS MAX_UPLOAD_BYTES MAX_DOCUMENT_BYTES UPLOAD_TICKET_REQUIRE_AUDIENCE GATEWAY_WORKERS GATEWAY_TIMEOUT GATEWAY_MAX_REQUESTS GATEWAY_LOG_LEVEL SENTRY_ENVIRONMENT"
WORKER_SECRET_KEYS="DATABASE_URL OPENAI_API_KEY GITHUB_TOKEN_ENCRYPTION_KEY GITHUB_OAUTH_CLIENT_SECRET SENTRY_DSN"
WORKER_PLAIN_KEYS="AZURE_STORAGE_ACCOUNT AZURE_CV_CONTAINER GITHUB_OAUTH_CLIENT_ID SENTRY_ENVIRONMENT"

say()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
ok()   { printf '    \033[0;32m✓\033[0m %s\n' "$*"; }
skip() { printf '    \033[0;90m·\033[0m %s\n' "$*"; }
die()  { printf '\n\033[0;31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }

TMPFILES=()
cleanup() { [[ ${#TMPFILES[@]} -eq 0 ]] || rm -f "${TMPFILES[@]}"; }
trap cleanup EXIT

next_steps() {
  cat <<EOF

Next steps (owner), in the order docs/ops/container-apps-migration.md gives them:
  1. Let CI push and deploy (skip if DEPLOY_APP_ID was set when you ran this):
       az role assignment create --assignee <AZURE_CLIENT_ID> --role AcrPush \\
         --scope \$(az acr show -n $REGISTRY --query id -o tsv)
       az role assignment create --assignee <AZURE_CLIENT_ID> --role "Container Apps Contributor" \\
         --scope \$(az containerapp show -g $RG -n <app> --query id -o tsv)
       az role assignment create --assignee <AZURE_CLIENT_ID> --role "Managed Identity Operator" \\
         --scope \$(az identity show -g $RG -n <identity> --query id -o tsv)
  2. The gateway's custom domain, the origin certificate, the parallel run and the cutover: the runbook.
EOF
}

# ─── Arguments ──────────────────────────────────────────────────────
TARGET=""
PRINT_ONLY=false
for arg in "$@"; do
  case "$arg" in
    registry|gateway|worker) TARGET="$arg" ;;
    --print-only)       PRINT_ONLY=true ;;
    *) die "Unknown argument '$arg'. Usage: $0 registry|gateway|worker [--print-only]" ;;
  esac
done
if $PRINT_ONLY; then next_steps; exit 0; fi
[[ -n "$TARGET" ]] || die "Say what to provision. Usage: $0 registry|gateway|worker [--print-only]"

# ─── Preflight ──────────────────────────────────────────────────────
command -v az   >/dev/null || die "az CLI not found. brew install azure-cli"
command -v jq   >/dev/null || die "jq not found. brew install jq"
command -v curl >/dev/null || die "curl not found."
ACCOUNT_JSON=$(az account show -o json 2>/dev/null) || die "Not logged in. Run: az login"
say "Subscription"
printf '    %s\n    %s\n' "$(jq -r .name <<<"$ACCOUNT_JSON")" "$(jq -r .id <<<"$ACCOUNT_JSON")"
read -rp $'\n    Provision into THIS subscription? [y/N] ' reply || reply=n   # no answer is a no
[[ "$reply" == "y" || "$reply" == "Y" ]] || die "Aborted. Switch with: az account set --subscription <id>"
az group show -n "$RG" >/dev/null 2>&1 \
  || die "Resource group $RG not found in this subscription. Wrong subscription? az account set --subscription <id>"
az extension add --name containerapp --upgrade --only-show-errors >/dev/null
ENV_ID=$(az containerapp env show -n "$ENV_NAME" -g "$RG" --query id -o tsv 2>/dev/null) \
  || die "Container Apps environment $ENV_NAME not found. Run provision-ai.sh first (it creates it)."

if [[ -z "$SA" ]]; then
  SA_COUNT=$(az storage account list -g "$RG" --query "length(@)" -o tsv)
  [[ "$SA_COUNT" == "1" ]] || die "Expected exactly one storage account in $RG, found $SA_COUNT. Set SA=<name>."
  SA=$(az storage account list -g "$RG" --query "[0].name" -o tsv)
fi
SA_ID=$(az storage account show -n "$SA" -g "$RG" --query id -o tsv)
printf '    storage account  %s\n    environment      %s\n' "$SA" "$ENV_NAME"

NEW_GRANT=0   # set when a role assignment is created, so the app waits for it to take effect

# ─── Helpers ────────────────────────────────────────────────────────
ensure_vault() { # name -> sets KV_ID, KV_URI
  local name="$1"
  if az keyvault show -n "$name" -g "$RG" >/dev/null 2>&1; then skip "vault $name exists"; else
    az keyvault create -n "$name" -g "$RG" -l "$LOC" --enable-rbac-authorization true --only-show-errors >/dev/null
    ok "created vault $name (RBAC authorisation)"
  fi
  KV_ID=$(az keyvault show -n "$name" -g "$RG" --query id -o tsv)
  KV_URI=$(az keyvault show -n "$name" -g "$RG" --query properties.vaultUri -o tsv)
}

ensure_identity() { # name -> sets ID_ID, ID_PRINCIPAL, ID_CLIENT
  local name="$1"
  if az identity show -n "$name" -g "$RG" >/dev/null 2>&1; then skip "identity $name exists"; else
    az identity create -n "$name" -g "$RG" -l "$LOC" --only-show-errors >/dev/null
    ok "created identity $name"
  fi
  ID_ID=$(az identity show -n "$name" -g "$RG" --query id -o tsv)
  ID_PRINCIPAL=$(az identity show -n "$name" -g "$RG" --query principalId -o tsv)
  ID_CLIENT=$(az identity show -n "$name" -g "$RG" --query clientId -o tsv)
}

assign_role() { # principal-object-id  principal-type  role  scope  label
  local principal="$1" ptype="$2" role="$3" scope="$4" label="$5"
  # Filtering on principalId is what proves a grant: `--assignee` alone has
  # reported success for a grant that was not there (see provision.sh).
  if [[ -n "$(az role assignment list --scope "$scope" \
       --query "[?principalId=='$principal' && roleDefinitionName=='$role'].id" -o tsv)" ]]; then
    skip "$label: already has $role"
  else
    az role assignment create --assignee-object-id "$principal" --assignee-principal-type "$ptype" \
      --role "$role" --scope "$scope" --only-show-errors >/dev/null
    NEW_GRANT=1
    ok "$label: granted $role"
  fi
}

container_scope() { printf '%s/blobServices/default/containers/%s' "$SA_ID" "$1"; }

ME=""
grant_me_secrets_officer() { # vault-id vault-name: secrets in an RBAC vault need a data-plane role, even for the owner
  if [[ -z "$ME" ]]; then
    ME=$(az ad signed-in-user show --query id -o tsv 2>/dev/null) \
      || die "Could not read your Entra object id. Sign in as a user (az login), not a service principal."
  fi
  assign_role "$ME" User "Key Vault Secrets Officer" "$1" "you on the vault"
  # A fresh grant takes a minute or two to reach the vault. Until it does, every
  # secret looks missing, so wait until a read works.
  local n=0
  until az keyvault secret list --vault-name "$2" -o none 2>/dev/null; do
    n=$((n + 1))
    (( n < 20 )) || die "Cannot read $2. Check your role on it (Key Vault Secrets Officer) and try again."
    printf '    waiting for the vault role to take effect (%d/20)\n' "$n"
    sleep 15
  done
}

# Env-file reading. Only lines shaped KEY=value count, so a copy made with
# `az vm run-command` (which wraps the file in "[stdout]" headers) works as is.
have_secret() { az keyvault secret show --vault-name "$1" --name "$2" -o none 2>/dev/null; }

ensure_secret() { # vault KEY [optional] -> keeps the vault's value; else the env file or a prompt
  local vault="$1" key="$2" need="${3:-required}" name value
  name=$(kv_name "$key")
  if have_secret "$vault" "$name"; then skip "$name already in $vault (never overwritten)"; return; fi
  value=$(secret_value "$key" "$need")
  [[ -z "$value" ]] || put_secret "$vault" "$name" "$value"
}

ENV_FILE=""
ev() { # last KEY=value in the env file, or nothing
  [[ -n "$ENV_FILE" ]] || return 0
  tr -d '\r' < "$ENV_FILE" | grep -E "^$1=" | tail -1 | cut -d= -f2- || true
}

check_env_file() { # file known-key...
  local f="$1" key; shift
  while IFS= read -r key; do
    case " $* " in
      *" $key "*) ;;
      *) die "$f has $key, which this script does not know. Add it to the key lists at the top of this script, or remove it from the file, so nothing is silently dropped." ;;
    esac
  done < <(tr -d '\r' < "$f" | grep -oE '^[A-Z][A-Z0-9_]*=' | tr -d '=' | sort -u)
}

secret_value() { # KEY [required|optional] -> value from the env file, else a silent prompt
  local key="$1" need="${2:-required}" v
  v=$(ev "$key")
  if [[ -z "$v" && "$need" == required ]]; then
    [[ -t 0 ]] || die "No value for $key: give the script an env file, or run it in a terminal to be asked."
    read -rsp "    $key: " v; echo >&2
  fi
  [[ -n "$v" || "$need" == optional ]] || die "$key is required."
  printf '%s' "$v"
}

put_secret() { # vault  secret-name  value
  local vault="$1" name="$2" value="$3" f n=0
  f=$(mktemp); TMPFILES+=("$f"); printf '%s' "$value" > "$f"
  # A fresh role assignment takes a minute or two to reach the vault.
  until az keyvault secret set --vault-name "$vault" --name "$name" --file "$f" --encoding utf-8 \
          --only-show-errors >/dev/null 2>&1; do
    n=$((n + 1))
    (( n < 14 )) || die "Could not write $name to $vault. Check your role on it (Key Vault Secrets Officer) and try again."
    printf '    waiting for the vault role to take effect (%d/14)\n' "$n"
    sleep 15
  done
  rm -f "$f"
  ok "$name stored in $vault"
}

kv_name() { printf '%s' "$1" | tr 'A-Z_' 'a-z-'; }   # DATABASE_URL -> database-url

# JSON fragments for the app definition. jq does all the quoting, so no secret
# or URL can break the document.
ENV_JSON='[]'; SECRETS_JSON='[]'
env_plain()  { ENV_JSON=$(jq -c --arg n "$1" --arg v "$2" '. + [{name:$n, value:$v}]' <<<"$ENV_JSON"); }
env_secret() { ENV_JSON=$(jq -c --arg n "$1" --arg s "$(kv_name "$1")" '. + [{name:$n, secretRef:$s}]' <<<"$ENV_JSON"); }
kv_ref() {
  SECRETS_JSON=$(jq -c --arg n "$(kv_name "$1")" --arg u "${KV_URI}secrets/$(kv_name "$1")" --arg i "$ID_ID" \
    '. + [{name:$n, keyVaultUrl:$u, identity:$i}]' <<<"$SECRETS_JSON")
}

ensure_registry() { # sets ACR_ID, ACR_SERVER
  if az acr show -n "$REGISTRY" -g "$RG" -o none 2>/dev/null; then skip "registry $REGISTRY exists"; else
    az provider register --namespace Microsoft.ContainerRegistry --wait --only-show-errors   # once per subscription
    az acr create -n "$REGISTRY" -g "$RG" -l "$LOC" --sku Basic --admin-enabled false --only-show-errors >/dev/null
    ok "created registry $REGISTRY"
  fi
  ACR_ID=$(az acr show -n "$REGISTRY" -g "$RG" --query id -o tsv)
  ACR_SERVER=$(az acr show -n "$REGISTRY" -g "$RG" --query loginServer -o tsv)
  if [[ -n "$DEPLOY_APP_ID" ]]; then
    local sp
    sp=$(deployer_id)
    assign_role "$sp" ServicePrincipal "AcrPush" "$ACR_ID" "CI identity on the registry"
  fi
}

cloudflare_ranges() { # one CIDR per line
  local out n
  out=$(curl -fsS --max-time 20 https://www.cloudflare.com/ips-v4) || die "Could not fetch Cloudflare's IP ranges."
  n=$(grep -cE '^[0-9]{1,3}(\.[0-9]{1,3}){3}/[0-9]{1,2}$' <<<"$out" || true)
  # An empty allow-list means "allow everyone", so never build one from a bad fetch.
  (( n >= 10 )) || die "Cloudflare's range list looks wrong ($n entries). Refusing to build an allow-list from it."
  grep -E '^[0-9]{1,3}(\.[0-9]{1,3}){3}/[0-9]{1,2}$' <<<"$out"
}

deployer_id() { # the CI identity's object id
  az ad sp show --id "$DEPLOY_APP_ID" --query id -o tsv 2>/dev/null \
    || die "No service principal for DEPLOY_APP_ID=$DEPLOY_APP_ID."
}

grant_deployer() { # app-id identity-id: lets the CI identity run `az containerapp update`
  if [[ -z "$DEPLOY_APP_ID" ]]; then
    skip "DEPLOY_APP_ID not set: grant the CI identity yourself (next steps, item 1)"; return
  fi
  local sp
  sp=$(deployer_id)
  assign_role "$sp" ServicePrincipal "Container Apps Contributor" "$1" "CI identity on the app"
  assign_role "$sp" ServicePrincipal "Managed Identity Operator" "$2" "CI identity on the app's identity"
}

wait_for_grants() {
  if (( NEW_GRANT )); then
    say "Waiting 60 s for the new role assignments to take effect"
    sleep 60
    NEW_GRANT=0
  fi
}

create_app() { # app-name json
  local app="$1" json="$2" f
  f=$(mktemp); TMPFILES+=("$f"); printf '%s' "$json" > "$f"
  az containerapp create -n "$app" -g "$RG" --yaml "$f" --only-show-errors >/dev/null
  rm -f "$f"
  ok "created $app"
}

# ─── Gateway ────────────────────────────────────────────────────────
provision_gateway() {
  [[ -n "$GATEWAY_IMAGE" && -n "$EDGE_IMAGE" ]] || die "Set GATEWAY_IMAGE and EDGE_IMAGE (see Settings)."
  ENV_FILE="${GATEWAY_ENV_FILE:-}"
  if [[ -n "$ENV_FILE" ]]; then
    [[ -f "$ENV_FILE" ]] || die "GATEWAY_ENV_FILE=$ENV_FILE is not a file."
    # shellcheck disable=SC2086
    check_env_file "$ENV_FILE" $GATEWAY_SECRET_KEYS $GATEWAY_PLAIN_KEYS
  fi

  local origins
  origins=$(ev ALLOWED_ORIGINS)
  if [[ -z "$origins" ]]; then
    [[ -t 0 ]] || die "ALLOWED_ORIGINS is required (no default: an unset value must fail, not open CORS)."
    read -rp "    ALLOWED_ORIGINS (comma-separated, e.g. https://www.imperialentrepreneurs.com): " origins
  fi
  [[ -n "$origins" ]] || die "ALLOWED_ORIGINS is required."

  say "Gateway: Key Vault $GATEWAY_KV"
  ensure_vault "$GATEWAY_KV"
  local kv_id="$KV_ID"
  grant_me_secrets_officer "$kv_id" "$GATEWAY_KV"
  ensure_secret "$GATEWAY_KV" UPLOAD_TICKET_SECRET
  ensure_secret "$GATEWAY_KV" SERVICE_TOKEN
  ensure_secret "$GATEWAY_KV" SENTRY_DSN optional

  say "Gateway: identity $GATEWAY_IDENTITY"
  ensure_identity "$GATEWAY_IDENTITY"
  assign_role "$ID_PRINCIPAL" ServicePrincipal "Key Vault Secrets User" "$kv_id" "identity on the vault"
  assign_role "$ID_PRINCIPAL" ServicePrincipal "AcrPull" "$ACR_ID" "identity on the registry"
  # One grant per container, as on the VM: Contributor is container-scoped, and
  # a missing one shows up only as a 403 in the gateway's own logs.
  local c
  for c in "$POST_CONTAINER" "$AVATAR_CONTAINER" "$CV_CONTAINER"; do
    assign_role "$ID_PRINCIPAL" ServicePrincipal "Storage Blob Data Contributor" "$(container_scope "$c")" "identity on $c"
  done

  say "Gateway: container app $GATEWAY_APP"
  local ranges
  ranges=$(cloudflare_ranges | jq -Rn '[inputs | select(length > 0)] | to_entries
    | map({name: ("cloudflare-" + ((.key + 1) | tostring)), description: "Cloudflare edge", ipAddressRange: .value, action: "Allow"})')

  if az containerapp show -n "$GATEWAY_APP" -g "$RG" >/dev/null 2>&1; then
    skip "$GATEWAY_APP exists (the deploy workflow updates its images)"
    # Re-run: refresh the ingress allow-list from Cloudflare's current ranges.
    local name cidr
    while read -r name cidr; do
      az containerapp ingress access-restriction set -n "$GATEWAY_APP" -g "$RG" --rule-name "$name" \
        --ip-address "$cidr" --action Allow --description "Cloudflare edge" --only-show-errors >/dev/null
    done < <(jq -r '.[] | "\(.name) \(.ipAddressRange)"' <<<"$ranges")
    ok "Cloudflare ranges re-applied (remove any that Cloudflare has retired: az containerapp ingress access-restriction list)"
  else
    ENV_JSON='[]'; SECRETS_JSON='[]'
    kv_ref UPLOAD_TICKET_SECRET; env_secret UPLOAD_TICKET_SECRET
    kv_ref SERVICE_TOKEN;        env_secret SERVICE_TOKEN
    if have_secret "$GATEWAY_KV" sentry-dsn; then kv_ref SENTRY_DSN; env_secret SENTRY_DSN; fi
    # Chooses the user-assigned identity for DefaultAzureCredential.
    env_plain AZURE_CLIENT_ID "$ID_CLIENT"
    env_plain AZURE_STORAGE_ACCOUNT "$(ev AZURE_STORAGE_ACCOUNT | grep . || printf '%s' "$SA")"
    env_plain AZURE_BLOB_CONTAINER "$(ev AZURE_BLOB_CONTAINER | grep . || printf '%s' "$POST_CONTAINER")"
    env_plain AZURE_AVATAR_CONTAINER "$(ev AZURE_AVATAR_CONTAINER | grep . || printf '%s' "$AVATAR_CONTAINER")"
    env_plain AZURE_CV_CONTAINER "$(ev AZURE_CV_CONTAINER | grep . || printf '%s' "$CV_CONTAINER")"
    env_plain ALLOWED_ORIGINS "$origins"
    local k v
    for k in MAX_UPLOAD_BYTES MAX_DOCUMENT_BYTES UPLOAD_TICKET_REQUIRE_AUDIENCE GATEWAY_WORKERS \
             GATEWAY_TIMEOUT GATEWAY_MAX_REQUESTS GATEWAY_LOG_LEVEL SENTRY_ENVIRONMENT; do
      v=$(ev "$k"); [[ -z "$v" ]] || env_plain "$k" "$v"
    done

    wait_for_grants
    local json
    json=$(jq -n \
      --arg location "$LOC" --arg envId "$ENV_ID" --arg idId "$ID_ID" \
      --arg gatewayImage "$GATEWAY_IMAGE" --arg edgeImage "$EDGE_IMAGE" \
      --argjson gwCpu "$GATEWAY_CPU" --arg gwMem "$GATEWAY_MEMORY" \
      --argjson edgeCpu "$EDGE_CPU" --arg edgeMem "$EDGE_MEMORY" \
      --argjson min "$GATEWAY_MIN" --argjson max "$GATEWAY_MAX" --arg conc "$GATEWAY_CONCURRENCY" \
      --arg acr "$ACR_SERVER" \
      --argjson env "$ENV_JSON" --argjson secrets "$SECRETS_JSON" --argjson ranges "$ranges" '
      {
        location: $location,
        identity: {type: "UserAssigned", userAssignedIdentities: {($idId): {}}},
        properties: {
          environmentId: $envId,
          configuration: {
            activeRevisionsMode: "Single",
            ingress: {
              external: true,
              targetPort: 8080,            # the edge container; the gateway itself is loopback-only
              transport: "http",
              allowInsecure: false,
              ipSecurityRestrictions: $ranges
            },
            registries: [{server: $acr, identity: $idId}],
            secrets: $secrets
          },
          template: {
            terminationGracePeriodSeconds: 35,   # gunicorn drains for 30 s; same as the VM unit
            containers: [
              {name: "gateway", image: $gatewayImage, resources: {cpu: $gwCpu, memory: $gwMem}, env: $env},
              {name: "edge", image: $edgeImage, resources: {cpu: $edgeCpu, memory: $edgeMem},
               # The gateway binds loopback only, so the platform can probe it
               # only through the edge, which proxies /health to it. Readiness
               # keeps traffic off a replica whose gateway is not answering.
               probes: [
                 {type: "Startup",   httpGet: {path: "/health", port: 8080}, initialDelaySeconds: 2, periodSeconds: 3,  failureThreshold: 10, timeoutSeconds: 2},
                 {type: "Readiness", httpGet: {path: "/health", port: 8080}, periodSeconds: 10, failureThreshold: 3, timeoutSeconds: 3}
               ]}
            ],
            scale: {
              minReplicas: $min,
              maxReplicas: $max,
              rules: [{name: "http", http: {metadata: {concurrentRequests: $conc}}}]
            }
          }
        }
      }')
    create_app "$GATEWAY_APP" "$json"
  fi

  local app_id
  app_id=$(az containerapp show -n "$GATEWAY_APP" -g "$RG" --query id -o tsv)
  grant_deployer "$app_id" "$ID_ID"

  say "Gateway: what to point DNS at"
  printf '    app address              https://%s\n' "$(az containerapp show -n "$GATEWAY_APP" -g "$RG" --query properties.configuration.ingress.fqdn -o tsv)"
  printf '    domain verification id   %s   (TXT record asuid.<hostname>)\n' \
    "$(az containerapp show -n "$GATEWAY_APP" -g "$RG" --query properties.customDomainVerificationId -o tsv)"
  printf '    The app address answers only Cloudflare, so test it through a Cloudflare-proxied hostname (the runbook).\n'
}

# ─── Worker ─────────────────────────────────────────────────────────
provision_worker() {
  [[ -n "$GATEWAY_IMAGE" ]] || die "Set GATEWAY_IMAGE (the worker runs the gateway's image; see Settings)."
  ENV_FILE="${WORKER_ENV_FILE:-}"
  if [[ -n "$ENV_FILE" ]]; then
    [[ -f "$ENV_FILE" ]] || die "WORKER_ENV_FILE=$ENV_FILE is not a file."
    # shellcheck disable=SC2086
    check_env_file "$ENV_FILE" $WORKER_SECRET_KEYS $WORKER_PLAIN_KEYS
  fi

  local s ghid
  ghid=$(ev GITHUB_OAUTH_CLIENT_ID)
  if [[ -z "$ghid" ]]; then
    [[ -t 0 ]] || die "GITHUB_OAUTH_CLIENT_ID is required."
    read -rp "    GITHUB_OAUTH_CLIENT_ID: " ghid
  fi
  [[ -n "$ghid" ]] || die "GITHUB_OAUTH_CLIENT_ID is required."

  say "Worker: Key Vault $WORKER_KV"
  ensure_vault "$WORKER_KV"
  local kv_id="$KV_ID"
  grant_me_secrets_officer "$kv_id" "$WORKER_KV"
  for s in DATABASE_URL OPENAI_API_KEY GITHUB_TOKEN_ENCRYPTION_KEY GITHUB_OAUTH_CLIENT_SECRET; do
    ensure_secret "$WORKER_KV" "$s"
  done
  ensure_secret "$WORKER_KV" SENTRY_DSN optional

  say "Worker: identity $WORKER_IDENTITY"
  ensure_identity "$WORKER_IDENTITY"
  assign_role "$ID_PRINCIPAL" ServicePrincipal "Key Vault Secrets User" "$kv_id" "identity on the vault"
  assign_role "$ID_PRINCIPAL" ServicePrincipal "AcrPull" "$ACR_ID" "identity on the registry"
  # Read, on the CV container only: process_ingest_cv is the one thing the
  # worker does with blobs. It cannot write or delete, and cannot see the images.
  assign_role "$ID_PRINCIPAL" ServicePrincipal "Storage Blob Data Reader" "$(container_scope "$CV_CONTAINER")" "identity on $CV_CONTAINER"

  say "Worker: container app $WORKER_APP"
  if az containerapp show -n "$WORKER_APP" -g "$RG" >/dev/null 2>&1; then
    skip "$WORKER_APP exists (the deploy workflow updates its image)"
  else
    ENV_JSON='[]'; SECRETS_JSON='[]'
    for s in DATABASE_URL OPENAI_API_KEY GITHUB_TOKEN_ENCRYPTION_KEY GITHUB_OAUTH_CLIENT_SECRET; do
      kv_ref "$s"; env_secret "$s"
    done
    if have_secret "$WORKER_KV" sentry-dsn; then kv_ref SENTRY_DSN; env_secret SENTRY_DSN; fi
    env_plain AZURE_CLIENT_ID "$ID_CLIENT"
    env_plain AZURE_STORAGE_ACCOUNT "$(ev AZURE_STORAGE_ACCOUNT | grep . || printf '%s' "$SA")"
    env_plain AZURE_CV_CONTAINER "$(ev AZURE_CV_CONTAINER | grep . || printf '%s' "$CV_CONTAINER")"
    env_plain GITHUB_OAUTH_CLIENT_ID "$ghid"
    local v
    v=$(ev SENTRY_ENVIRONMENT); [[ -z "$v" ]] || env_plain SENTRY_ENVIRONMENT "$v"

    wait_for_grants
    local json
    json=$(jq -n \
      --arg location "$LOC" --arg envId "$ENV_ID" --arg idId "$ID_ID" --arg image "$GATEWAY_IMAGE" \
      --argjson cpu "$WORKER_CPU" --arg mem "$WORKER_MEMORY" --arg acr "$ACR_SERVER" \
      --argjson min "$WORKER_MIN" --argjson max "$WORKER_MAX" --arg queue "$WORKER_QUEUE_SQL" \
      --argjson env "$ENV_JSON" --argjson secrets "$SECRETS_JSON" '
      {
        location: $location,
        identity: {type: "UserAssigned", userAssignedIdentities: {($idId): {}}},
        properties: {
          environmentId: $envId,
          configuration: {
            activeRevisionsMode: "Single",
            registries: [{server: $acr, identity: $idId}],
            secrets: $secrets
          },
          template: {
            terminationGracePeriodSeconds: 90,   # SIGTERM finishes the current job; the VM unit gave it 90 s
            containers: [
              # Same image as the gateway; only the command differs. There is no
              # ingress, and the Dockerfile HEALTHCHECK is gateway-specific and
              # ignored by the platform, so there are no probes.
              {name: "worker", image: $image, command: ["python", "-m", "app.worker"],
               resources: {cpu: $cpu, memory: $mem}, env: $env}
            ],
            scale: {
              minReplicas: $min,
              maxReplicas: $max,
              rules: [{name: "jobs", custom: {
                type: "postgresql",
                metadata: {query: $queue, targetQueryValue: "1"},
                auth: [{secretRef: "database-url", triggerParameter: "connection"}]
              }}]
            }
          }
        }
      }')
    create_app "$WORKER_APP" "$json"
  fi

  local app_id
  app_id=$(az containerapp show -n "$WORKER_APP" -g "$RG" --query id -o tsv)
  grant_deployer "$app_id" "$ID_ID"
}

say "Registry $REGISTRY"
ensure_registry
case "$TARGET" in
  registry) ;;
  gateway)  provision_gateway ;;
  worker)   provision_worker ;;
esac

next_steps
