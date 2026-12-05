FROM public.ecr.aws/amazonlinux/amazonlinux:2023-minimal
ARG RPM_ARCHITECTURE
# 版を上げるときは、新しい版で pnpm test:integration と pnpm emulator:verify-world-boss を通してから変える
ARG EMULATOR_VERSION=1.0.1046
ADD https://downloads.aws.com/aws-emulator/packages/aws-emulator/LTS/aws-emulator-${EMULATOR_VERSION}-1-${RPM_ARCHITECTURE}.rpm /tmp/aws-emulator.rpm
RUN rpm -i /tmp/aws-emulator.rpm && rm /tmp/aws-emulator.rpm \
    && mkdir -p /home/emulator && chown 1000 /home/emulator
USER 1000
ENV HOME=/home/emulator EMULATOR_BIND_ADDRESS=0.0.0.0
ENTRYPOINT ["aws-emulator"]
