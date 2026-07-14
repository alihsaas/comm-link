# syntax=docker/dockerfile:1.7

# Stage 1: Build the Java application
FROM gradle:8.5-jdk21 AS builder
WORKDIR /build
COPY . .
RUN --mount=type=cache,target=/home/gradle/.gradle \
    ./gradlew installDist --no-daemon

# Stage 2: Runtime image
FROM eclipse-temurin:21-jre-jammy
WORKDIR /app
# ffmpeg is required by the audio decode pipeline (decodeToPcm16Mono16k)
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
COPY --from=builder /build/app/build/install/comm-link-server ./
EXPOSE 8887
CMD ["./bin/comm-link-server"]