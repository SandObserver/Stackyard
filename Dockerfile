# Both stages are pinned by digest. Change both together.
# This stage stamps the asset URLs and joins each page's modules into one file.
# Assets are served immutable for a year, so an
# unstamped tree keeps serving the old file after an upgrade.
FROM node:26-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f AS assets
WORKDIR /src
COPY scripts/bundle/package.json scripts/bundle/package-lock.json ./scripts/bundle/
RUN npm ci --prefix scripts/bundle --ignore-scripts --no-audit --no-fund
COPY ui/ ./ui/
COPY nginx/ ./nginx/
COPY scripts/bump-cache-busting.js scripts/bundle-pages.js ./scripts/
RUN node scripts/bump-cache-busting.js --release && \
    node scripts/bundle-pages.js ui

FROM node:26-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f AS base

# No package manager and no C headers in the runtime image. The check fails the
# build if a base image change makes a path stop matching.
RUN rm -rf /usr/local/lib/node_modules/npm \
           /usr/local/lib/node_modules/corepack \
           /usr/local/include/node \
           /opt/yarn-* && \
    rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
          /usr/local/bin/yarn /usr/local/bin/yarnpkg && \
    if command -v npm || command -v npx || command -v yarn || command -v corepack; then \
      echo "a package manager survived removal; check the base image layout" >&2; exit 1; \
    fi && \
    if [ -n "$(find / -xdev -name node.h)" ]; then \
      echo "the C headers survived removal; check the base image layout" >&2; exit 1; \
    fi && \
    node -e "process.exit(0)" && \
    find / -xdev \( -path /proc -o -path /sys -o -path /dev \) -prune -o -type d -exec touch -r /usr/local/bin/node {} +

FROM scratch AS runtime
COPY --from=base / /
ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

LABEL org.opencontainers.image.title="Stackyard" \
      org.opencontainers.image.description="Self-hosted homelab dashboard" \
      org.opencontainers.image.source="https://github.com/SandObserver/stackyard" \
      org.opencontainers.image.licenses="Apache-2.0"

# Keep `apk upgrade` first. The base image is pinned by digest and gets no
# security updates without it.
#
# APP_VERSION is read here so this layer cannot be served from a build cache
# across releases. Nothing above it changes between them, so the upgrade was
# being reused and had stopped fetching anything: a scheduled scan found a
# patched package that a normal rebuild would not have picked up. Tying it to
# the version keeps one release reproducible and makes the next one fetch
# again.
ARG APP_VERSION=dev
RUN echo "packages upgraded for ${APP_VERSION}" && \
    apk upgrade --no-cache && \
    apk add --no-cache nginx supervisor && \
    rm -f /etc/nginx/conf.d/default.conf /etc/nginx/http.d/default.conf && \
    sed -i 's/^worker_processes auto;$/worker_processes 1;/' /etc/nginx/nginx.conf && \
    grep -qx 'worker_processes 1;' /etc/nginx/nginx.conf && \
    # A container started as any UID must start nginx. Each line below names a
    # path only root can write, or a user switch only root can make.
    sed -i -e 's|^user nginx;$|include /run/stackyard/nginx-user.conf;|' \
           -e 's|^error_log /var/log/nginx/error.log warn;$|error_log stderr warn;\npid /run/stackyard/nginx.pid;|' \
           -e 's|^\taccess_log /var/log/nginx/access.log main;$|\taccess_log off;|' /etc/nginx/nginx.conf && \
    grep -qx 'include /run/stackyard/nginx-user.conf;' /etc/nginx/nginx.conf && \
    grep -qx 'error_log stderr warn;' /etc/nginx/nginx.conf && \
    grep -qx 'pid /run/stackyard/nginx.pid;' /etc/nginx/nginx.conf && \
    grep -qx '	access_log off;' /etc/nginx/nginx.conf && \
    ! grep -qE '^\s*(user|error_log|access_log) .*/var/' /etc/nginx/nginx.conf && \
    mkdir -p /var/log/nginx /var/lib/nginx && \
    # Any UID must be able to write here. The entrypoint makes it root-only
    # when the container starts as root.
    mkdir -p /run/stackyard && chmod 1777 /run/stackyard && \
    # Users mount volumes here. Owned by node so the API can write config and
    # icons without running as root.
    mkdir -p /data /icons && \
    chown -R node:node /data /icons && \
    # Delete setuptools in the layer that installs it. In a later layer the
    # files stay in this one.
    rm -rf /usr/lib/python3*/site-packages/setuptools \
           /usr/lib/python3*/site-packages/setuptools-*.dist-info \
           /usr/lib/python3*/site-packages/_distutils_hack \
           /usr/lib/python3*/site-packages/distutils-precedence.pth && \
    if python3 -c 'import setuptools' 2>/dev/null; then \
      echo 'setuptools survived removal'; exit 1; \
    fi && \
    supervisord --version

