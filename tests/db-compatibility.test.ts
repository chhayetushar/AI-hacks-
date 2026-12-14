import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    userSkill: {
      findMany: vi.fn(),
      upsert: vi.fn(),
      delete: vi.fn(),
    },
    skill: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
    },
  },
}));

vi.mock("@/lib/db", () => ({
  prisma: mockPrisma,
}));

import { syncUserSkills } from "@/lib/profile-service";

describe("PostgreSQL compatibility (Phase 1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses case-insensitive Postgres skill matching when syncing user skills", async () => {
    mockPrisma.userSkill.findMany.mockResolvedValueOnce([]);
    mockPrisma.skill.findFirst.mockResolvedValueOnce({
      id: "skill_py",
      name: "PyTorch",
      slug: "pytorch",
    });
    mockPrisma.userSkill.upsert.mockResolvedValueOnce({});

    await syncUserSkills("user_1", [{ name: "pytorch", selfLevel: 2 }]);

    expect(mockPrisma.skill.findFirst).toHaveBeenCalledWith({
      where: {
        AND: [
          { OR: [{ createdByUserId: null }, { createdByUserId: "user_1" }] },
          { name: { equals: "pytorch", mode: "insensitive" } },
        ],
      },
    });
    expect(mockPrisma.skill.create).not.toHaveBeenCalled();
    expect(mockPrisma.userSkill.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_skillId: { userId: "user_1", skillId: "skill_py" } },
      })
    );
  });

  it("avoids slug collision when a custom skill symbol slugifies to an existing skill slug", async () => {
    mockPrisma.userSkill.findMany.mockResolvedValueOnce([]);
    mockPrisma.skill.findFirst.mockResolvedValueOnce(null);
    // slugify("C++") === "c", which collides with existing seeded "C" skill
    mockPrisma.skill.findUnique
      .mockResolvedValueOnce({ id: "skill_c", name: "C", slug: "c" })
      .mockResolvedValueOnce({ id: "skill_c", name: "C", slug: "c" });

    mockPrisma.skill.create.mockResolvedValueOnce({
      id: "skill_cpp",
      name: "C++",
      slug: "c-uniq",
    });
    mockPrisma.userSkill.upsert.mockResolvedValueOnce({});

    await syncUserSkills("user_1", [{ name: "C++", selfLevel: 3 }]);

    expect(mockPrisma.skill.create).toHaveBeenCalledTimes(1);
    const createdArgs = mockPrisma.skill.create.mock.calls[0][0];
    expect(createdArgs.data.name).toBe("C++");
    expect(createdArgs.data.slug).not.toBe("c");
    expect(createdArgs.data.slug.startsWith("c-")).toBe(true);
  });
});
