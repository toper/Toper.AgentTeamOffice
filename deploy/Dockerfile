# Build context: repo root.  docker build -f deploy/Dockerfile -t agent-team-office:latest .

# 1. Frontend (Vite writes to ../src/Toper.AgentTeamOffice.Web/wwwroot)
FROM node:22-alpine AS frontend
WORKDIR /repo/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# Footer version (e.g. 2026.12.10-1432); empty → computed from the build time (Europe/Warsaw).
ARG BUILD_VERSION=
ENV BUILD_VERSION=$BUILD_VERSION
RUN mkdir -p /repo/src/Toper.AgentTeamOffice.Web && npm run build

# 2. Backend publish (includes wwwroot and hooks/ via the csproj)
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS publish
WORKDIR /repo
COPY src/Toper.AgentTeamOffice.Web/Toper.AgentTeamOffice.Web.csproj src/Toper.AgentTeamOffice.Web/
RUN dotnet restore src/Toper.AgentTeamOffice.Web/Toper.AgentTeamOffice.Web.csproj
COPY src/ src/
COPY hooks/ hooks/
COPY --from=frontend /repo/src/Toper.AgentTeamOffice.Web/wwwroot/ src/Toper.AgentTeamOffice.Web/wwwroot/
RUN dotnet publish src/Toper.AgentTeamOffice.Web/Toper.AgentTeamOffice.Web.csproj -c Release -o /app --no-restore

# 3. Runtime (no curl in the base image: the healthcheck uses bash /dev/tcp)
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=8080 \
    ATO_DATA_DIR=/data
COPY --from=publish /app ./
RUN mkdir -p /data && chown -R $APP_UID:$APP_UID /data
USER $APP_UID
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/8080 && printf 'GET /healthz HTTP/1.0\r\nHost: localhost\r\n\r\n' >&3 && head -n1 <&3 | grep -q ' 200'"]
ENTRYPOINT ["dotnet", "Toper.AgentTeamOffice.Web.dll"]