# Alpine nginx reads from http.d/
COPY nginx/dashboard.conf /etc/nginx/http.d/dashboard.conf
COPY nginx/security-headers.conf /etc/nginx/http.d/security-headers.conf
COPY nginx/csp-default.conf /etc/nginx/http.d/csp-default.conf
COPY nginx/csp-api.conf /etc/nginx/http.d/csp-api.conf

COPY --from=assets /src/ui/ /usr/share/nginx/html/

# The image mirrors the repository layout. Shared modules keep the same relative
# path in both places.
COPY api/ /app/api/
COPY ui/js/link-url.js /app/ui/js/link-url.js
COPY ui/js/limits.js /app/ui/js/limits.js
COPY ui/js/config-recovery-logic.js /app/ui/js/config-recovery-logic.js
COPY ui/js/host-names.js /app/ui/js/host-names.js
COPY ui/js/password-policy.js /app/ui/js/password-policy.js
COPY ui/js/service-link.js /app/ui/js/service-link.js
COPY ui/js/saved-row.js /app/ui/js/saved-row.js
COPY ui/js/settings-schema.js /app/ui/js/settings-schema.js
COPY scripts/exit-on-fatal.py /app/scripts/exit-on-fatal.py
COPY LICENSE NOTICE /usr/share/licenses/stackyard/
# Fails the build if python3 is no longer present. Without it the event listener
# cannot start and no failure is reported.
RUN /usr/bin/python3 -c "import ast,sys; ast.parse(open('/app/scripts/exit-on-fatal.py').read())"

COPY supervisord.conf /etc/supervisor/conf.d/stackyard.conf

WORKDIR /app/api

# Late, so a version-only rebuild does not bust earlier layers.
ENV APP_VERSION=$APP_VERSION

EXPOSE 80

# Runs through nginx to Node, so it covers both processes.
HEALTHCHECK --interval=30s --timeout=10s --retries=3 --start-period=20s \
  CMD wget -qO- "http://127.0.0.1:${LISTEN_PORT:-80}/health" > /dev/null || exit 1

COPY docker-entrypoint-lib.sh /usr/local/lib/stackyard/entrypoint.sh
COPY docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh && \
    # Proves the shipped config parses and that nginx carries the realip module
    # the entrypoint needs. The files are written at container start.
    mkdir /run/stackyard/nginx && \
    printf 'user nginx;\n' > /run/stackyard/nginx-user.conf && \
    printf 'listen 80;\nlisten [::]:80;\n' > /run/stackyard/listen.conf && \
    printf 'set_real_ip_from 127.0.0.1;\nreal_ip_header X-Forwarded-For;\nreal_ip_recursive on;\n' > /run/stackyard/realip.conf && \
    printf 'alias /icons/;\n' > /run/stackyard/icons-alias.conf && \
    printf 'root /icons;\n' > /run/stackyard/icons-root.conf && \
    nginx -t && \
    rm -rf /run/stackyard/*

USER node

ENTRYPOINT ["/docker-entrypoint.sh"]
CMD ["/usr/bin/supervisord", "-c", "/etc/supervisor/conf.d/stackyard.conf"]

FROM runtime AS dev
USER root
RUN sed -i 's/public, max-age=31536000, immutable/no-cache/' /etc/nginx/http.d/dashboard.conf && \
    ! grep -q 'max-age=31536000' /etc/nginx/http.d/dashboard.conf && \
    chown -R node:node /usr/share/nginx/html /app/api/src /app/ui/js
USER node

# Keep this stage last. A build without a target ships the last stage.
FROM runtime
