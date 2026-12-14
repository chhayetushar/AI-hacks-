-- DropIndex
DROP INDEX "Skill_name_key";

-- AlterTable
ALTER TABLE "Skill" ADD COLUMN     "createdByUserId" TEXT;

-- AlterTable
ALTER TABLE "AiCache" ADD COLUMN     "expiresAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Skill_name_idx" ON "Skill"("name");

-- CreateIndex
CREATE INDEX "Skill_createdByUserId_idx" ON "Skill"("createdByUserId");

-- CreateIndex
CREATE INDEX "AiCache_expiresAt_idx" ON "AiCache"("expiresAt");

-- CreateIndex
CREATE INDEX "AiCache_createdAt_idx" ON "AiCache"("createdAt");

-- AddForeignKey
ALTER TABLE "Skill" ADD CONSTRAINT "Skill_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

