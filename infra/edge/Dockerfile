# Foundry upload gateway: the edge container (an nginx sidecar for Azure
# Container Apps). See nginx.conf for what it does and why it exists.
#
# The unprivileged build runs as a non-root user and listens on 8080.
FROM nginxinc/nginx-unprivileged:stable-alpine

# Same stance as server/Dockerfile: take the base image's package fixes now
# rather than whenever the base is next rebuilt. Trivy gates HIGH/CRITICAL in
# CI (.github/workflows/edge-image.yml).
#
# `apk upgrade` alone leaves nginx where it is. The base image also installs
# optional nginx modules (geoip, image-filter, njs, xslt), each pinned to the exact
# nginx build it shipped with, and those pins hold the web server on that build.
# The edge uses no module, so remove whichever are installed (less to patch as
# well), then upgrade. (Found by scanning: the base shipped nginx 1.30.6 with five
# HIGH/CRITICAL CVEs while the Alpine repository already had the fixed build.)
USER root
RUN apk info | grep '^nginx-module-' | xargs -r apk del --no-cache \
 && apk upgrade --no-cache \
 && apk add --no-cache --upgrade nginx
COPY nginx.conf /etc/nginx/nginx.conf
USER 101

# The base image's start-up scripts print a few lines of tuning noise; keep them
# out of the platform's logs.
ENV NGINX_ENTRYPOINT_QUIET_LOGS=1

EXPOSE 8080
