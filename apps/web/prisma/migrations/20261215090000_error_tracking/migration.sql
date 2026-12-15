-- CreateTable
CREATE TABLE "ErrorGroup" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fingerprint" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "topFrame" TEXT,
    "lastRoute" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "count" INTEGER NOT NULL DEFAULT 0,
    "firstSeenAt" DATETIME NOT NULL,
    "lastSeenAt" DATETIME NOT NULL,
    "firstRelease" TEXT NOT NULL,
    "lastRelease" TEXT NOT NULL,
    "resolvedAt" DATETIME,
    "regressedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ErrorGroupHour" (
    "groupId" TEXT NOT NULL,
    "hour" DATETIME NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY ("groupId", "hour"),
    CONSTRAINT "ErrorGroupHour_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ErrorGroup" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ErrorOccurrence" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "occurredAt" DATETIME NOT NULL,
    "requestId" TEXT,
    "release" TEXT NOT NULL,
    "route" TEXT,
    "source" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "client" TEXT,
    "appVersion" TEXT,
    "extra" JSONB NOT NULL DEFAULT '{}',
    CONSTRAINT "ErrorOccurrence_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ErrorGroup" ("id") ON DELETE CASCADE ON UPDATE CASCADE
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

