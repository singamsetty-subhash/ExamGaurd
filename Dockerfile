# Combined ExamGuard Dockerfile (React/Vite frontend + Spring Boot backend in one image)

# 1. Build frontend static bundle
FROM node:22-alpine AS frontend-build
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# 2. Build backend JAR with frontend bundled into classpath:/static
FROM maven:3.9-eclipse-temurin-17 AS backend-build
WORKDIR /app/backend
COPY backend/pom.xml ./
RUN mvn -q -B dependency:go-offline || true
COPY backend/src ./src
COPY --from=frontend-build /app/frontend/dist ./src/main/resources/static
RUN mvn -q -B package -DskipTests

# 3. Minimal runtime image
FROM eclipse-temurin:17-jre
WORKDIR /app
COPY --from=backend-build /app/backend/target/examguard-backend-0.1.0.jar /app/app.jar

USER 10001
ENV PORT=8081
EXPOSE 8081

HEALTHCHECK --interval=15s --timeout=3s --start-period=45s --retries=10 \
  CMD bash -c 'echo > /dev/tcp/127.0.0.1/${PORT:-8081}' || exit 1

ENTRYPOINT ["java", "-jar", "/app/app.jar"]
