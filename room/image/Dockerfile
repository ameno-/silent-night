FROM nvcr.io/nvidia/base/ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates python3 jq git iproute2 procps xz-utils openssh-client \
    && rm -rf /var/lib/apt/lists/*
ARG NODE_VERSION=24.24.0
ARG NODE_SHA256=e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17
RUN curl -fsSL -o /tmp/node.tar.xz https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz \
    && echo "${NODE_SHA256}  /tmp/node.tar.xz" | sha256sum -c - \
    && mkdir -p /opt/node && tar -xJf /tmp/node.tar.xz -C /opt/node --strip-components=1 && rm /tmp/node.tar.xz
ENV PATH=/opt/node/bin:/opt/oc/bin:$PATH
RUN npm config set prefix /opt/oc && npm i -g openclaw@2026.12.13 >/tmp/npm.log 2>&1 && openclaw --version && rm -rf /root/.npm /tmp/npm.log
RUN groupadd --gid 1500 sandbox && useradd --uid 1500 --gid sandbox --create-home --home-dir /sandbox sandbox \
    && mkdir -p /room /opt/room && chown sandbox:sandbox /room
COPY boot.sh /opt/room/boot.sh
RUN chmod 755 /opt/room/boot.sh
ENV HOME=/room
WORKDIR /sandbox
USER sandbox
