# Build from the repo root with: docker build --platform linux/amd64 server
FROM --platform=$BUILDPLATFORM golang:1.27.5-alpine3.24 AS builder
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o /out/car-logger-server . \
 && mkdir /out/data

FROM --platform=linux/amd64 scratch
COPY --from=builder /out/car-logger-server /car-logger-server
# A new named volume takes this owner. A bind mount needs it on the host.
COPY --from=builder --chown=1000:100 /out/data /data
USER 1000:100
# SQLite falls back to the working directory for temporary files, since this image has no /tmp.
WORKDIR /data
VOLUME /data
# Every interface of the container. The compose file decides what's published.
ENV CAR_LISTEN_ADDR=0.0.0.0:26143 \
    CAR_DB_PATH=/data/car.db
EXPOSE 26143
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["/car-logger-server", "healthcheck"]
ENTRYPOINT ["/car-logger-server"]
