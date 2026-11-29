import skillsData from "@/prisma/seed-data/skills.json";

export interface CuratedResource {
  title: string;
  type: "docs" | "video" | "course" | "article" | "search";
  urlOrQuery: string;
}

export interface SeedSkillDef {
  name: string;
  slug: string;
  category: string;
  description: string;
  aliases: string[];
  prerequisites: string[];
  resources: CuratedResource[];
}

export const SEED_SKILLS = skillsData as SeedSkillDef[];

const skillBySlugMap = new Map(SEED_SKILLS.map((s) => [s.slug, s]));
const skillByNameMap = new Map(SEED_SKILLS.map((s) => [s.name.toLowerCase(), s]));

export function getSkillDefinition(nameOrSlug: string): SeedSkillDef | undefined {
  const key = nameOrSlug.trim().toLowerCase();
  return (
    skillBySlugMap.get(key) ??
    skillByNameMap.get(key) ??
    SEED_SKILLS.find((s) => s.aliases.some((a) => a.toLowerCase() === key))
  );
}

export function getResourcesForSkill(nameOrSlug: string): CuratedResource[] {
  const skill = getSkillDefinition(nameOrSlug);
  if (skill && skill.resources.length > 0) {
    return skill.resources;
  }
  return [
    {
      title: `Search official guide: ${nameOrSlug}`,
      type: "search",
      urlOrQuery: `${nameOrSlug} official documentation tutorial free`,
    },
  ];
}

export function getResourceHref(resource: CuratedResource): string {
  if (resource.type === "search" || !resource.urlOrQuery.startsWith("http")) {
    return `https://www.google.com/search?q=${encodeURIComponent(resource.urlOrQuery)}`;
  }
  return resource.urlOrQuery;
}
