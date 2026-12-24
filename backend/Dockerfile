FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /app

COPY pom.xml .
RUN mvn -q -B dependency:go-offline || true

COPY src src
RUN mvn -q -B package -DskipTests

FROM eclipse-temurin:17-jre
WORKDIR /app
COPY --from=build /app/target/examguard-backend-0.1.0.jar /app/app.jar

USER 10001
EXPOSE 8081
HEALTHCHECK --interval=10s --timeout=3s --start-period=30s --retries=10 \
  CMD bash -c 'echo > /dev/tcp/127.0.0.1/8081' || exit 1

ENTRYPOINT ["java", "-jar", "/app/app.jar"]
