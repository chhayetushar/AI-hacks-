import bcrypt from "bcryptjs";
import { PrismaClient, Prisma } from "@prisma/client";
import { loadNextCompatibleEnv } from "../lib/env-loader";
import skillsJson from "./seed-data/skills.json";
import rolesJson from "./seed-data/roles.json";
import projectsJson from "./seed-data/projects.json";
import questionsJson from "./seed-data/questions.json";
import badgesJson from "./seed-data/badges.json";

function loadEnvIfNeeded() {
  loadNextCompatibleEnv();
  if (!process.env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL is not set. Configure PostgreSQL in .env.local or .env before seeding."
    );
  }
  if (!process.env.DIRECT_URL) {
    process.env.DIRECT_URL = process.env.DATABASE_URL;
  }
}

loadEnvIfNeeded();

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding PathFinder AI database...");

  // 1. Seed Skills
  const skillMap = new Map<string, string>();
  for (const s of skillsJson) {
    const record = await prisma.skill.upsert({
      where: { slug: s.slug },
      update: {
        name: s.name,
        category: s.category,
        description: s.description,
        aliases: s.aliases as Prisma.InputJsonValue,
        prerequisites: s.prerequisites as Prisma.InputJsonValue,
        resources: s.resources as Prisma.InputJsonValue,
      },
      create: {
        name: s.name,
        slug: s.slug,
        category: s.category,
        description: s.description,
        aliases: s.aliases as Prisma.InputJsonValue,
        prerequisites: s.prerequisites as Prisma.InputJsonValue,
        resources: s.resources as Prisma.InputJsonValue,
      },
    });
    skillMap.set(s.slug, record.id);
  }
  console.log(`Seeded ${skillMap.size} skills.`);

  // 2. Seed Roles & RoleSkills
  const roleMap = new Map<string, string>();
  for (const r of rolesJson) {
    const role = await prisma.role.upsert({
      where: { slug: r.slug },
      update: {
        name: r.name,
        category: r.category,
        description: r.description,
        dayInLife: r.dayInLife,
        demandOutlook: r.demandOutlook,
        entryTitles: r.entryTitles as Prisma.InputJsonValue,
        tools: r.tools as Prisma.InputJsonValue,
      },
      create: {
        name: r.name,
        slug: r.slug,
        category: r.category,
        description: r.description,
        dayInLife: r.dayInLife,
        demandOutlook: r.demandOutlook,
        entryTitles: r.entryTitles as Prisma.InputJsonValue,
        tools: r.tools as Prisma.InputJsonValue,
      },
    });
    roleMap.set(r.slug, role.id);

    for (const rs of r.skills) {
      const skillId = skillMap.get(rs.slug);
      if (!skillId) {
        throw new Error(`Missing skill slug "${rs.slug}" referenced by role "${r.slug}"`);
      }
      await prisma.roleSkill.upsert({
        where: { roleId_skillId: { roleId: role.id, skillId } },
        update: {
          requiredLevel: rs.requiredLevel,
          weight: rs.weight,
        },
        create: {
          roleId: role.id,
          skillId,
          requiredLevel: rs.requiredLevel,
          weight: rs.weight,
        },
      });
    }
  }
  console.log(`Seeded ${roleMap.size} roles.`);

  // 3. Seed Projects
  const projectMap = new Map<string, string>();
  for (const p of projectsJson) {
    const project = await prisma.project.upsert({
      where: { title: p.title },
      update: {
        roleCategory: p.roleCategory,
        difficulty: p.difficulty,
        skills: p.skills as Prisma.InputJsonValue,
        stack: p.stack as Prisma.InputJsonValue,
        hours: p.hours,
        milestones: p.milestones as Prisma.InputJsonValue,
        portfolioValue: p.portfolioValue,
        folderStructure: p.folderStructure,
        readmeTemplate: p.readmeTemplate,
      },
      create: {
        roleCategory: p.roleCategory,
        title: p.title,
        difficulty: p.difficulty,
        skills: p.skills as Prisma.InputJsonValue,
        stack: p.stack as Prisma.InputJsonValue,
        hours: p.hours,
        milestones: p.milestones as Prisma.InputJsonValue,
        portfolioValue: p.portfolioValue,
        folderStructure: p.folderStructure,
        readmeTemplate: p.readmeTemplate,
      },
    });
    projectMap.set(p.title, project.id);
  }
  console.log(`Seeded ${projectMap.size} projects.`);

  // 4. Seed Interview Questions (idempotent upserts)
  let questionCount = 0;
  const firstQuestionByRole = new Map<string, string>();
  for (let idx = 0; idx < questionsJson.length; idx++) {
    const q = questionsJson[idx];
    const roleId = roleMap.get(q.roleSlug);
    if (!roleId) {
      throw new Error(`Missing role slug "${q.roleSlug}" in interview questions`);
    }
    const existing = await prisma.interviewQuestion.findFirst({
      where: { roleId, question: q.question },
    });
    const questionId = existing?.id ?? `seed-iq-${q.roleSlug}-${idx + 1}`;
    const savedQuestion = await prisma.interviewQuestion.upsert({
      where: { id: questionId },
      update: {
        roleId,
        category: q.category,
        question: q.question,
        idealPoints: q.idealPoints as Prisma.InputJsonValue,
      },
      create: {
        id: questionId,
        roleId,
        category: q.category,
        question: q.question,
        idealPoints: q.idealPoints as Prisma.InputJsonValue,
      },
    });
    if (!firstQuestionByRole.has(q.roleSlug)) {
      firstQuestionByRole.set(q.roleSlug, savedQuestion.id);
    }
    questionCount += 1;
  }
  console.log(`Seeded ${questionCount} interview questions.`);

  // 5. Seed Badges
  const badgeMap = new Map<string, string>();
  for (const b of badgesJson) {
    const badge = await prisma.badge.upsert({
      where: { code: b.code },
      update: {
        name: b.name,
        description: b.description,
        icon: b.icon,
      },
      create: {
        code: b.code,
        name: b.name,
        description: b.description,
        icon: b.icon,
      },
    });
    badgeMap.set(b.code, badge.id);
  }
  console.log(`Seeded ${badgeMap.size} badges.`);

  // 6. Seed Demo Student (idempotent upserts preserving IDs and realistic history)
  const demoEmail = "demo@pathfinder.ai";
  const demoPasswordHash = await bcrypt.hash("DemoStudent@2026", 10);
  const aimlRoleId = roleMap.get("ai-ml-engineer");
  if (!aimlRoleId) throw new Error("ai-ml-engineer role missing");

  const demoUser = await prisma.user.upsert({
    where: { email: demoEmail },
    update: {
      name: "Aarav Mehta",
      passwordHash: demoPasswordHash,
      xp: 480,
      isDemo: true,
    },
    create: {
      email: demoEmail,
      name: "Aarav Mehta",
      passwordHash: demoPasswordHash,
      xp: 480,
      isDemo: true,
    },
  });

  await prisma.profile.upsert({
    where: { userId: demoUser.id },
    update: {
      degree: "B.Tech",
      branch: "Computer Science & Engineering",
      year: "2nd Year (Semester 4)",
      college: "NIT Innovation Institute",
      graduationYear: 2028,
      interests: ["AI/ML", "Problem Solving/DSA", "Data"] as Prisma.InputJsonValue,
      goalType: "known",
      targetRoleId: aimlRoleId,
      hoursPerWeek: 10,
      timelineWeeks: 12,
      learningStyle: "hands-on",
      onboardingStep: 6,
      completed: true,
      staleFlags: {} as Prisma.InputJsonValue,
    },
    create: {
      userId: demoUser.id,
      degree: "B.Tech",
      branch: "Computer Science & Engineering",
      year: "2nd Year (Semester 4)",
      college: "NIT Innovation Institute",
      graduationYear: 2028,
      interests: ["AI/ML", "Problem Solving/DSA", "Data"] as Prisma.InputJsonValue,
      goalType: "known",
      targetRoleId: aimlRoleId,
      hoursPerWeek: 10,
      timelineWeeks: 12,
      learningStyle: "hands-on",
      onboardingStep: 6,
      completed: true,
      staleFlags: {} as Prisma.InputJsonValue,
    },
  });

  // Demo user skills
  const demoSkillScores: { slug: string; selfLevel: number; assessedScore: number; finalScore: number }[] = [
    { slug: "python", selfLevel: 2, assessedScore: 72, finalScore: 67 },
    { slug: "statistics", selfLevel: 1, assessedScore: 46, finalScore: 40 },
    { slug: "linear-algebra", selfLevel: 1, assessedScore: 42, finalScore: 37 },
    { slug: "pandas-numpy", selfLevel: 1, assessedScore: 52, finalScore: 43 },
    { slug: "data-visualization", selfLevel: 1, assessedScore: 50, finalScore: 42 },
    { slug: "machine-learning-fundamentals", selfLevel: 0, assessedScore: 28, finalScore: 17 },
    { slug: "scikit-learn", selfLevel: 0, assessedScore: 22, finalScore: 13 },
    { slug: "deep-learning-basics", selfLevel: 0, assessedScore: 15, finalScore: 9 },
    { slug: "model-evaluation", selfLevel: 0, assessedScore: 25, finalScore: 15 },
    { slug: "mlops-basics", selfLevel: 0, assessedScore: 10, finalScore: 6 },
    { slug: "git-github", selfLevel: 2, assessedScore: 75, finalScore: 69 },
    { slug: "sql", selfLevel: 1, assessedScore: 54, finalScore: 44 },
  ];

  for (const ds of demoSkillScores) {
    const skillId = skillMap.get(ds.slug);
    if (!skillId) continue;
    await prisma.userSkill.upsert({
      where: { userId_skillId: { userId: demoUser.id, skillId } },
      update: {
        selfLevel: ds.selfLevel,
        assessedScore: ds.assessedScore,
        finalScore: ds.finalScore,
      },
      create: {
        userId: demoUser.id,
        skillId,
        selfLevel: ds.selfLevel,
        assessedScore: ds.assessedScore,
        finalScore: ds.finalScore,
      },
    });
  }

  // Historical assessment attempts (showing improvement)
  const now = Date.now();
  const daysAgo = (d: number) => new Date(now - d * 24 * 60 * 60 * 1000);

  const demoAttempts = [
    {
      id: "demo-attempt-1",
      scoresBySkill: {
        Python: 56,
        Statistics: 30,
        "Linear Algebra": 28,
        "Pandas & NumPy": 25,
        "Machine Learning Fundamentals": 18,
      } as Prisma.InputJsonValue,
      overallScore: 31,
      createdAt: daysAgo(18),
    },
    {
      id: "demo-attempt-2",
      scoresBySkill: {
        Python: 72,
        Statistics: 46,
        "Linear Algebra": 42,
        "Pandas & NumPy": 52,
        "Machine Learning Fundamentals": 28,
        "Model Evaluation": 25,
      } as Prisma.InputJsonValue,
      overallScore: 44,
      createdAt: daysAgo(3),
    },
  ];

  for (const att of demoAttempts) {
    await prisma.assessmentAttempt.upsert({
      where: { id: att.id },
      update: {
        userId: demoUser.id,
        roleId: aimlRoleId,
        mode: "adaptive",
        questions: [] as Prisma.InputJsonValue,
        answers: [] as Prisma.InputJsonValue,
        scoresBySkill: att.scoresBySkill,
        overallScore: att.overallScore,
        createdAt: att.createdAt,
      },
      create: {
        id: att.id,
        userId: demoUser.id,
        roleId: aimlRoleId,
        mode: "adaptive",
        questions: [] as Prisma.InputJsonValue,
        answers: [] as Prisma.InputJsonValue,
        scoresBySkill: att.scoresBySkill,
        overallScore: att.overallScore,
        createdAt: att.createdAt,
      },
    });
  }

  // Historical + latest GapReport
  const demoGapPayload = {
    targetRole: "AI/ML Engineer",
    readinessScore: 48,
    existingSkills: [
      { name: "Git & GitHub", level: "Intermediate (69/100)", evidence: "Assessed 75% + Intermediate self-rating" },
      { name: "Python", level: "Intermediate (67/100)", evidence: "Assessed 72% + Intermediate self-rating" },
    ],
    gaps: [
      {
        skill: "Machine Learning Fundamentals",
        currentLevel: 17,
        requiredLevel: 80,
        priority: "high",
        whyItMatters: "Core foundation for choosing models, preventing data leakage, and tuning bias-variance.",
        estimatedHours: 24,
      },
      {
        skill: "scikit-learn",
        currentLevel: 13,
        requiredLevel: 75,
        priority: "high",
        whyItMatters: "Standard industry library for reproducible tabular ML pipelines and cross-validation.",
        estimatedHours: 18,
      },
      {
        skill: "Model Evaluation",
        currentLevel: 15,
        requiredLevel: 75,
        priority: "high",
        whyItMatters: "Separates working production models from leaky notebooks via ROC-AUC, PR curves, and error slicing.",
        estimatedHours: 12,
      },
      {
        skill: "Deep Learning Basics",
        currentLevel: 9,
        requiredLevel: 65,
        priority: "medium",
        whyItMatters: "Unlocks neural architectures, PyTorch training loops, and modern pretrained representations.",
        estimatedHours: 16,
      },
      {
        skill: "Statistics",
        currentLevel: 40,
        requiredLevel: 70,
        priority: "medium",
        whyItMatters: "Strengthens hypothesis testing, distributions, and uncertainty quantification.",
        estimatedHours: 12,
      },
      {
        skill: "Pandas & NumPy",
        currentLevel: 43,
        requiredLevel: 75,
        priority: "medium",
        whyItMatters: "Speeds up vectorized feature engineering and messy dataset cleaning.",
        estimatedHours: 12,
      },
      {
        skill: "Linear Algebra",
        currentLevel: 37,
        requiredLevel: 65,
        priority: "low",
        whyItMatters: "Supports matrix calculus, embeddings, and dimensionality reduction.",
        estimatedHours: 8,
      },
      {
        skill: "MLOps Basics",
        currentLevel: 6,
        requiredLevel: 55,
        priority: "low",
        whyItMatters: "Helps you ship models behind FastAPI and Docker instead of leaving work in notebooks.",
        estimatedHours: 10,
      },
    ],
    mainGapSummary: "Supervised ML workflows (scikit-learn, evaluation rigor) and deeper statistics/linear algebra foundations.",
    recommendedNextStep: "Continue Week 4 Pandas & Data Visualization tasks and apply them in the Churn Prediction API project.",
  };

  await prisma.gapReport.upsert({
    where: { id: "demo-gap-1" },
    update: {
      userId: demoUser.id,
      roleId: aimlRoleId,
      readiness: 38,
      data: { ...demoGapPayload, readinessScore: 38 } as Prisma.InputJsonValue,
      createdAt: daysAgo(18),
    },
    create: {
      id: "demo-gap-1",
      userId: demoUser.id,
      roleId: aimlRoleId,
      readiness: 38,
      data: { ...demoGapPayload, readinessScore: 38 } as Prisma.InputJsonValue,
      createdAt: daysAgo(18),
    },
  });
  await prisma.gapReport.upsert({
    where: { id: "demo-gap-2" },
    update: {
      userId: demoUser.id,
      roleId: aimlRoleId,
      readiness: 47,
      data: { ...demoGapPayload, readinessScore: 47 } as Prisma.InputJsonValue,
      createdAt: daysAgo(3),
    },
    create: {
      id: "demo-gap-2",
      userId: demoUser.id,
      roleId: aimlRoleId,
      readiness: 47,
      data: { ...demoGapPayload, readinessScore: 47 } as Prisma.InputJsonValue,
      createdAt: daysAgo(3),
    },
  });

  // 12-week AI/ML Benchmark Roadmap (10 hrs/week) with ~35% progress
  const roadmapWeeks = [
    {
      weekNumber: 1,
      phase: "Python & Mathematics",
      focus: "Clean Python Foundations & Probability Refresher",
      milestone: "Write modular Python data scripts with unit-checked functions",
      tasks: [
        { title: "Python functions, comprehensions, and virtual environments", type: "learn", skill: "python", hours: 4, done: true },
        { title: "Descriptive statistics, distributions & Bayes intuition", type: "learn", skill: "statistics", hours: 3, done: true },
        { title: "Practice 10 Python data-wrangling exercises", type: "practice", skill: "python", hours: 3, done: true },
      ],
    },
    {
      weekNumber: 2,
      phase: "Python & Mathematics",
      focus: "Linear Algebra Vectors/Matrices & Hypothesis Testing",
      milestone: "Implement dot products & A/B significance tests from scratch",
      tasks: [
        { title: "Vectors, matrices, dot products & cosine similarity", type: "learn", skill: "linear-algebra", hours: 4, done: true },
        { title: "Confidence intervals and p-value pitfalls", type: "learn", skill: "statistics", hours: 3, done: true },
        { title: "Git branching & clean commit workflow setup", type: "practice", skill: "git-github", hours: 3, done: true },
      ],
    },
    {
      weekNumber: 3,
      phase: "Python & Mathematics",
      focus: "Vectorized NumPy & SQL Querying Basics",
      milestone: "Pass Python + Math Phase 1 checkpoint",
      tasks: [
        { title: "NumPy broadcasting & vectorized array slicing", type: "learn", skill: "pandas-numpy", hours: 4, done: true },
        { title: "SQL joins, GROUP BY, and window aggregations", type: "practice", skill: "sql", hours: 4, done: true },
        { title: "Phase 1 review quiz & flashcards", type: "review", skill: "statistics", hours: 2, done: true },
      ],
    },
    {
      weekNumber: 4,
      phase: "Data Analysis",
      focus: "Pandas DataFrames & Exploratory Data Cleaning",
      milestone: "Produce clean EDA notebook on student exam dataset",
      tasks: [
        { title: "Pandas groupby, merge, transform & missing data handling", type: "learn", skill: "pandas-numpy", hours: 4, done: true },
        { title: "Visualizing distributions & correlations with Seaborn", type: "practice", skill: "data-visualization", hours: 3, done: false },
        { title: "Build EDA section of Exam Score Predictor", type: "build", skill: "pandas-numpy", hours: 3, done: false },
      ],
    },
    {
      weekNumber: 5,
      phase: "Data Analysis",
      focus: "Feature Exploration & SQL Analytics Queries",
      milestone: "Complete feature summary report with distortion-free plots",
      tasks: [
        { title: "Boxplots, heatmaps & avoiding misleading scales", type: "learn", skill: "data-visualization", hours: 3, done: false },
        { title: "CTEs and cohort queries for analytical datasets", type: "practice", skill: "sql", hours: 4, done: false },
        { title: "Refactor cleaning functions into reusable Python modules", type: "build", skill: "python", hours: 3, done: false },
      ],
    },
    {
      weekNumber: 6,
      phase: "Data Analysis",
      focus: "Data Analysis Synthesis & Mini-Project",
      milestone: "Publish clean EDA repository on GitHub",
      tasks: [
        { title: "Complete & document EDA mini-project README", type: "build", skill: "data-visualization", hours: 5, done: false },
        { title: "Peer-style code check & git PR cleanup", type: "review", skill: "git-github", hours: 2, done: false },
        { title: "Practice SQL + Pandas interview drills", type: "practice", skill: "pandas-numpy", hours: 3, done: false },
      ],
    },
    {
      weekNumber: 7,
      phase: "Machine Learning",
      focus: "Supervised Learning & Preventing Data Leakage",
      milestone: "Train leakage-free baseline regression & classification models",
      tasks: [
        { title: "Bias-variance tradeoff & train/val/test splits", type: "learn", skill: "machine-learning-fundamentals", hours: 4, done: false },
        { title: "Linear/logistic regression & decision trees intuition", type: "learn", skill: "machine-learning-fundamentals", hours: 3, done: false },
        { title: "Build baseline split + cross-validation script", type: "practice", skill: "scikit-learn", hours: 3, done: false },
      ],
    },
    {
      weekNumber: 8,
      phase: "Machine Learning",
      focus: "scikit-learn Pipelines, Ensembles & Tuning",
      milestone: "Compare Random Forest vs Gradient Boosting in a Pipeline",
      tasks: [
        { title: "ColumnTransformer + Pipeline + OneHotEncoder", type: "learn", skill: "scikit-learn", hours: 4, done: false },
        { title: "Train and tune Gradient Boosting on churn dataset", type: "build", skill: "scikit-learn", hours: 4, done: false },
        { title: "Cross-validation & hyperparameter review", type: "review", skill: "machine-learning-fundamentals", hours: 2, done: false },
      ],
    },
    {
      weekNumber: 9,
      phase: "Machine Learning",
      focus: "Rigorous Model Evaluation & Error Slicing",
      milestone: "Deliver precision-recall curve & worst-error analysis",
      tasks: [
        { title: "Precision, recall, F1, PR-AUC & calibration", type: "learn", skill: "model-evaluation", hours: 4, done: false },
        { title: "Threshold tuning & confusion matrix slicing", type: "practice", skill: "model-evaluation", hours: 4, done: false },
        { title: "Retake ML Fundamentals & Evaluation assessment", type: "review", skill: "model-evaluation", hours: 2, done: false },
      ],
    },
    {
      weekNumber: 10,
      phase: "Practical Application",
      focus: "Deep Learning Foundations & Neural Training Loops",
      milestone: "Train an introductory PyTorch classifier on validation splits",
      tasks: [
        { title: "Neural networks, ReLU, backprop & regularization", type: "learn", skill: "deep-learning-basics", hours: 5, done: false },
        { title: "Implement small PyTorch training loop with eval mode", type: "practice", skill: "deep-learning-basics", hours: 5, done: false },
      ],
    },
    {
      weekNumber: 11,
      phase: "Practical Application",
      focus: "End-to-End Capstone: Model Serving & Containerization",
      milestone: "Wrap trained ML pipeline behind validated FastAPI + Docker",
      tasks: [
        { title: "Serve saved pipeline via FastAPI & Pydantic schemas", type: "build", skill: "mlops-basics", hours: 5, done: false },
        { title: "Containerize inference API with Dockerfile & tests", type: "build", skill: "mlops-basics", hours: 5, done: false },
      ],
    },
    {
      weekNumber: 12,
      phase: "Practical Application",
      focus: "Capstone Polish, Portfolio Writeup & Mock Interviews",
      milestone: "Ship complete Churn Prediction API & pass readiness check",
      tasks: [
        { title: "Write architecture diagram, metrics & README for capstone", type: "build", skill: "mlops-basics", hours: 5, done: false },
        { title: "Complete 2 AI/ML mock interviews & resume bullet review", type: "review", skill: "model-evaluation", hours: 5, done: false },
      ],
    },
  ];

  const phaseDefs = [
    { name: "Python & Mathematics", weekStart: 1, weekEnd: 3, goal: "Solidify Python modularity, probability, linear algebra, and SQL." },
    { name: "Data Analysis", weekStart: 4, weekEnd: 6, goal: "Master Pandas transformations, clean visualization, and EDA reporting." },
    { name: "Machine Learning", weekStart: 7, weekEnd: 9, goal: "Build leakage-free scikit-learn pipelines and rigorous error evaluation." },
    { name: "Practical Application", weekStart: 10, weekEnd: 12, goal: "Learn neural network foundations and ship a FastAPI + Docker capstone project." },
  ];

  const roadmapJsonData = {
    title: "12-Week AI/ML Engineer Path",
    summary:
      "Structured 10 hrs/week plan building from your Intermediate Python & Git baseline into data analysis, scikit-learn mastery, evaluation rigor, and an end-to-end deployed ML capstone.",
    totalHours: 120,
    phases: phaseDefs.map((p) => ({
      ...p,
      weeks: roadmapWeeks
        .filter((w) => w.weekNumber >= p.weekStart && w.weekNumber <= p.weekEnd)
        .map((w) => ({
          weekNumber: w.weekNumber,
          focus: w.focus,
          hoursBudget: 10,
          milestone: w.milestone,
        })),
    })),
  };

  const roadmap = await prisma.roadmap.upsert({
    where: { id: "demo-roadmap-v1" },
    update: {
      userId: demoUser.id,
      roleId: aimlRoleId,
      version: 1,
      active: true,
      title: roadmapJsonData.title,
      hoursPerWeek: 10,
      weeks: 12,
      data: roadmapJsonData as Prisma.InputJsonValue,
    },
    create: {
      id: "demo-roadmap-v1",
      userId: demoUser.id,
      roleId: aimlRoleId,
      version: 1,
      active: true,
      title: roadmapJsonData.title,
      hoursPerWeek: 10,
      weeks: 12,
      data: roadmapJsonData as Prisma.InputJsonValue,
    },
  });

  for (const w of roadmapWeeks) {
    for (let i = 0; i < w.tasks.length; i++) {
      const t = w.tasks[i];
      const skillId = skillMap.get(t.skill) ?? null;
      const skillDef = skillsJson.find((s) => s.slug === t.skill);
      const taskId = `demo-task-w${w.weekNumber}-${i + 1}`;
      const taskData = {
        roadmapId: roadmap.id,
        weekNumber: w.weekNumber,
        orderIndex: i,
        title: t.title,
        description: `${w.phase} — ${w.focus}`,
        type: t.type,
        skillId,
        estimatedHours: t.hours,
        resources: (skillDef?.resources ?? []) as Prisma.InputJsonValue,
        done: t.done,
        xpAwarded: t.done,
        doneAt: t.done ? daysAgo(Math.max(1, 16 - w.weekNumber * 3 - i)) : null,
        hoursSpent: t.done ? t.hours : null,
      };
      await prisma.roadmapTask.upsert({
        where: { id: taskId },
        update: taskData,
        create: { id: taskId, ...taskData },
      });
    }
  }

  // Demo UserProjects
  const proj1 = projectMap.get("Student Exam Score Predictor & Error Explorer");
  const proj2 = projectMap.get("Customer Churn Prediction API with FastAPI");
  if (proj1) {
    const p1Data = {
      userId: demoUser.id,
      projectId: proj1,
      status: "completed",
      githubUrl: "https://github.com/demo-student/exam-score-predictor",
      notes: "Built baseline vs Random Forest comparison; MAE dropped from 6.8 to 4.3 after fixing missing attendance imputation inside Pipeline.",
      startedAt: daysAgo(15),
      completedAt: daysAgo(5),
    };
    await prisma.userProject.upsert({
      where: { id: "demo-user-project-1" },
      update: p1Data,
      create: { id: "demo-user-project-1", ...p1Data },
    });
  }
  if (proj2) {
    const p2Data = {
      userId: demoUser.id,
      projectId: proj2,
      status: "in_progress",
      notes: "Working on ColumnTransformer and PR-AUC threshold calibration before wrapping in FastAPI.",
      startedAt: daysAgo(2),
    };
    await prisma.userProject.upsert({
      where: { id: "demo-user-project-2" },
      update: p2Data,
      create: { id: "demo-user-project-2", ...p2Data },
    });
  }

  // Demo Interview Attempt
  const aimlQ = firstQuestionByRole.get("ai-ml-engineer");
  if (aimlQ) {
    const interviewData = {
      userId: demoUser.id,
      questionId: aimlQ,
      answer:
        "The bias-variance tradeoff balances underfitting (high bias from overly simple models) against overfitting (high variance fitting training noise). I diagnose overfitting by comparing training vs validation loss/error and mitigate it via cross-validation, regularization, simpler features, or more training samples.",
      score: 8,
      feedback: {
        score: 8,
        strengths: [
          "Clearly contrasted high bias vs high variance with train/validation comparison",
          "Named concrete mitigations including regularization and cross-validation",
        ],
        improvements: [
          "Mention learning curves explicitly as a visual diagnostic tool",
        ],
        modelAnswerOutline:
          "Define bias & variance -> explain train vs validation error gap -> give concrete diagnostics (learning curves) -> list targeted fixes.",
      } as Prisma.InputJsonValue,
      createdAt: daysAgo(2),
    };
    await prisma.interviewAttempt.upsert({
      where: { id: "demo-interview-1" },
      update: interviewData,
      create: { id: "demo-interview-1", ...interviewData },
    });
  }

  // Demo Activities (8-day streak)
  for (let d = 0; d < 8; d++) {
    const actId = `demo-activity-d${d}`;
    const actData = {
      userId: demoUser.id,
      type: d === 0 ? "checkin" : d % 2 === 0 ? "task_done" : "checkin",
      meta: { hours: 1.5, dayOffset: d } as Prisma.InputJsonValue,
      createdAt: daysAgo(d),
    };
    await prisma.activity.upsert({
      where: { id: actId },
      update: actData,
      create: { id: actId, ...actData },
    });
  }

  // Demo Badges
  const earnedCodes = [
    "GOAL_SETTER",
    "FIRST_TASK",
    "ASSESSMENT_PRO",
    "FIRST_PROJECT",
    "STREAK_7",
    "INTERVIEW_READY",
  ];
  for (const code of earnedCodes) {
    const badgeId = badgeMap.get(code);
    if (!badgeId) continue;
    await prisma.userBadge.upsert({
      where: { userId_badgeId: { userId: demoUser.id, badgeId } },
      update: { earnedAt: daysAgo(2) },
      create: {
        userId: demoUser.id,
        badgeId,
        earnedAt: daysAgo(2),
      },
    });
  }

  // Demo Mentor Chat History
  const demoChats = [
    {
      id: "demo-chat-1",
      role: "user",
      content: "What should I focus on this week to stay on track for AI/ML Engineer?",
      createdAt: daysAgo(1),
    },
    {
      id: "demo-chat-2",
      role: "assistant",
      content:
        "You finished Weeks 1–3 cleanly and already completed your Exam Score Predictor project! For Week 4 (10h budget), finish **Visualizing distributions & correlations with Seaborn** (3h) and **Build EDA section of Exam Score Predictor** (3h) in your Roadmap, then move straight into Week 7's ML Fundamentals — your largest gap at 17/100.",
      meta: {
        links: [
          { label: "Open Roadmap", href: "/roadmap" },
          { label: "View Skill Gaps", href: "/gaps" },
        ],
      } as Prisma.InputJsonValue,
      createdAt: daysAgo(1),
    },
  ];
  for (const ch of demoChats) {
    await prisma.chatMessage.upsert({
      where: { id: ch.id },
      update: {
        userId: demoUser.id,
        role: ch.role,
        content: ch.content,
        meta: ch.meta,
        createdAt: ch.createdAt,
      },
      create: {
        id: ch.id,
        userId: demoUser.id,
        role: ch.role,
        content: ch.content,
        meta: ch.meta,
        createdAt: ch.createdAt,
      },
    });
  }

  console.log("Seed completed successfully! Demo login: demo@pathfinder.ai / DemoStudent@2026");
}

main()
  .catch((e) => {
    console.error("Seed error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
