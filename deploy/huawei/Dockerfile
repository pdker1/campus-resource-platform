# Build only the requested target. Use the repository root as the build context.
ARG BUILD_MODE=local
FROM maven:3.9.16-eclipse-temurin-8@sha256:0f402712b7a469189cfea5ec69cdcadcb32b22aaf1ea62777ab925c3d8470175 AS backend-build
ARG MODULE
WORKDIR /src
COPY ${MODULE}/pom.xml ./
COPY ${MODULE}/src/ ./src/
RUN --mount=type=cache,target=/root/.m2,sharing=locked \
    mvn -B -ntp '-Dtest=**/*Test.java,!**/*IntegrationTest.java' verify \
    && cp target/reservation-*-SNAPSHOT.jar /app.jar

FROM scratch AS local-jar
COPY --from=backend-build /app.jar /app.jar
FROM scratch AS ci-jar
ARG MODULE
COPY .run/ci-release/${MODULE}/app.jar /app.jar
FROM ${BUILD_MODE}-jar AS selected-jar

FROM eclipse-temurin:8-jre-jammy@sha256:39e88709ef8f55a5d0f5440644a8b202df71495da7a8276945cde80a19969e74 AS backend
ARG REVISION
LABEL org.opencontainers.image.revision=$REVISION
WORKDIR /app
COPY --from=selected-jar --chmod=0444 /app.jar ./app.jar
USER 10001:10001
HEALTHCHECK --interval=5s --timeout=4s --start-period=90s --retries=6 \
  CMD curl -fsS "http://127.0.0.1:${HEALTH_PORT}/actuator/health" | grep -q '"status":"UP"'
ENTRYPOINT ["java","-Dfile.encoding=UTF-8","-Xms48m","-Xmx320m","-jar","/app/app.jar"]

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS node-base
FROM node-base AS frontend-build
WORKDIR /src
COPY web/package.json web/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts --no-audit --no-fund
COPY web/ ./
RUN npm test && npm run build

FROM scratch AS local-web
COPY --from=frontend-build /src/dist/ /
FROM scratch AS ci-web
COPY .run/ci-release/web/ /
FROM ${BUILD_MODE}-web AS selected-web

FROM nginx:stable-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce AS frontend
ARG REVISION
LABEL org.opencontainers.image.revision=$REVISION
COPY --from=selected-web / /usr/share/nginx/html/
COPY deploy/huawei/nginx.conf /etc/nginx/nginx.conf
RUN chmod -R a+rX /usr/share/nginx/html \
    && printf '{"commit":"%s"}\n' "$REVISION" > /usr/share/nginx/version.json
USER 101:101
HEALTHCHECK --interval=5s --timeout=4s --retries=6 \
  CMD wget -qO- http://127.0.0.1:8081/__delivery/version | grep -q '"commit"'
ENTRYPOINT ["nginx","-g","daemon off;"]

FROM mysql:8.4@sha256:40cbe63f35f4ebcf8261d4bf3eceabce8a7d0043fef38b36315206a0c91a60ea AS migrator
COPY --from=node-base /usr/local/bin/node /usr/local/bin/node
WORKDIR /campus
RUN mkdir /intent && chown 10001:10001 /intent
COPY scripts/delivery/database-model.cjs scripts/delivery/manage-database.cjs scripts/delivery/*-contracts.json ./scripts/delivery/
COPY scripts/sql/ ./scripts/sql/
COPY workflow/src/main/resources/schema.sql ./workflow/src/main/resources/
COPY workflow/src/main/resources/db/ ./workflow/src/main/resources/db/
COPY deploy/huawei/migrate.cjs ./deploy/huawei/
ARG REVISION
LABEL org.opencontainers.image.revision=$REVISION
RUN node --version && mysql --version && node --check deploy/huawei/migrate.cjs
USER 10001:10001
ENTRYPOINT ["node","deploy/huawei/migrate.cjs"]
