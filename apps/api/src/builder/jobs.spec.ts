import { ResumeJobs } from './jobs';

describe('ATS gate', () => {
  it('a tick that fails after making the tailored copy reuses it next tick instead of making another', async () => {
    const lead = { id: 'l1', workspaceId: 'w1', status: 'APPROVED', atsStage: 'none', resumeId: 'r1', company: 'Acme', title: 'Backend Engineer', description: 'Python Django Kafka PostgreSQL Redis microservices', requirements: [] };
    const copies: { id: string }[] = [];
    const prisma = {
      jobLead: { findMany: async ({ where }: { where: { status?: string } }) => (where.status === 'APPROVED' ? [lead] : []) },
      resumeDocument: { findUnique: async () => ({ extractedText: 'Pastry chef, sourdough and croissants' }) },
      resumeDraft: {
        findFirst: async ({ where }: { where: { jobLeadId: string | null } }) => (where.jobLeadId === null ? { id: 'master', content: {}, design: {} } : copies.at(-1) ?? null),
        create: async () => { copies.push({ id: `c${copies.length}` }); return copies.at(-1); },
      },
    };
    const tasks = { create: async () => { throw new Error('table LLMConfiguration does not exist'); } };
    const jobs = new ResumeJobs(prisma as never, tasks as never, {} as never, {} as never);
    await jobs.atsTick();
    await jobs.atsTick();
    expect(copies).toHaveLength(1);
  });
});
