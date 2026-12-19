-- CreateEnum
CREATE TYPE "ErrorGroupStatus" AS ENUM ('OPEN', 'RESOLVED', 'IGNORED');

-- CreateTable
CREATE TABLE "ErrorGroup" (
    "id" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "topFrame" TEXT,
    "lastRoute" TEXT,
    "status" "ErrorGroupStatus" NOT NULL DEFAULT 'OPEN',
    "count" INTEGER NOT NULL DEFAULT 0,
    "firstSeenAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "firstRelease" TEXT NOT NULL,
    "lastRelease" TEXT NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "regressedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ErrorGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ErrorGroupHour" (
    "groupId" TEXT NOT NULL,
    "hour" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ErrorGroupHour_pkey" PRIMARY KEY ("groupId","hour")
);

-- CreateTable
CREATE TABLE "ErrorOccurrence" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "requestId" TEXT,
    "release" TEXT NOT NULL,
    "route" TEXT,
    "source" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "client" TEXT,
    "appVersion" TEXT,
    "extra" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "ErrorOccurrence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ErrorGroup_fingerprint_key" ON "ErrorGroup"("fingerprint");

-- CreateIndex
CREATE INDEX "ErrorGroup_lastSeenAt_idx" ON "ErrorGroup"("lastSeenAt");

-- CreateIndex
CREATE INDEX "ErrorGroup_status_lastSeenAt_idx" ON "ErrorGroup"("status", "lastSeenAt");

-- CreateIndex
CREATE INDEX "ErrorGroup_firstSeenAt_idx" ON "ErrorGroup"("firstSeenAt");

-- CreateIndex
CREATE INDEX "ErrorGroupHour_hour_idx" ON "ErrorGroupHour"("hour");

-- CreateIndex
CREATE INDEX "ErrorOccurrence_groupId_occurredAt_idx" ON "ErrorOccurrence"("groupId", "occurredAt");

-- CreateIndex
CREATE INDEX "ErrorOccurrence_requestId_idx" ON "ErrorOccurrence"("requestId");

-- CreateIndex
CREATE INDEX "ErrorOccurrence_occurredAt_idx" ON "ErrorOccurrence"("occurredAt");

-- AddForeignKey
ALTER TABLE "ErrorGroupHour" ADD CONSTRAINT "ErrorGroupHour_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ErrorGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ErrorOccurrence" ADD CONSTRAINT "ErrorOccurrence_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ErrorGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

