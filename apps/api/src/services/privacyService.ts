import { getConnector } from "../connectors/registry.js";
import { getStore } from "../db/index.js";
import { getUnifiedProfile } from "./profileService.js";

export async function exportUserData(userId: string) {
  const store = getStore();
  const [unified, resumes, atsAnalyses, roadmaps, conversations, savedJobIds, syncJobs, profileImportJobs] =
    await Promise.all([
      getUnifiedProfile(userId),
      store.listResumes(userId),
      store.listAtsAnalyses(userId),
      store.listRoadmaps(userId),
      store.listAiConversations(userId),
      store.listSavedJobIds(userId),
      store.listSyncJobs(userId, 100),
      store.listProfileImportJobs(userId, 100),
    ]);

  const resumeVersions = [];
  for (const r of resumes) {
    resumeVersions.push(...(await store.listResumeVersions(userId, r.id)));
  }

  const aiThreads = [];
  for (const c of conversations) {
    const full = await store.getAiConversation(userId, c.id);
    if (full) aiThreads.push(full);
  }

  const sanitizedImports = await Promise.all(
    profileImportJobs.map(async (job) => ({
      ...job,
      transientInputText: null,
      records: await store.listProfileImportRecords(userId, job.id),
    })),
  );

  return {
    exportedAt: new Date().toISOString(),
    schemaVersion: "nova-export-v1",
    ...unified,
    resumes,
    resumeVersions,
    atsAnalyses,
    roadmaps,
    aiConversations: aiThreads,
    savedJobIds,
    syncJobs,
    profileImportJobs: sanitizedImports,
  };
}

export async function deleteUserAccount(userId: string): Promise<{ deleted: true; revokedProviders: string[] }> {
  const store = getStore();
  const accounts = await store.listConnectedAccounts(userId);
  const revokedProviders: string[] = [];

  for (const acc of accounts) {
    try {
      const connector = getConnector(acc.provider);
      await connector.disconnect(acc);
      revokedProviders.push(acc.provider);
    } catch {
      await store.deleteEncryptedCredential(userId, acc.id);
      await store.deleteConnectedAccount(userId, acc.id);
    }
  }

  await store.deleteUserAndAllData(userId);
  return { deleted: true, revokedProviders };
}
