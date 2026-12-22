# Build from repository root:
#   docker build -f server/Dockerfile -t schooldesk-server .
FROM maven:3.9.9-eclipse-temurin-21 AS build
WORKDIR /workspace

COPY pom.xml .
COPY common/pom.xml common/pom.xml
COPY server/pom.xml server/pom.xml
COPY desktop/pom.xml desktop/pom.xml

# Cache Maven dependencies for server and common modules
RUN mvn -B -pl common,server -am dependency:go-offline

COPY common/src common/src
COPY server/src server/src

RUN mvn -B -pl server -am -DskipTests clean package

FROM eclipse-temurin:21-jre-alpine
WORKDIR /app

RUN addgroup -S schooldesk && adduser -S schooldesk -G schooldesk
COPY --from=build /workspace/server/target/server-2.0.0.jar /app/server.jar
RUN chown schooldesk:schooldesk /app/server.jar

USER schooldesk
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -qO- http://localhost:${PORT:-8080}/actuator/health | grep -q '"status":"UP"' || exit 1

ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75.0", "-jar", "/app/server.jar"]
