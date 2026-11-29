import { z } from "zod";

export const DEGREE_OPTIONS = [
  "B.Tech",
  "BCA",
  "B.Sc",
  "M.Tech",
  "MCA",
  "Diploma",
  "Other",
] as const;

export const INTEREST_OPTIONS = [
  "AI/ML",
  "Data",
  "Web",
  "Mobile",
  "Cloud",
  "DevOps",
  "Cybersecurity",
  "Game Dev",
  "Embedded/IoT",
  "Blockchain",
  "UI/UX",
  "Problem Solving/DSA",
] as const;

export const skillRatingInputSchema = z.object({
  skillId: z.string().optional(),
  name: z.string().trim().min(1).max(80),
  selfLevel: z.number().int().min(0).max(3),
});

export const onboardingStepSchema = z.discriminatedUnion("step", [
  z.object({
    step: z.literal(1),
    degree: z.string().trim().min(1, "Please select your degree").max(50),
    branch: z.string().trim().min(1, "Please enter your branch or major").max(100),
    year: z.string().trim().min(1, "Please select your current year/semester").max(50),
    college: z.string().trim().max(120).optional().or(z.literal("")),
    graduationYear: z.coerce.number().int().min(2020).max(2035).optional().nullable(),
  }),
  z.object({
    step: z.literal(2),
    interests: z.array(z.string().trim().min(1).max(60)).min(1, "Select at least one interest"),
    customInterest: z.string().trim().max(120).optional().or(z.literal("")),
  }),
  z.object({
    step: z.literal(3),
    skills: z.array(skillRatingInputSchema).max(60),
  }),
  z.object({
    step: z.literal(4),
    goalType: z.enum(["known", "unsure"]),
    targetRoleId: z.string().optional().nullable(),
  }),
  z.object({
    step: z.literal(5),
    hoursPerWeek: z.coerce.number().int().min(2, "Minimum 2 hrs/week").max(40, "Maximum 40 hrs/week"),
    timelineWeeks: z.coerce.number().int().min(2, "Minimum 2 weeks").max(52, "Maximum 52 weeks"),
    learningStyle: z.enum(["videos", "reading", "hands-on"]).optional().nullable(),
  }),
  z.object({
    step: z.literal(6),
    completed: z.boolean().default(true),
  }),
]);

export const fullProfileUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  degree: z.string().trim().min(1).max(50),
  branch: z.string().trim().min(1).max(100),
  year: z.string().trim().min(1).max(50),
  college: z.string().trim().max(120).optional().nullable(),
  graduationYear: z.coerce.number().int().min(2020).max(2035).optional().nullable(),
  interests: z.array(z.string().trim().min(1).max(80)).min(1, "Select at least one interest"),
  goalType: z.enum(["known", "unsure"]),
  targetRoleId: z.string().optional().nullable(),
  hoursPerWeek: z.coerce.number().int().min(2).max(40),
  timelineWeeks: z.coerce.number().int().min(2).max(52),
  learningStyle: z.enum(["videos", "reading", "hands-on"]).optional().nullable(),
  skills: z.array(skillRatingInputSchema).max(60).optional(),
});
