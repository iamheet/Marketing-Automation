# Multi-stage: the build stage installs everything and runs `npm run build`. The runtime stage
# keeps node_modules, the build output, and the worker's own TypeScript source — the worker runs
# live via tsx rather than through a second bundler pass, which is simpler and costs nothing that
# matters on the single small box this is meant to run on.
#
# node:22-slim (glibc/Debian), not node:22-alpine: Tailwind v4 pulls in lightningcss, which ships
# a separate prebuilt native binary per platform/libc, and Alpine's musl libc needs its own.
#
# npm install, not npm ci: package-lock.json was committed from a Windows dev machine, so the
# only *resolved* optional-dependency entry it carries is lightningcss's win32 binary. npm ci
# installs only exactly what's resolved in the lockfile; even plain npm install didn't re-resolve
# this nested optional dep for the container's actual platform (a known rough edge with
# optionalDependencies that live on a transitive package, not package.json's own), so the
# matching Linux binary is force-installed explicitly as one extra, harmless step — picked by
# the build's own architecture (verified failing outright on arm64 with the x64 package forced).
# @node-rs/argon2 (password hashing, auth.server.ts) has the exact same per-platform-binary
# shape and hit the exact same gap — found deployed on a real arm64 box: signup/login failed
# outright with "Cannot find native binding", so it needs the same per-architecture fix.
# @rolldown/binding (Vite's bundler, used by `npm run build` itself) is the same shape again:
# without the real native binding it silently falls back to the wasm32-wasi build, which then
# crashed outright with "memory access out of bounds" on a real box.
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm install && \
    case "$(uname -m)" in \
      x86_64) npm install --no-save lightningcss-linux-x64-gnu @node-rs/argon2-linux-x64-gnu @rolldown/binding-linux-x64-gnu ;; \
      aarch64) npm install --no-save lightningcss-linux-arm64-gnu @node-rs/argon2-linux-arm64-gnu @rolldown/binding-linux-arm64-gnu ;; \
      *) echo "Unsupported architecture: $(uname -m)" && exit 1 ;; \
    esac
COPY . .
RUN npm run build

FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.output ./.output
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/tsconfig.json ./tsconfig.json
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/drizzle/migrations ./drizzle/migrations
COPY --from=build /app/src ./src
EXPOSE 3000
# The default command is the web server, with migrations run first (idempotent — see
# scripts/db-migrate.mjs — safe to run on every container start). docker-compose.yml overrides
# this command entirely for the worker service.
CMD ["sh", "-c", "node scripts/db-migrate.mjs && node .output/server/index.mjs"]
