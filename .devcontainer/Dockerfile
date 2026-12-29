FROM postgres:16-bookworm AS pg
FROM mcr.microsoft.com/devcontainers/javascript-node:22-bookworm
# PostgreSQL sale de su imagen oficial (mismo Debian). La base la gestiona scripts/bd-local.sh.
COPY --from=pg /usr/lib/postgresql /usr/lib/postgresql
COPY --from=pg /usr/share/postgresql /usr/share/postgresql
COPY --from=pg /usr/lib/x86_64-linux-gnu/libpq.so.5* /usr/lib/x86_64-linux-gnu/
# Sin compilación JIT: exigiría LLVM y esta app no la necesita.
RUN rm -f /usr/lib/postgresql/*/lib/llvmjit.so \
 && ! ldd /usr/lib/postgresql/*/bin/postgres /usr/lib/postgresql/*/bin/psql /usr/lib/postgresql/*/bin/initdb | grep 'not found'
