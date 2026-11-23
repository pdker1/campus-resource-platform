FROM maven:3.9-eclipse-temurin-8 AS build
WORKDIR /build
COPY pom.xml .
COPY src src
RUN mvn -B package

FROM eclipse-temurin:8-jre
WORKDIR /app
COPY --from=build /build/target/reservation-workflow-0.1.0-SNAPSHOT.jar app.jar
ENV WORKFLOW_SERVER_ADDRESS=0.0.0.0
EXPOSE 8082
USER 10001:10001
ENTRYPOINT ["java", "-Dfile.encoding=UTF-8", "-jar", "/app/app.jar"]
